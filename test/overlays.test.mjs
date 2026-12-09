import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { assOf, cleanOverlays, pictureGraph } from "../server/overlays.mjs";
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

test("a chosen font reaches the subtitle file, and the font list puts the favourites first", async () => {
  const items = cleanOverlays({ overlays: [{ type: "text", text: "A", start: 0, end: 2, font: "Gungsuh", lineFactor: 1.2 }] });
  assert.equal(items[0].font, "Gungsuh");
  assert.ok(assOf(items, { width: 480, height: 640 }).includes(`${BS}fnGungsuh`));
  const { parseFontLines, orderFonts } = await import("../server/fonts.mjs");
  const { favourites, others } = orderFonts(parseFontLines(["Zeta\tZ", "Malgun Gothic\t맑은 고딕", "Zeta\tdup", "Alpha"]));
  assert.deepEqual(favourites.map((f) => f.name), ["Malgun Gothic"]);
  assert.deepEqual(others.map((f) => f.name), ["Alpha", "Zeta"]);
});

test("a text entrance becomes a move, a growth or a blur in the subtitle file; an unknown one is dropped", () => {
  const ass = (anim) => assOf(cleanOverlays({ overlays: [{ type: "text", text: "A", start: 0, end: 2, x: 0.5, y: 0.5, anim }] }), { width: 480, height: 640 });
  assert.ok(ass("rise").includes(`${BS}move(240,358,240,320,0,500)`));
  assert.ok(ass("slide").includes(`${BS}move(202,320,240,320,0,500)`));
  assert.ok(ass("zoom").includes(`${BS}fscx50`) && ass("zoom").includes(`${BS}pos(240,320)`));
  assert.ok(ass("blur").includes(`${BS}blur12`));
  const both = assOf(cleanOverlays({ overlays: [{ type: "text", text: "A", start: 0, end: 2, x: 0.5, y: 0.5, anim: "shrink", animOut: "blur" }] }), { width: 480, height: 640 });
  assert.ok(both.includes(`${BS}fscx150`) && both.includes(`${BS}t(1500,2000,0.5,${BS}blur12)`), "shrink comes in, blur goes out in the last half second");
  const slideOut = assOf(cleanOverlays({ overlays: [{ type: "text", text: "A", start: 0, end: 2, x: 0.5, y: 0.5, animOut: "slide" }] }), { width: 480, height: 640 });
  assert.ok(!slideOut.includes(`${BS}move`) && !slideOut.includes(`${BS}t(`), "an effect that moves is no exit");
  assert.ok(!ass("spin").includes(`${BS}move`) && ass("spin").includes(`${BS}pos(240,320)`));
});

