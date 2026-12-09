// Overlays of the editor (text, typography, still pictures and small videos laid over the finished video): the stored file, and the
// ffmpeg pieces that draw them at the export. Positions are fractions of the picture (0-1, the centre of the overlay), sizes too, so the
// preview in the browser and the export agree whatever the video size is.

/** Where the overlays of a project are kept. */
export const OVERLAY_FILE = "studio/overlays.json";

export const TYPO_STYLES = ["title", "lower", "counter"];
/** The entrances of a text overlay (the same ids and time as src/sections/overlays.ts). */
export const ANIMS = ["rise", "slide", "zoom", "blur"];
export const ANIM_SECONDS = 0.5;

const clamp = (value, min, max, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};
const color = (value, fallback) => (/^#[0-9a-f]{6}$/i.test(value) ? value : fallback);
/** A font family name for an ASS \fn tag: no braces, backslashes, commas or colons in it. */
const fontName = (value) => String(value ?? "").replace(/[{}\\,;:]/g, "").trim().slice(0, 80);
/** How many font sizes a line takes in this font (libass sizes by the whole line); 0 = not measured, the default is used. */
const lineFactorOf = (value) => clamp(value, 0.8, 2.4, 0);

/**
 * The overlays of a stored file, cleaned: unknown types and broken entries are dropped, numbers are put inside their limits.
 * text: { text, size (fraction of the picture height), color, bold, outline, font, lineFactor };
 * typo: { style (title | lower | counter), text, sub, size, color, accent, font, lineFactor };
 * image: { image (project path), size (fraction of the width) };
 * video: { video (project path), from (second of the video the overlay starts at), size (fraction of the width) }.
 */
export function cleanOverlays(data) {
  const list = Array.isArray(data?.overlays) ? data.overlays : [];
  const out = [];
  for (const item of list) {
    if (!["text", "typo", "image", "video"].includes(item?.type)) continue;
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
      out.push({ ...base, text, size: clamp(item.size, 0.01, 0.5, 0.06), color: color(item.color, "#ffffff"), bold: item.bold !== false, outline: item.outline !== false, font: fontName(item.font), lineFactor: lineFactorOf(item.lineFactor), anim: ANIMS.includes(item.anim) ? item.anim : "" });
    } else if (item.type === "typo") {
      const text = String(item.text ?? "").slice(0, 200);
      if (!text.trim()) continue;
      out.push({ ...base, style: TYPO_STYLES.includes(item.style) ? item.style : "title", text, sub: String(item.sub ?? "").slice(0, 200), size: clamp(item.size, 0.01, 0.5, 0.09), color: color(item.color, "#ffffff"), accent: color(item.accent, "#e53935"), font: fontName(item.font), lineFactor: lineFactorOf(item.lineFactor) });
    } else if (item.type === "image") {
      const image = String(item.image ?? "");
      if (!/^assets\//i.test(image)) continue;
      out.push({ ...base, image, size: clamp(item.size, 0.02, 1, 0.25) });
    } else {
      const video = String(item.video ?? "");
      if (!/^assets\//i.test(video)) continue;
      out.push({ ...base, video, from: clamp(item.from, 0, 36000, 0), size: clamp(item.size, 0.02, 1, 0.3) });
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

/** Override tags of an ASS event: tag("an", 5) + tag("pos", "(10,20)") ... */
const tag = (name, value) => `${BS}${name}${value}`;
const block = (...tags) => `{${tags.join("")}}`;
/** Line breaks become \N; braces and backslashes of the text must not be read as tags. */
const plain = (text) => String(text).split(BS).join("＼").replace(/[{}]/g, "").replace(/\r?\n/g, `${BS}N`);
const event = (layer, start, end, tags, text) => `Dialogue: ${layer},${assTime(start)},${assTime(end)},Default,,0,0,0,,${tags}${text}`;

/** The same count-up in the browser (OverlayLayer) and here: the number shown `t` seconds after the start. */
export const COUNT_SECONDS = 1.5;
export const countValue = (target, progress) => Math.round(target * (1 - (1 - Math.min(1, Math.max(0, progress))) ** 3));
const COUNT_STEP = 0.08;

/** The position tags of a text, with its entrance: it moves in, grows or sharpens during the first ANIM_SECONDS. */
function enterTags(item, x, y, width, height) {
  const ms = Math.round(Math.min(ANIM_SECONDS, (item.end - item.start) / 2) * 1000);
  const pos = tag("pos", `(${x},${y})`);
  if (item.anim === "rise") return tag("move", `(${x},${y + Math.round(height * 0.06)},${x},${y},0,${ms})`);
  if (item.anim === "slide") return tag("move", `(${x - Math.round(width * 0.08)},${y},${x},${y},0,${ms})`);
  if (item.anim === "zoom") return pos + tag("fscx", 50) + tag("fscy", 50) + tag("t", `(0,${ms},0.5,${tag("fscx", 100)}${tag("fscy", 100)})`);
  if (item.anim === "blur") return pos + tag("blur", 12) + tag("t", `(0,${ms},0.5,${tag("blur", 0)})`);
  return pos;
}

/** The ASS events of one typography overlay (a title, a lower-third bar, a number that counts up). */
function typoEvents(item, width, height) {
  const cx = Math.round(item.x * width);
  const cy = Math.round(item.y * height);
  const em = item.size * height;
  const family = item.font || "Malgun Gothic";
  const line = item.lineFactor || ASS_LINE_FACTOR;
  const fs = (factor) => Math.max(4, Math.round(em * factor * line));
  const fade = (first, last) => tag("fad", `(${first ? Math.round(item.fadeIn * 1000) : 0},${last ? Math.round(item.fadeOut * 1000) : 0})`);
  const look = (hex, opacity = item.opacity) => tag("1c", assColor(hex)) + tag("1a", assAlpha(opacity));
  const bord = (factor) => tag("bord", Math.max(1, Math.round(em * factor)));
  const lines = [];

  if (item.style === "title") {
    const main = block(tag("an", 5), tag("pos", `(${cx},${cy})`), tag("fn", family), tag("fs", fs(1)), tag("b", 1), bord(0.06), tag("fsp", Math.round(em * 0.06)), look(item.color), tag("fscx", 106), tag("fscy", 106), tag("t", `(0,500,${tag("fscx", 100)}${tag("fscy", 100)})`), fade(true, true));
    lines.push(event(1, item.start, item.end, main, plain(item.text)));
    if (item.sub.trim()) {
      const sub = block(tag("an", 5), tag("pos", `(${cx},${Math.round(cy + em * 0.95)})`), tag("fn", family), tag("fs", fs(0.4)), tag("b", 0), bord(0.03), tag("fsp", Math.round(em * 0.08)), look(item.color, item.opacity * 0.85), fade(true, true));
      lines.push(event(1, item.start, item.end, sub, plain(item.sub)));
    }
  } else if (item.style === "lower") {
    const withSub = item.sub.trim().length > 0;
    const w = Math.round(width * 0.72);
    const h = Math.round(em * (withSub ? 2.6 : 1.7));
    const x0 = Math.round(item.x * width - w / 2);
    const y0 = Math.round(item.y * height - h / 2);
    const pad = Math.round(width * 0.025);
    const bar = block(tag("an", 7), tag("pos", `(${x0},${y0})`), tag("bord", 0), tag("shad", 0), look(item.accent, item.opacity * 0.92), tag("p", 1), fade(true, true)) + `m 0 0 l ${w} 0 l ${w} ${h} l 0 ${h}` + block(tag("p", 0));
    lines.push(event(0, item.start, item.end, bar, ""));
    const main = block(tag("an", 4), tag("pos", `(${x0 + pad},${Math.round(y0 + (withSub ? h * 0.34 : h / 2))})`), tag("fn", family), tag("fs", fs(1)), tag("b", 1), tag("bord", 0), look(item.color), fade(true, true));
    lines.push(event(1, item.start, item.end, main, plain(item.text)));
    if (withSub) {
      const sub = block(tag("an", 4), tag("pos", `(${x0 + pad},${Math.round(y0 + h * 0.74)})`), tag("fn", family), tag("fs", fs(0.5)), tag("b", 0), tag("bord", 0), look(item.color, item.opacity * 0.9), fade(true, true));
      lines.push(event(1, item.start, item.end, sub, plain(item.sub)));
    }
  } else {
    // counter: the number of `text` counts up from 0 in the first seconds, `sub` is its unit.
    const target = Number(String(item.text).replace(/[^0-9.-]/g, ""));
    const unit = item.sub.trim() ? block(tag("fs", fs(0.4)), tag("b", 0)) + ` ${plain(item.sub)}` : "";
    const open = (first, last) => block(tag("an", 5), tag("pos", `(${cx},${cy})`), tag("fn", family), tag("fs", fs(1)), tag("b", 1), bord(0.05), look(item.color), fade(first, last));
    if (!Number.isFinite(target)) lines.push(event(1, item.start, item.end, open(true, true), plain(item.text) + unit));
    else {
      const count = Math.min(COUNT_SECONDS, (item.end - item.start) * 0.7);
      const steps = Math.max(1, Math.round(count / COUNT_STEP));
      const decimals = Number.isInteger(target) ? 0 : 1;
      const shown = (progress) => (decimals ? (Math.round(target * 10 * (1 - (1 - progress) ** 3)) / 10).toFixed(1) : String(countValue(target, progress)));
      for (let k = 0; k < steps; k += 1) lines.push(event(1, item.start + (k * count) / steps, item.start + ((k + 1) * count) / steps, open(k === 0, false), shown((k + 0.5) / steps) + unit));
      lines.push(event(1, item.start + count, item.end, open(false, true), shown(1) + unit));
    }
  }
  return lines;
}

/**
 * An ASS subtitle file that draws the text and typography overlays: centred on the position, with fade in/out.
 * `size` = { width, height } of the video in pixels (the script resolution, so positions and sizes are plain pixels).
 */
export function assOf(items, { width, height }) {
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
  const events = [];
  for (const item of items) {
    if (item.type === "text") {
      const size = Math.max(4, Math.round(item.size * height * (item.lineFactor || ASS_LINE_FACTOR)));
      const border = item.outline ? Math.max(1, Math.round(item.size * height * 0.06)) : 0;
      const tags = block(tag("an", 5), enterTags(item, Math.round(item.x * width), Math.round(item.y * height), width, height), tag("fn", item.font || "Malgun Gothic"), tag("fs", size), tag("b", item.bold ? 1 : 0), tag("bord", border), tag("1c", assColor(item.color)), tag("1a", assAlpha(item.opacity)), tag("fad", `(${Math.round(item.fadeIn * 1000)},${Math.round(item.fadeOut * 1000)})`));
      events.push(event(0, item.start, item.end, tags, plain(item.text)));
    } else if (item.type === "typo") events.push(...typoEvents(item, width, height));
  }
  return `${[...head, ...events].join("\n")}\n`;
}

/** The ffmpeg input arguments of a picture or video overlay (`file` = where its file is). A picture is looped; a video is read once. */
export const pictureInput = (item, file) => (item.type === "video" ? ["-i", file] : ["-loop", "1", "-i", file]);

/**
 * The filter chains that lay the picture and video overlays over `[base]`: each one is scaled to its fraction of the video width,
 * made transparent and faded, and overlaid for its time. A looped picture ends the output with the main video (`shortest`); a video
 * overlay is cut from its `from` second, shifted to its start on the timeline and, when it ends before its time is over, disappears.
 * `first` = the ffmpeg input number of the first of `items`. Returns { filter, label } (label = the output of the last overlay).
 */
export function pictureGraph(items, { width, base = "[b0]", first }) {
  const lines = [];
  let current = base;
  items.forEach((item, i) => {
    const input = first + i;
    const w = Math.max(2, Math.round((item.size * width) / 2) * 2);
    const fades = [];
    if (item.fadeIn > 0) fades.push(`fade=t=in:st=${item.start}:d=${item.fadeIn}:alpha=1`);
    if (item.fadeOut > 0) fades.push(`fade=t=out:st=${Math.max(item.start, item.end - item.fadeOut)}:d=${item.fadeOut}:alpha=1`);
    const cut = item.type === "video" ? `trim=start=${item.from}:duration=${item.end - item.start},setpts=PTS-STARTPTS+${item.start}/TB,` : "";
    lines.push(`[${input}:v]${cut}format=rgba,scale=${w}:-2${item.opacity < 1 ? `,colorchannelmixer=aa=${item.opacity.toFixed(3)}` : ""}${fades.length ? `,${fades.join(",")}` : ""}[ov${i}]`);
    const out = `[ovo${i}]`;
    const end = item.type === "video" ? "eof_action=pass" : "shortest=1";
    lines.push(`${current}[ov${i}]overlay=x=${item.x.toFixed(4)}*W-w/2:y=${item.y.toFixed(4)}*H-h/2:enable='between(t,${item.start},${item.end})':${end}${out}`);
    current = out;
  });
  return { filter: lines.join(";"), label: current };
}

/** Kept for the callers that name it after the pictures. */
export const imageGraph = pictureGraph;
