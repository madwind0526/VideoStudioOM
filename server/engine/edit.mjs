/** The picture and video tools of the TOOLS menu as ffmpeg arguments (the sizes and lengths of the inputs are measured by the caller). */

export const TRANSITIONS = ["none", "fade", "dissolve", "wipeleft", "wiperight", "slideleft", "slideright", "circleopen", "zoomin", "pixelize"];
export const EDIT_OPS = ["gif", "stitch", "adjust", "join", "trim", "speed", "audio", "frame"];

const num = (value, fallback, low, high) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : fallback;
};
const even = (value) => Math.max(2, Math.round(value / 2) * 2);
const head = ["-loglevel", "error", "-y"];
const inputsOf = (paths, before = []) => paths.flatMap((file) => [...before, "-i", file]);

function transitionOf(effect) {
  const name = effect ?? "none";
  if (!TRANSITIONS.includes(name)) throw new Error(`지원하지 않는 화면 전환입니다: ${name}`);
  return name;
}

/** The filters of a resize / rotate / flip / look change; "" when nothing is asked for. */
export function adjustFilters({ width, rotate, flip, look }) {
  const filters = [];
  const w = Number(width) || 0;
  if (w > 0) filters.push(`scale=${even(num(w, w, 16, 7680))}:-2:flags=lanczos`);
  const turns = { 90: ["transpose=1"], 180: ["transpose=1", "transpose=1"], 270: ["transpose=2"] }[Number(rotate)] ?? [];
  filters.push(...turns);
  if (flip === "h" || flip === "both") filters.push("hflip");
  if (flip === "v" || flip === "both") filters.push("vflip");
  if (look === "gray") filters.push("hue=s=0");
  if (look === "sharpen") filters.push("unsharp=5:5:1.0");
  if (look === "blur") filters.push("gblur=sigma=2");
  return filters.join(",");
}

const atempo = (factor) => {
  // atempo takes 0.5 to 2 per stage.
  const stages = [];
  let left = factor;
  while (left > 2) (stages.push(2), (left /= 2));
  while (left < 0.5) (stages.push(0.5), (left /= 0.5));
  stages.push(left);
  return stages.map((stage) => `atempo=${stage.toFixed(4)}`).join(",");
};

const videoOut = ["-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p"];

/**
 * @param op one of EDIT_OPS
 * @param p  { kind, inputs: [files], output, output ext decides the format, ...options, info: [{ width, height, duration, hasAudio }] }
 * Throws an Error with a message for the user when the options do not make sense.
 */
