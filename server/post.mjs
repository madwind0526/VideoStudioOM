import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { CODEC_IDS, CODECS } from "./codecs.mjs";
import { ffmpegFor, trimOf } from "./concat.mjs";
import { HttpError } from "./http.mjs";
import { killTree } from "./proc.mjs";
import { assOf, pictureGraph, pictureInput } from "./overlays.mjs";
import { ffprobeFor } from "./probe.mjs";
import { buildMixFilter, ROLES } from "./mixfilter.mjs";

const clock = (seconds) => {
  const ms = Math.round(Math.max(0, seconds) * 1000);
  const part = (value, size) => String(value).padStart(size, "0");
  return `${part(Math.floor(ms / 3600000), 2)}:${part(Math.floor(ms / 60000) % 60, 2)}:${part(Math.floor(ms / 1000) % 60, 2)},${part(ms % 1000, 3)}`;
};

// Korean speech: measured about 6.5 characters per second (Qwen3-TTS).
const CHARS_PER_SECOND = 6.5;

/**
 * SRT for the spoken lines of the script (kind "dialogue"). A line shows from its section start for as long as it is
 * spoken, never past the end of the section. Returns "" when nothing is spoken.
 */
export function srtFromScript(script, kinds = {}) {
  const sections = (script?.sections ?? []).filter((section) => (kinds[section.id] ?? "dialogue") === "dialogue" && typeof section.text === "string" && section.text.trim());
  return sections
    .map((section, index) => {
      const start = Number(section.start_seconds) || 0;
      const spoken = section.text.trim().length / CHARS_PER_SECOND + 0.6;
      const end = Math.min(Number(section.end_seconds) || start + spoken, start + spoken);
      return `${index + 1}\n${clock(start)} --> ${clock(Math.max(end, start + 0.8))}\n${section.text.trim()}\n`;
    })
    .join("\n");
}

export function runCapture(command, args, { cwd, timeoutMs = 900_000, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error("사용자가 취소했습니다."), { cancelled: true }));
    const child = spawn(command, args, { cwd, windowsHide: true });
    const chunks = [];
    let stderr = "";
    let cancelled = false;
    const timer = setTimeout(() => killTree(child), timeoutMs);
    const onAbort = () => {
      cancelled = true;
      killTree(child);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    child.once("error", (error) => {
      done();
      reject(error);
    });
    child.once("close", (code) => {
      done();
      if (cancelled) reject(Object.assign(new Error("사용자가 취소했습니다."), { cancelled: true }));
      else code === 0 ? resolve({ stdout: Buffer.concat(chunks), stderr }) : reject(new Error(stderr.trim().slice(-600) || `종료 코드 ${code}`));
    });
  });
}

/** Mean colour of a clip (RGB 0-255, one sample every half second), to pull clips of one video towards the same look. */
export async function averageRgb(ffmpegPath, file) {
  const { stdout } = await runCapture(ffmpegFor(ffmpegPath), ["-v", "error", "-i", file, "-vf", "fps=2,scale=1:1:flags=area,format=rgb24", "-f", "rawvideo", "-"]);
  const sum = [0, 0, 0];
  const frames = Math.floor(stdout.length / 3);
  if (frames === 0) return null;
  for (let i = 0; i < frames; i += 1) for (let c = 0; c < 3; c += 1) sum[c] += stdout[i * 3 + c];
  return sum.map((value) => value / frames);
}

/** Per-clip channel gains that move each clip's mean colour to the mean of all clips (limited, so it never changes a look drastically). */
export function colorGains(averages) {
  const valid = averages.filter(Boolean);
  if (valid.length < 2) return averages.map(() => null);
  const target = [0, 1, 2].map((c) => valid.reduce((total, rgb) => total + rgb[c], 0) / valid.length);
  return averages.map((rgb) => (rgb ? rgb.map((value, c) => Math.min(1.2, Math.max(0.83, target[c] / Math.max(value, 1)))) : null));
}

