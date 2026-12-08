// Peaks of an audio file for the timeline of the editor, made once with ffmpeg and kept in <dataDir>/waveform-cache/
// (made again when the audio is newer).
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { ffmpegFor } from "./concat.mjs";
import { runCapture } from "./post.mjs";

const RATE = 8000;
export const BINS_PER_SECOND = 50;
const MAX_BINS = 30_000;

/** Largest absolute sample of each of `bins` equal parts of 16-bit little-endian mono PCM, scaled to 0-255. */
export function peaksOf(pcm, bins) {
  const samples = Math.floor(pcm.length / 2);
  const peaks = new Array(bins).fill(0);
  if (samples === 0) return peaks;
  for (let i = 0; i < samples; i += 1) {
    const bin = Math.min(bins - 1, Math.floor((i * bins) / samples));
    const value = Math.abs(pcm.readInt16LE(i * 2));
    if (value > peaks[bin]) peaks[bin] = value;
  }
  return peaks.map((value) => Math.min(255, Math.round((value / 32768) * 255)));
}

/** `audio` = { target, mtimeMs }, `key` any text that names it (project and path). Returns { seconds, peaks }. */
export async function waveformOf(audio, key, { ffmpegPath, dataDir }) {
  const target = path.join(dataDir, "waveform-cache", `${createHash("sha1").update(key).digest("hex")}.json`);
  const made = await fs.stat(target).catch(() => null);
  if (made && made.size > 0 && made.mtimeMs >= audio.mtimeMs) return JSON.parse(await fs.readFile(target, "utf8"));
  const { stdout } = await runCapture(ffmpegFor(ffmpegPath), ["-v", "error", "-i", audio.target, "-vn", "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"], { timeoutMs: 120_000 });
  const seconds = Math.floor(stdout.length / 2) / RATE;
  const result = { seconds, peaks: peaksOf(stdout, Math.max(1, Math.min(MAX_BINS, Math.ceil(seconds * BINS_PER_SECOND)))) };
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, JSON.stringify(result));
  return result;
}
