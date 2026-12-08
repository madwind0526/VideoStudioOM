// Overlays of the editor (text and still pictures laid over the finished video): the stored file, and the ffmpeg pieces that
// draw them at the export. Positions are fractions of the picture (0-1, the centre of the overlay), sizes too, so the preview in the
// browser and the export agree whatever the video size is.

/** Where the overlays of a project are kept. */
export const OVERLAY_FILE = "studio/overlays.json";

const clamp = (value, min, max, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};

/**
 * The overlays of a stored file, cleaned: unknown types and broken entries are dropped, numbers are put inside their limits.
 * text: { text, size (fraction of the picture height), color, bold, outline }; image: { image (project path), size (fraction of the width) }.
 */
export function cleanOverlays(data) {
  const list = Array.isArray(data?.overlays) ? data.overlays : [];
  const out = [];
  for (const item of list) {
    if (item?.type !== "text" && item?.type !== "image") continue;
    const start = clamp(item.start, 0, 36000, 0);
    const end = clamp(item.end, 0, 36000, start + 3);
    if (!(end > start)) continue;
    const base = {
      id: String(item.id ?? `${item.type}-${out.length + 1}`).slice(0, 60),
      type: item.type,
      start,
      end,
      x: clamp(item.x, 0, 1, 0.5),
      y: clamp(item.y, 0, 1, 0.5),
      opacity: clamp(item.opacity, 0, 1, 1),
      fadeIn: clamp(item.fadeIn, 0, 10, 0),
      fadeOut: clamp(item.fadeOut, 0, 10, 0),
    };
    if (item.type === "text") {
      const text = String(item.text ?? "").slice(0, 400);
      if (!text.trim()) continue;
      out.push({ ...base, text, size: clamp(item.size, 0.01, 0.5, 0.06), color: /^#[0-9a-f]{6}$/i.test(item.color) ? item.color : "#ffffff", bold: item.bold !== false, outline: item.outline !== false });
    } else {
      const image = String(item.image ?? "");
      if (!/^assets[\/]/i.test(image)) continue;
      out.push({ ...base, image, size: clamp(item.size, 0.02, 1, 0.25) });
    }
  }
  return out;
}

const BS = String.fromCharCode(92);

/** ASS time: h:mm:ss.cc */
const assTime = (seconds) => {
  const cs = Math.round(seconds * 100);
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
};
/** "#rrggbb" -> ASS colour "&HBBGGRR&" */
const assColor = (hex) => `&H${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}&`.toUpperCase();
const assAlpha = (opacity) => `&H${(255 - Math.round(opacity * 255)).toString(16).padStart(2, "0")}&`.toUpperCase();
/** libass sizes a font by its whole line height; the browser by the em square. Malgun Gothic's line is about 1.33 em. */
export const ASS_LINE_FACTOR = 1.33;

/**
 * An ASS subtitle file that draws the text overlays: one event per overlay, centred on its position, with fade in/out.
 * `size` = { width, height } of the video in pixels (the script resolution, so positions and sizes are plain pixels).
 */
export function assOf(items, { width, height }) {
  const texts = items.filter((item) => item.type === "text");
  const head = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: Default,Malgun Gothic,40,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,5,10,10,10,1",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  const events = texts.map((item) => {
    const size = Math.max(4, Math.round(item.size * height * ASS_LINE_FACTOR));
    const border = item.outline ? Math.max(1, Math.round(item.size * height * 0.06)) : 0;
    const tag = (name, value) => `${BS}${name}${value}`;
    const tags = `{${[tag("an", 5), tag("pos", `(${Math.round(item.x * width)},${Math.round(item.y * height)})`), tag("fn", "Malgun Gothic"), tag("fs", size), tag("b", item.bold ? 1 : 0), tag("bord", border), tag("1c", assColor(item.color)), tag("1a", assAlpha(item.opacity)), tag("fad", `(${Math.round(item.fadeIn * 1000)},${Math.round(item.fadeOut * 1000)})`)].join("")}}`;
    // Line breaks become \N; braces and backslashes of the text must not be read as tags.
    const text = item.text.split(BS).join("＼").replace(/[{}]/g, "").replace(/\r?\n/g, `${BS}N`);
    return `Dialogue: 0,${assTime(item.start)},${assTime(item.end)},Default,,0,0,0,,${tags}${text}`;
  });
  return `${[...head, ...events].join("\n")}\n`;
}

/**
 * The filter chains that lay the picture overlays over `[base]`: for each one the looped picture is scaled to its fraction of
 * the video width, made transparent and faded, and overlaid for its time. `first` = the ffmpeg input number of the first picture.
 * Returns { filter, label } (label = the output of the last overlay).
 */
export function imageGraph(images, { width, base = "[b0]", first }) {
  const lines = [];
  let current = base;
  images.forEach((item, i) => {
    const input = first + i;
    const w = Math.max(2, Math.round((item.size * width) / 2) * 2);
    const fades = [];
    if (item.fadeIn > 0) fades.push(`fade=t=in:st=${item.start}:d=${item.fadeIn}:alpha=1`);
    if (item.fadeOut > 0) fades.push(`fade=t=out:st=${Math.max(item.start, item.end - item.fadeOut)}:d=${item.fadeOut}:alpha=1`);
    lines.push(`[${input}:v]format=rgba,scale=${w}:-2${item.opacity < 1 ? `,colorchannelmixer=aa=${item.opacity.toFixed(3)}` : ""}${fades.length ? `,${fades.join(",")}` : ""}[ov${i}]`);
    const out = `[ovo${i}]`;
    lines.push(`${current}[ov${i}]overlay=x=${item.x.toFixed(4)}*W-w/2:y=${item.y.toFixed(4)}*H-h/2:enable='between(t,${item.start},${item.end})':shortest=1${out}`);
    current = out;
  });
  return { filter: lines.join(";"), label: current };
}
