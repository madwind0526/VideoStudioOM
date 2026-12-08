import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { adjustFilters, editArgs } from "../server/engine/edit.mjs";
import { runTool } from "../server/engine/tools.mjs";

const ffmpeg = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
const size = (file) => execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]).toString().trim();
const seconds = (file) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString().trim());

test("edit args: options are checked before ffmpeg runs", () => {
  assert.throws(() => editArgs("gif", { inputs: ["a.png"], output: "o.gif" }), /2장 이상/);
  assert.throws(() => editArgs("gif", { inputs: ["a", "b"], output: "o.gif", effect: "spin" }), /화면 전환/);
  assert.throws(() => editArgs("gif", { inputs: ["a", "b"], output: "o.gif", effect: "fade", delay: 0.5, transition: 0.8 }), /전환 시간/);
  assert.throws(() => editArgs("adjust", { kind: "image", inputs: ["a"], output: "o.png" }), /하나 이상/);
  assert.throws(() => editArgs("trim", { inputs: ["a"], output: "o.mp4", start: 5, end: 3 }), /끝 시간/);
  assert.throws(() => editArgs("join", { inputs: ["a", "b"], output: "o.mp4", effect: "fade", transition: 1, info: [{ duration: 1.5 }, { duration: 4 }] }), /전환 시간/);
  assert.equal(adjustFilters({ width: 801, rotate: 90, flip: "h", look: "gray" }), "scale=802:-2:flags=lanczos,transpose=1,hflip,hue=s=0");
  assert.equal(adjustFilters({}), "");
});

test("media_edit: gif with a fade, stitch, adjust, join with a transition, trim, speed, audio, frame (real ffmpeg)", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "vsom-edit-"));
  const p = (name) => path.join(dir, name);
  try {
    for (const [i, color] of ["red", "green", "blue"].entries()) ffmpeg("-f", "lavfi", "-i", `color=c=${color}:s=320x180`, "-frames:v", "1", p(`c${i}.png`));
    for (const [i, color] of ["red", "blue"].entries()) ffmpeg("-f", "lavfi", "-i", `color=c=${color}:s=320x180:d=2:r=25`, "-f", "lavfi", "-i", "sine=f=440:d=2", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", p(`v${i}.mp4`));
    const run = (inputs) => runTool({ tool: "media_edit", inputs, connections: {} });
    const imgs = [0, 1, 2].map((i) => p(`c${i}.png`));

    const gif = await run({ op: "gif", input_paths: imgs, output_path: p("o.gif"), delay: 0.5, effect: "fade", transition: 0.2, width: 160, fps: 10 });
    assert.equal(gif.ok, true, gif.error);
    assert.equal(size(p("o.gif")), "160,90");
    assert.ok((await stat(p("o.gif"))).size > 100);

    const stitched = await run({ op: "stitch", input_paths: imgs, direction: "h", output_path: p("s.png") });
    assert.equal(stitched.ok, true, stitched.error);
    assert.equal(size(p("s.png")), "960,180");

    const turned = await run({ op: "adjust", kind: "image", input_path: imgs[0], width: 100, rotate: 90, output_path: p("a.png") });
    assert.equal(turned.ok, true, turned.error);
    assert.equal(size(p("a.png")), "56,100");

    const joined = await run({ op: "join", input_paths: [p("v0.mp4"), p("v1.mp4")], effect: "fade", transition: 0.5, output_path: p("j.mp4") });
    assert.equal(joined.ok, true, joined.error);
    assert.ok(Math.abs(seconds(p("j.mp4")) - 3.5) < 0.2, `length ${seconds(p("j.mp4"))}`);
    const plain = await run({ op: "join", input_paths: [p("v0.mp4"), p("v1.mp4")], output_path: p("j2.mp4") });
    assert.equal(plain.ok, true, plain.error);
    assert.ok(Math.abs(seconds(p("j2.mp4")) - 4) < 0.2);

    const trimmed = await run({ op: "trim", input_path: p("v0.mp4"), start: 0.5, end: 1.5, output_path: p("t.mp4") });
    assert.equal(trimmed.ok, true, trimmed.error);
    assert.ok(Math.abs(seconds(p("t.mp4")) - 1) < 0.2);

    const fast = await run({ op: "speed", input_path: p("v0.mp4"), factor: 2, output_path: p("f.mp4") });
    assert.equal(fast.ok, true, fast.error);
    assert.ok(Math.abs(seconds(p("f.mp4")) - 1) < 0.2);

    assert.equal((await run({ op: "audio", input_path: p("v0.mp4"), mode: "mp3", output_path: p("a.mp3") })).ok, true);
    assert.equal((await run({ op: "audio", input_path: p("v0.mp4"), mode: "remove", output_path: p("m.mp4") })).ok, true);
    const frame = await run({ op: "frame", input_path: p("v0.mp4"), time: 1, output_path: p("fr.png") });
    assert.equal(frame.ok, true, frame.error);
    assert.equal(size(p("fr.png")), "320,180");

    const bad = await run({ op: "gif", input_paths: [imgs[0]], output_path: p("bad.gif") });
    assert.equal(bad.ok, false);
    assert.equal(bad.code, "bad_input");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("video pieces: the frame range and the upscaler of each piece", async () => {
  const { videoPieceGraph } = await import("../server/engine/graphs.mjs");
  const model = videoPieceGraph({ video: "a.mp4", workflow: "model", model: "realesr-general-x4v3.pth", scale: 2, skip: 32, cap: 16, fps: 24, seed: 1, prefix: "p" });
  assert.equal(model[1].inputs.skip_first_frames, 32);
  assert.equal(model[1].inputs.frame_load_cap, 16);
  assert.equal(model[1].inputs.format, "None"); // other formats cut the frame count to 8n+1 and the size to a multiple of 32
  assert.equal(model[4].inputs.scale_by, 0.5);
  assert.equal(model[5].inputs.frame_rate, 24);
  const seed = videoPieceGraph({ video: "a.mp4", workflow: "seedvr2", model: "x.safetensors", scale: 2, skip: 0, cap: 21, fps: 24, resolution: 1408, seed: 3, prefix: "p" });
  assert.equal(seed[4].inputs.resolution, 1408);
  assert.equal(seed[5].inputs.images[0], "4");
});
