// Size, length, frame rate and codec of a video, read with ffprobe for the info panel of the editor.
import { ffprobeFor } from "./probe.mjs";
import { runCapture } from "./post.mjs";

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
