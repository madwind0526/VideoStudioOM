// Size, length, frame rate and codec of a video, read with ffprobe for the info panel of the editor.
import { ffprobeFor } from "./probe.mjs";
import { runCapture } from "./post.mjs";
import { ffmpegFor } from "./concat.mjs";

/** "30000/1001" -> 29.97, "24/1" -> 24, "0/0" -> null. */
export function frameRate(text) {
  const [top, bottom] = String(text ?? "").split("/").map(Number);
  return Number.isFinite(top) && Number.isFinite(bottom) && bottom > 0 && top > 0 ? Math.round((top / bottom) * 100) / 100 : null;
}

/** The ffprobe JSON (`-show_streams -show_format`) reduced to what the panel shows. */
export function infoFrom(json) {
  const video = (json.streams ?? []).find((stream) => stream.codec_type === "video");
  const sound = (json.streams ?? []).find((stream) => stream.codec_type === "audio");
  const seconds = Number(json.format?.duration ?? video?.duration);
  return {
    width: video?.width ?? null,
    height: video?.height ?? null,
    fps: frameRate(video?.avg_frame_rate) ?? frameRate(video?.r_frame_rate),
    seconds: Number.isFinite(seconds) ? Math.round(seconds * 100) / 100 : null,
    codec: video?.codec_name ?? null,
    audio: sound ? sound.codec_name : null,
  };
}

export async function mediaInfoOf(file, { ffmpegPath }) {
  const { stdout } = await runCapture(ffprobeFor(ffmpegPath), ["-v", "error", "-show_streams", "-show_format", "-of", "json", file], { timeoutMs: 30_000 });
  return infoFrom(JSON.parse(stdout.toString("utf8")));
}

/** The seconds where another shot starts, from the ffmpeg `select='gt(scene,..)',showinfo` log (cuts closer than 0.5 s count once). */
export function cutTimes(log) {
  const times = [...String(log).matchAll(/pts_time:([\d.]+)/g)].map((match) => Number(match[1])).filter((time) => time > 0.3);
  return times.filter((time, i) => i === 0 || time - times[i - 1] >= 0.5).map((time) => Math.round(time * 100) / 100);
}

/** Where the shots of a video change (a reference video is followed per shot, see h3_reference_video). */
export async function cutsOf(file, { ffmpegPath }) {
  const { stderr } = await runCapture(ffmpegFor(ffmpegPath), ["-hide_banner", "-i", file, "-vf", "select='gt(scene,0.3)',showinfo", "-an", "-f", "null", "-"], { timeoutMs: 120_000 });
  return cutTimes(stderr);
}