/** Seconds of a video file, read with ffprobe. */
export async function clipSeconds(ffmpegPath, file) {
  const { stdout } = await runCapture(ffprobeFor(ffmpegPath), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  return Number(stdout.toString().trim());
}

/** Mean colour [r, g, b] of the single frame at `at` seconds. */
export async function frameRgb(ffmpegPath, file, at) {
  const { stdout } = await runCapture(ffmpegFor(ffmpegPath), ["-v", "error", "-ss", String(at), "-i", file, "-frames:v", "1", "-vf", "scale=1:1:flags=area,format=rgb24", "-f", "rawvideo", "-"]);
  return stdout.length >= 3 ? [stdout[0], stdout[1], stdout[2]] : null;
}

/** Per clip (from the second on): channel gains that make its first frame the colour of the previous clip's last frame. */
export function seamGains(ends, starts) {
  return starts.map((start, i) => {
    const end = ends[i - 1];
    if (i === 0 || !end || !start) return null;
    return end.map((value, c) => Math.min(1.25, Math.max(0.8, value / Math.max(start[c], 1))));
  });
}

// A clip that continues from the previous one starts with (nearly) a frame of its tail; unrelated clips differ by thousands.
const MATCH_WINDOW_SECONDS = 3;
const MATCH_MAX_ERROR = 500;

/**
 * How many seconds to cut off the end of each clip.
 * A clip made for a known length (`keeps[i]`, from its record) is cut to that length: this is exact, so it comes first.
 * Otherwise the system looks for the frame in the last seconds of the clip that looks most like the next clip's first frame;
 * 0 when nothing looks alike (the clips are not chained). The last clip without a known length is cut like the clip before it.
 */
export async function autoTrims(ffmpegPath, files, keeps = []) {
  const [w, h] = [32, 40];
  const gray = async (args) => (await runCapture(ffmpegFor(ffmpegPath), ["-v", "error", ...args, "-vf", `fps=24,scale=${w}:${h}:flags=area,format=gray`, "-f", "rawvideo", "-"])).stdout;
  const trims = [];
  for (let i = 0; i < files.length; i += 1) {
    const length = await clipSeconds(ffmpegPath, files[i]);
    const keep = Number(keeps[i]);
    if (keep > 0) {
      trims.push(length - keep > 0.02 ? Number((length - keep).toFixed(3)) : 0);
    } else if (i === files.length - 1) {
      const like = trims[i - 1] ?? 0;
      trims.push(length - like >= 0.5 ? like : 0);
    } else {
      const from = Math.max(0, length - MATCH_WINDOW_SECONDS);
      const tail = await gray(["-ss", String(from), "-i", files[i]]);
      const head = await gray(["-i", files[i + 1], "-frames:v", "1"]);
      const size = w * h;
      let best = { error: Infinity, index: 0 };
      for (let frame = 0; frame < Math.floor(tail.length / size); frame += 1) {
        let sum = 0;
        for (let j = 0; j < size; j += 1) sum += (tail[frame * size + j] - head[j]) ** 2;
        if (sum / size < best.error) best = { error: sum / size, index: frame };
      }
      trims.push(best.error <= MATCH_MAX_ERROR ? Math.max(0, Number((length - from - best.index / 24).toFixed(3))) : 0);
    }
  }
  return trims;
}

/** Seam gains of a list of clips whose last `trimEnd` seconds (a number, or one per clip) will be cut before they are joined. */
export async function seamGainsOf(ffmpegPath, files, trimEnd = 0) {
  const ends = await Promise.all(files.map(async (file, i) => frameRgb(ffmpegPath, file, Math.max(0, (await clipSeconds(ffmpegPath, file)) - trimOf(trimEnd, i) - 0.1))));
  const starts = await Promise.all(files.map((file) => frameRgb(ffmpegPath, file, 0)));
  return seamGains(ends, starts);
}

/** What the quality check looks for in a clip: black frames and frozen frames. */
export async function checkClip(ffmpegPath, file) {
  const { stderr } = await runCapture(ffmpegFor(ffmpegPath), ["-hide_banner", "-nostats", "-i", file, "-vf", "blackdetect=d=0.3:pix_th=0.1,freezedetect=n=-55dB:d=1", "-an", "-f", "null", "-"]);
  const issues = [];
  for (const match of stderr.matchAll(/black_start:([\d.]+) black_end:([\d.]+) black_duration:([\d.]+)/g)) issues.push({ type: "black", start: Number(match[1]), seconds: Number(match[3]) });
  const starts = [...stderr.matchAll(/freeze_start: ([\d.]+)/g)].map((match) => Number(match[1]));
  const lengths = [...stderr.matchAll(/freeze_duration: ([\d.]+)/g)].map((match) => Number(match[1]));
  starts.forEach((start, i) => issues.push({ type: "freeze", start, seconds: lengths[i] ?? 0 }));
  const duration = Number((stderr.match(/Duration: (\d+):(\d+):([\d.]+)/) ?? []).slice(1).reduce((total, part, i) => total + Number(part) * [3600, 60, 1][i], 0).toFixed(2));
  return { durationSeconds: duration, issues };
}

export { CODEC_IDS, codecLabels } from "./codecs.mjs";

/** Which of the codecs this ffmpeg can encode (a missing NVENC or an old build leaves it out). */
export async function availableCodecs(ffmpegPath) {
  try {
    const { stdout } = await runCapture(ffmpegFor(ffmpegPath), ["-hide_banner", "-encoders"], { timeoutMs: 20_000 });
    const text = stdout.toString();
    return CODEC_IDS.filter((id) => new RegExp(`\\b${CODECS[id].encoder}\\b`).test(text));
  } catch {
    return [];
  }
}

/**
 * The finished video: the joined clips plus (optionally) the mixed sound track and burned-in subtitles, encoded with the
 * chosen codec. Subtitles are burned from a copy next to a temporary working folder, so the path needs no escaping.
 */
/** True when the file has an audio stream (a generated clip may come without sound). */
export async function hasAudioStream(ffmpegPath, file) {
  const { stdout } = await runCapture(ffprobeFor(ffmpegPath), ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", file], { timeoutMs: 30_000 });
  return stdout.toString().trim().length > 0;
}

/**
 * `music`: the project's music, put under the sound of the video when no mixed sound track (`audio`) is given: half the level, and it
 * ducks (side-chain) while the video has speech or other sound. A video without sound gets the music alone at full level. The music is cut or padded to the length of the picture.
 */
export async function exportVideo({ ffmpegPath, video, audio, music, musicStart = 0, subtitles, overlays, codec = "h264", output }) {
  const choice = CODECS[codec];
  if (!choice) throw new HttpError(400, "지원하지 않는 코덱입니다.");
  if (!(await availableCodecs(ffmpegPath)).includes(codec)) throw new HttpError(400, `이 PC의 ffmpeg에서 ${choice.label}을(를) 쓸 수 없습니다.`);
  const work = await mkdtemp(path.join(os.tmpdir(), "vsom-export-"));
  const ext = path.extname(output);
  const temp = `${output.slice(0, -ext.length)}.part${ext}`;
  try {
    const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", video];
    let inputs = 1;
    if (audio) {
      args.push("-i", audio);
      inputs += 1;
    }
    const mixMusic = Boolean(music) && !audio;
    const videoSound = mixMusic ? await hasAudioStream(ffmpegPath, video) : false;
    if (mixMusic) {
      // The music starts at `musicStart` seconds of the song (a lip sync video starts where the song begins).
      args.push(...(musicStart > 0 ? ["-ss", String(musicStart)] : []), "-i", music);
      inputs += 1;
    }
    // Overlays: text and typography are drawn as subtitles (ASS), pictures and videos are overlaid; `overlays` = { items (see cleanOverlays), files: { project path: file }, width, height }.
    const texts = overlays?.items.filter((item) => item.type === "text" || item.type === "typo") ?? [];
    const fileOf = (item) => overlays.files[item.type === "video" ? item.video : item.image];
    const pictures = (overlays?.items ?? []).filter((item) => (item.type === "image" || item.type === "video") && fileOf(item));
    const filters = [];
    if (subtitles) {
      await writeFile(path.join(work, "sub.srt"), subtitles, "utf8");
      filters.push("subtitles=sub.srt:force_style='FontName=Malgun Gothic,FontSize=20,Outline=2,Shadow=0,MarginV=36'");
    }
    if (texts.length) {
      await writeFile(path.join(work, "ov.ass"), assOf(texts, overlays), "utf8");
      filters.push("subtitles=ov.ass");
    }
    const complex = [];
    let videoMap = "0:v:0";
    if (pictures.length) {
      const first = inputs;
      for (const item of pictures) {
        args.push(...pictureInput(item, fileOf(item)));
        inputs += 1;
      }
      const graph = pictureGraph(pictures, { width: overlays.width, base: "[b0]", first });
      complex.push(`[0:v]${filters.length ? filters.join(",") : "null"}[b0]`, graph.filter);
      videoMap = graph.label;
    } else if (filters.length) args.push("-vf", filters.join(","));
    args.push("-map", videoMap.startsWith("[") ? videoMap : "0:v:0");
    // The sound track is padded with silence so a track shorter than the picture never cuts the end of the video.
    if (audio) args.push("-map", "1:a:0", "-af", "apad", "-shortest");
    else if (mixMusic) {
      // The music is cut to the length of the picture here, so nothing runs on without an end (an endless pad plus -shortest can stall).
      const seconds = await clipSeconds(ffmpegPath, video);
      const cut = `atrim=0:${seconds.toFixed(3)},asetpts=PTS-STARTPTS`;
      if (videoSound) {
        complex.push(`[0:a:0]aresample=44100,aformat=channel_layouts=stereo,asplit=2[v][vkey];[1:a:0]${cut},aresample=44100,aformat=channel_layouts=stereo,volume=0.5[m];[m][vkey]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=500:makeup=1[md];[v][md]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95[a]`);
      } else complex.push(`[1:a:0]${cut}[a]`);
      args.push("-map", "[a]");
    } else args.push("-map", "0:a:0?");
    if (complex.length) args.push("-filter_complex", complex.join(";"));
    // Looped pictures never end: the picture length stops the output.
    if (pictures.length) args.push("-t", (await clipSeconds(ffmpegPath, video)).toFixed(3));
    args.push("-c:v", choice.encoder, ...choice.args, "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", temp);
    await mkdir(path.dirname(output), { recursive: true });
    await runCapture(ffmpegFor(ffmpegPath), args, { cwd: work });
    await rename(temp, output);
  } catch (error) {
    await rm(temp, { force: true });
    throw new HttpError(500, `내보내지 못했습니다: ${error.message}`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export { buildMixFilter, ROLES };
