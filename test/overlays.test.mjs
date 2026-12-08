import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { assOf, cleanOverlays, imageGraph } from "../server/overlays.mjs";
import { exportVideo } from "../server/post.mjs";

const ffmpeg = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
const BS = String.fromCharCode(92);

test("cleanOverlays drops broken entries and keeps numbers inside their limits", () => {
  const items = cleanOverlays({
    overlays: [
      { type: "text", text: "안녕", start: 1, end: 3, x: 2, y: -1, size: 5, color: "red" },
      { type: "text", text: "  ", start: 0, end: 1 },
      { type: "image", image: "assets/images/1-1.png", start: 2, end: 1 },
      { type: "image", image: "../secret.png", start: 0, end: 2 },
      { type: "image", image: "assets/images/1-1.png", start: 0, end: 2, size: 0.3 },
      { type: "other" },
    ],
  });
  assert.equal(items.length, 2);
  assert.deepEqual([items[0].x, items[0].y, items[0].size, items[0].color], [1, 0, 0.5, "#ffffff"]);
  assert.equal(items[1].type, "image");
});

test("assOf writes one centred event per text with its colour, size and fade", () => {
  const items = cleanOverlays({ overlays: [{ type: "text", text: `줄1${BS}n${"\n"}줄2 {x}`, start: 1, end: 3, x: 0.5, y: 0.8, size: 0.05, color: "#ff8800", fadeIn: 0.3 }] });
  const ass = assOf(items, { width: 480, height: 640 });
  assert.match(ass, /PlayResX: 480/);
  assert.ok(ass.includes(`${BS}an5${BS}pos(240,512)`));
  assert.ok(ass.includes(`${BS}1c&H0088FF&`), "colour is BGR");
  assert.ok(ass.includes(`${BS}fad(300,0)`));
  assert.ok(ass.includes(`${BS}N`) && !ass.includes("{x}"), "line break kept, braces of the text removed");
});

test("imageGraph chains the pictures over the base picture", () => {
  const items = cleanOverlays({ overlays: [0, 1].map((i) => ({ type: "image", image: "assets/images/a.png", start: i, end: i + 2, size: 0.25, fadeIn: 0.2 })) });
  const { filter, label } = imageGraph(items, { width: 480, first: 3 });
  assert.match(filter, /\[3:v\]format=rgba,scale=120:-2/);
  assert.match(filter, /\[b0\]\[ov0\]overlay=[^;]*\[ovo0\]/);
  assert.match(filter, /\[ovo0\]\[ov1\]overlay=[^;]*\[ovo1\]/);
  assert.equal(label, "[ovo1]");
});

test("export draws a text and a picture overlay only while they are on, and still ends with the video", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vsom-overlay-"));
  try {
    const video = path.join(root, "v.mp4");
    const picture = path.join(root, "p.png");
    ffmpeg("-f", "lavfi", "-i", "color=c=black:s=320x240:d=4:r=24", "-pix_fmt", "yuv420p", video);
    ffmpeg("-f", "lavfi", "-i", "color=c=red:s=64x64:d=1", "-frames:v", "1", picture);
    const items = cleanOverlays({
      overlays: [
        { type: "text", text: "ABC", start: 1, end: 3, x: 0.5, y: 0.5, size: 0.2, color: "#00ff00", outline: false },
        { type: "image", image: "assets/images/p.png", start: 2, end: 4, x: 0.2, y: 0.2, size: 0.25 },
      ],
    });
    const output = path.join(root, "out.mp4");
    await exportVideo({ ffmpegPath: "", video, codec: "h264", output, overlays: { items, files: { "assets/images/p.png": picture }, width: 320, height: 240 } });
    // brightest/colourful pixels per frame: a frame at `at` seconds as raw rgb
    const frame = (at) => execFileSync("ffmpeg", ["-v", "error", "-ss", String(at), "-i", output, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 24 });
    const count = (buffer, test) => {
      let n = 0;
      for (let i = 0; i < buffer.length; i += 3) if (test(buffer[i], buffer[i + 1], buffer[i + 2])) n += 1;
      return n;
    };
    const green = (r, g, b) => g > 150 && r < 80 && b < 80;
    const red = (r, g, b) => r > 150 && g < 80 && b < 80;
    assert.equal(count(frame(0.5), green), 0, "no text before it starts");
    assert.ok(count(frame(1.5), green) > 100, "text while on");
    assert.equal(count(frame(1.5), red), 0, "picture not yet on");
    assert.ok(count(frame(2.5), red) > 500, "picture while on");
    assert.equal(count(frame(3.5), green), 0, "text gone");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