test("imageGraph chains the pictures over the base picture", () => {
  const items = cleanOverlays({ overlays: [0, 1].map((i) => ({ type: "image", image: "assets/images/a.png", start: i, end: i + 2, size: 0.25, fadeIn: 0.2 })) });
  const { filter, label } = pictureGraph(items, { width: 480, first: 3 });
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

test("cleanOverlays knows typography (a style) and video overlays (a project file and a start second)", () => {
  const items = cleanOverlays({
    overlays: [
      { type: "typo", style: "lower", text: "제목", sub: "부제", start: 0, end: 4, accent: "#112233" },
      { type: "typo", style: "weird", text: "x", start: 0, end: 1 },
      { type: "typo", text: " ", start: 0, end: 1 },
      { type: "video", video: "assets/video/clip-scene-1.mp4", start: 1, end: 3, from: 2.5, size: 0.4 },
      { type: "video", video: "/etc/passwd", start: 1, end: 3 },
    ],
  });
  assert.deepEqual(items.map((item) => item.type), ["typo", "typo", "video"]);
  assert.deepEqual([items[0].style, items[0].accent, items[1].style], ["lower", "#112233", "title"]);
  assert.deepEqual([items[2].from, items[2].size], [2.5, 0.4]);
});

test("a counter becomes a run of events that end on the target number; a lower third has a bar and a text", () => {
  const counter = cleanOverlays({ overlays: [{ type: "typo", style: "counter", text: "142", sub: "KM", start: 0, end: 4, size: 0.1 }] });
  const lines = assOf(counter, { width: 480, height: 640 }).split("\n").filter((line) => line.startsWith("Dialogue"));
  assert.ok(lines.length > 10, `${lines.length} events`);
  assert.match(lines[0], /,0:00:00\.00,0:00:00\.\d\d,/);
  assert.match(lines[lines.length - 1], /,0:00:04\.00,Default,.*142/);
  const numbers = lines.map((line) => Number(/\}(\d+)/.exec(line)?.[1]));
  assert.deepEqual(numbers, [...numbers].sort((a, b) => a - b), "the number only goes up");
  const lower = cleanOverlays({ overlays: [{ type: "typo", style: "lower", text: "Hello", sub: "World", start: 0, end: 3, y: 0.8 }] });
  const events = assOf(lower, { width: 480, height: 640 }).split("\n").filter((line) => line.startsWith("Dialogue"));
  assert.equal(events.length, 3, "bar, line, sub line");
  assert.ok(events[0].includes(`${BS}p1`), "the first event draws the bar");
});

test("export draws a video overlay in its window and lets it go when the video has ended", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vsom-overlay-video-"));
  try {
    const video = path.join(root, "v.mp4");
    const small = path.join(root, "s.mp4");
    ffmpeg("-f", "lavfi", "-i", "color=c=black:s=320x240:d=4:r=24", "-pix_fmt", "yuv420p", video);
    ffmpeg("-f", "lavfi", "-i", "color=c=blue:s=64x64:d=1:r=24", "-pix_fmt", "yuv420p", small);
    const items = cleanOverlays({ overlays: [{ type: "video", video: "assets/video/s.mp4", start: 1, end: 3, x: 0.5, y: 0.5, size: 0.4 }] });
    const output = path.join(root, "out.mp4");
    await exportVideo({ ffmpegPath: "", video, codec: "h264", output, overlays: { items, files: { "assets/video/s.mp4": small }, width: 320, height: 240 } });
    const frame = (at) => execFileSync("ffmpeg", ["-v", "error", "-ss", String(at), "-i", output, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 24 });
    const blue = (buffer) => {
      let n = 0;
      for (let i = 0; i < buffer.length; i += 3) if (buffer[i + 2] > 150 && buffer[i] < 80) n += 1;
      return n;
    };
    assert.equal(blue(frame(0.5)), 0, "not yet");
    assert.ok(blue(frame(1.5)) > 1000, "while its video runs");
    assert.equal(blue(frame(2.5)), 0, "its video has ended");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("export draws a typography title and a lower third bar", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vsom-overlay-typo-"));
  try {
    const video = path.join(root, "v.mp4");
    ffmpeg("-f", "lavfi", "-i", "color=c=black:s=320x240:d=3:r=24", "-pix_fmt", "yuv420p", video);
    const items = cleanOverlays({
      overlays: [
        { type: "typo", style: "title", text: "ABC", start: 0.5, end: 2.5, x: 0.5, y: 0.3, size: 0.2, color: "#00ff00" },
        { type: "typo", style: "lower", text: "Hi", start: 0.5, end: 2.5, x: 0.5, y: 0.85, size: 0.06, color: "#ffffff", accent: "#ff0000" },
      ],
    });
    const output = path.join(root, "out.mp4");
    await exportVideo({ ffmpegPath: "", video, codec: "h264", output, overlays: { items, files: {}, width: 320, height: 240 } });
    const frame = (at) => execFileSync("ffmpeg", ["-v", "error", "-ss", String(at), "-i", output, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 24 });
    const count = (buffer, test) => {
      let n = 0;
      for (let i = 0; i < buffer.length; i += 3) if (test(buffer[i], buffer[i + 1], buffer[i + 2])) n += 1;
      return n;
    };
    const green = (r, g, b) => g > 150 && r < 80 && b < 80;
    const red = (r, g, b) => r > 150 && g < 80 && b < 80;
    const inside = frame(1.5);
    assert.ok(count(inside, green) > 100, "the title");
    assert.ok(count(inside, red) > 2000, "the bar");
    const outside = frame(2.8);
    assert.equal(count(outside, green) + count(outside, red), 0, "both are gone after their time");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
