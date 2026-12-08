import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { concatMedia } from "../server/concat.mjs";
import { cleanTrims } from "../server/trims.mjs";

const ffmpeg = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
const duration = (file) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString());

test("cleanTrims keeps clip paths with a start of 0 or more and a length of at least half a second", () => {
  const trims = cleanTrims({ clips: { "assets/video/a.mp4": { start: 1, length: 2 }, "assets/images/x.png": { start: 0, length: 3 }, "assets/video/b.mp4": { start: -1, length: 3 }, "assets/video/c.mp4": { start: 0, length: 0.1 } } });
  assert.deepEqual(trims, { "assets/video/a.mp4": { start: 1, length: 2 } });
});

test("a join uses only the trimmed piece of a clip (its start and its length)", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vsom-trim-"));
  try {
    // a: one second red, then one second green; b: one second blue
    const a = path.join(root, "a.mp4");
    const b = path.join(root, "b.mp4");
    ffmpeg("-f", "lavfi", "-i", "color=c=red:s=64x64:d=1:r=24", "-f", "lavfi", "-i", "color=c=green:s=64x64:d=1:r=24", "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0", "-pix_fmt", "yuv420p", a);
    ffmpeg("-f", "lavfi", "-i", "color=c=blue:s=64x64:d=1:r=24", "-pix_fmt", "yuv420p", b);
    const output = path.join(root, "out.mp4");
    await concatMedia({ ffmpegPath: "", kind: "video", inputs: [a, b], output, ranges: [{ start: 1, length: 0.6 }, null] });
    assert.ok(Math.abs(duration(output) - 1.6) < 0.15, `length ${duration(output)}`);
    const pixel = (at) => execFileSync("ffmpeg", ["-v", "error", "-ss", String(at), "-i", output, "-frames:v", "1", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
    const first = pixel(0.2);
    assert.ok(first[1] > 100 && first[0] < 80, `the first piece is green, got ${[...first]}`);
    const second = pixel(1.2);
    assert.ok(second[2] > 100 && second[0] < 80, `then blue, got ${[...second]}`);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
