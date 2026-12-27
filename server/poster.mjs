// A small JPEG of a video's first scene for the cards, made once with ffmpeg and kept in <dataDir>/poster-cache/ (made again when the
// video's time is not the one it was made for). The cards show this picture instead of loading the video itself.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { ffmpegFor } from "./concat.mjs";
import { HttpError } from "./http.mjs";
import { runCapture } from "./post.mjs";

const POSTER_WIDTH = 480;
let workers = 0;
const waiting = [];

/** `video` = { target, mtimeMs } of the video file, `key` any text that names it (project and path). Returns { target, size, mime } of the JPEG. */
export async function posterFile(video, key, { ffmpegPath, dataDir }) {
  const target = path.join(dataDir, "poster-cache", `${createHash("sha1").update(key).digest("hex")}.jpg`);
  const made = await fs.stat(target).catch(() => null);
  if (!made || made.size === 0 || Math.abs(made.mtimeMs - video.mtimeMs) > 1) {
    if (workers >= 3) await new Promise((resolve) => waiting.push(resolve));
    workers += 1;
    try {
      await fs.mkdir(path.dirname(target), { recursive: true });
      const part = `${target}.part.jpg`;
      // A little into the clip (the very first frame is often black); a clip shorter than that gives its first frame; a single
      // picture (ffmpeg makes nothing when it is asked to seek in one) is read without seeking.
      for (const seek of [["-ss", "0.5"], ["-ss", "0"], []]) {
        await runCapture(ffmpegFor(ffmpegPath), ["-v", "error", "-y", ...seek, "-i", video.target, "-frames:v", "1", "-vf", `scale='min(${POSTER_WIDTH},iw)':-2`, "-q:v", "4", part], { timeoutMs: 30_000 }).catch(() => undefined);
        if ((await fs.stat(part).catch(() => null))?.size > 0) break;
      }
      if (!((await fs.stat(part).catch(() => null))?.size > 0)) throw new HttpError(404, "썸네일을 만들지 못했습니다.");
      await fs.rename(part, target);
      // The picture carries the video's time: another version put on the same path (an older file) makes it again.
      await fs.utimes(target, new Date(), new Date(video.mtimeMs)).catch(() => undefined);
    } finally {
      workers -= 1;
      waiting.shift()?.();
    }
  }
  const info = await fs.stat(target);
  return { target, size: info.size, mime: "image/jpeg" };
}