export function editArgs(op, p) {
  const files = p.inputs ?? [];
  const output = p.output;
  const info = p.info ?? [];
  if (op === "gif") {
    if (files.length < 2) throw new Error("GIF로 만들 그림을 2장 이상 고르세요.");
    const effect = transitionOf(p.effect);
    const delay = num(p.delay, 1, 0.1, 10);
    const fade = effect === "none" ? 0 : num(p.transition, 0.5, 0.1, 2);
    if (fade >= delay) throw new Error("전환 시간은 장당 시간(delay)보다 짧아야 합니다.");
    const fps = num(p.fps, 15, 5, 30);
    const width = even(num(p.width, 640, 120, 1920));
    const first = info[0] ?? { width: 16, height: 9 };
    const height = even((width * first.height) / first.width);
    const parts = files.map((_, i) => `[${i}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps},format=yuv420p[v${i}]`);
    let last = "v0";
    if (effect === "none") {
      parts.push(`${files.map((_, i) => `[v${i}]`).join("")}concat=n=${files.length}:v=1:a=0[x]`);
      last = "x";
    } else {
      files.slice(1).forEach((_, k) => {
        const next = `x${k + 1}`;
        parts.push(`[${last}][v${k + 1}]xfade=transition=${effect}:duration=${fade}:offset=${((k + 1) * delay).toFixed(3)}[${next}]`);
        last = next;
      });
    }
    parts.push(`[${last}]split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse[out]`);
    const each = delay + fade;
    return [...head, ...inputsOf(files, ["-framerate", String(fps), "-loop", "1", "-t", String(each)]), "-filter_complex", parts.join(";"), "-map", "[out]", "-loop", String(Math.round(num(p.loops, 0, 0, 100))), output];
  }
  if (op === "stitch") {
    if (files.length < 2) throw new Error("이어 붙일 그림을 2장 이상 고르세요.");
    const horizontal = p.direction !== "v";
    const first = info[0] ?? { width: 512, height: 512 };
    const parts = files.map((_, i) => `[${i}:v]scale=${horizontal ? `-2:${even(first.height)}` : `${even(first.width)}:-2`}[s${i}]`);
    parts.push(`${files.map((_, i) => `[s${i}]`).join("")}${horizontal ? "hstack" : "vstack"}=inputs=${files.length}[out]`);
    return [...head, ...inputsOf(files), "-filter_complex", parts.join(";"), "-map", "[out]", "-frames:v", "1", output];
  }
  if (op === "adjust") {
    const filter = adjustFilters(p);
    if (!filter) throw new Error("바꿀 내용(크기, 회전, 뒤집기, 효과)을 하나 이상 고르세요.");
    if (p.kind === "video") return [...head, "-i", files[0], "-vf", filter, ...videoOut, "-c:a", "copy", "-movflags", "+faststart", output];
    return [...head, "-i", files[0], "-frames:v", "1", "-vf", filter, ...(/\.jpe?g$/i.test(output) ? ["-q:v", "2"] : /\.webp$/i.test(output) ? ["-quality", "95"] : []), output];
  }
  if (op === "join") {
    if (files.length < 2) throw new Error("합칠 영상을 2개 이상 고르세요.");
    const effect = transitionOf(p.effect);
    const fade = effect === "none" ? 0 : num(p.transition, 0.5, 0.1, 3);
    const durations = info.map((item) => item?.duration ?? 0);
    if (effect !== "none" && durations.some((seconds) => seconds <= fade * 2)) throw new Error("전환 시간이 너무 깁니다. 가장 짧은 영상의 절반보다 짧게 하세요.");
    const first = info[0] ?? { width: 1280, height: 720 };
    const width = even(p.width ? num(p.width, first.width, 160, 3840) : first.width);
    const height = even(p.width ? (width * first.height) / first.width : first.height);
    const fps = num(p.fps, 30, 8, 60);
    const withAudio = p.audio !== false && info.length > 0 && info.every((item) => item?.hasAudio);
    const parts = files.map((_, i) => `[${i}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps},format=yuv420p[v${i}]`);
    if (withAudio) files.forEach((_, i) => parts.push(`[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`));
    let video = "x";
    let audio = "y";
    if (effect === "none") {
      parts.push(`${files.map((_, i) => `[v${i}]${withAudio ? `[a${i}]` : ""}`).join("")}concat=n=${files.length}:v=1:a=${withAudio ? 1 : 0}[${video}]${withAudio ? `[${audio}]` : ""}`);
    } else {
      let total = 0;
      let lastV = "v0";
      let lastA = "a0";
      files.slice(1).forEach((_, k) => {
        total += durations[k];
        const nextV = k === files.length - 2 ? video : `x${k + 1}`;
        parts.push(`[${lastV}][v${k + 1}]xfade=transition=${effect}:duration=${fade}:offset=${(total - (k + 1) * fade).toFixed(3)}[${nextV}]`);
        lastV = nextV;
        if (withAudio) {
          const nextA = k === files.length - 2 ? audio : `y${k + 1}`;
          parts.push(`[${lastA}][a${k + 1}]acrossfade=d=${fade}[${nextA}]`);
          lastA = nextA;
        }
      });
    }
    return [...head, ...inputsOf(files), "-filter_complex", parts.join(";"), "-map", `[${video}]`, ...(withAudio ? ["-map", `[${audio}]`, "-c:a", "aac"] : ["-an"]), ...videoOut, "-movflags", "+faststart", output];
  }
  if (op === "trim") {
    const start = num(p.start, 0, 0, 86400);
    const end = num(p.end, 0, 0, 86400);
    if (end > 0 && end <= start) throw new Error("끝 시간은 시작 시간보다 커야 합니다 (끝을 0으로 두면 영상 끝까지).");
    return [...head, "-i", files[0], "-ss", String(start), ...(end > 0 ? ["-to", String(end)] : []), ...videoOut, "-c:a", "aac", "-movflags", "+faststart", output];
  }
  if (op === "speed") {
    const factor = num(p.factor, 1, 0.25, 4);
    const audio = info[0]?.hasAudio ? ["-af", atempo(factor), "-c:a", "aac"] : ["-an"];
    return [...head, "-i", files[0], "-vf", `setpts=PTS/${factor}`, ...audio, ...videoOut, "-movflags", "+faststart", output];
  }
  if (op === "audio") {
    if (p.mode === "mp3") return [...head, "-i", files[0], "-vn", "-q:a", "2", output];
    return [...head, "-i", files[0], "-an", "-c:v", "copy", "-movflags", "+faststart", output];
  }
  if (op === "frame") return [...head, "-ss", String(num(p.time, 0, 0, 86400)), "-i", files[0], "-frames:v", "1", output];
  throw new Error(`지원하지 않는 작업입니다: ${op}`);
}
