import assert from "node:assert/strict";
import test from "node:test";

import { parseSilences, planPieces } from "../server/dialogue.mjs";

test("parseSilences reads silencedetect lines, also a silence that runs to the end", () => {
  const text = "[silencedetect @ 0x1] silence_start: 1.5\n[silencedetect @ 0x1] silence_end: 2.1 | silence_duration: 0.6\n[silencedetect @ 0x1] silence_start: 9.25";
  assert.deepEqual(parseSilences(text), [{ start: 1.5, end: 2.1 }, { start: 9.25, end: Infinity }]);
});

test("planPieces cuts in the middle of the last pause that keeps a piece within 15 seconds", () => {
  const pieces = planPieces(40, [{ start: 5, end: 6 }, { start: 13, end: 14 }, { start: 16, end: 17 }, { start: 28, end: 29 }], { max: 15, min: 2 });
  assert.deepEqual(pieces, [{ start: 0, end: 13.5 }, { start: 13.5, end: 28.5 }, { start: 28.5, end: 40 }]);
  assert.ok(pieces.every((piece) => piece.end - piece.start <= 15.001));
  assert.equal(pieces[0].start, 0);
  assert.equal(pieces.at(-1).end, 40);
});

test("planPieces cuts at the maximum when there is no pause, and joins a tiny rest to the piece before", () => {
  assert.deepEqual(planPieces(31, [], { max: 15, min: 2 }), [{ start: 0, end: 15 }, { start: 15, end: 30 }, { start: 30, end: 31 }]);
  // a rest of 0.5 s would join the piece before only when that stays within 15 s; 15.5 s does not, so it is a piece of its own
  assert.deepEqual(planPieces(30.5, [], { max: 15, min: 2 }).map((piece) => piece.end), [15, 30, 30.5]);
  // a rest that fits is joined: 15.5 s as 15 + 0.5 does not fit, but 14 + a rest of 1 does
  assert.deepEqual(planPieces(15, [], { max: 15, min: 2 }), [{ start: 0, end: 15 }]);
  assert.deepEqual(planPieces(10, [], { max: 15, min: 2 }), [{ start: 0, end: 10 }]);
});

test("a long quiet stretch is a silent piece of its own, cut into equal parts of at most 15 seconds", () => {
  const pieces = planPieces(60, [{ start: 8, end: 40 }, { start: 3, end: 3.8 }], { max: 15, min: 2, gap: 3 });
  // speech up to the quiet (a little of it stays on each side), three equal silent parts of 10.53 s, speech after it cut at 15 s
  assert.deepEqual(
    pieces.map((piece) => [piece.start, piece.end, Boolean(piece.silent)]),
    [[0, 8.2, false], [8.2, 18.73, true], [18.73, 29.27, true], [29.27, 39.8, true], [39.8, 54.8, false], [54.8, 60, false]],
  );
  assert.ok(pieces.every((piece) => piece.end - piece.start <= 15.001));
});

test("soundStart tells how long a file is quiet at its start", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const { soundStart } = await import("../server/dialogue.mjs");
  const dir = await mkdtemp(path.join(os.tmpdir(), "vsom-start-"));
  try {
    const file = path.join(dir, "song.wav");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono", "-f", "lavfi", "-i", "sine=frequency=440:duration=2:sample_rate=16000", "-filter_complex", "[0:a]atrim=0:3[q];[q][1:a]concat=n=2:v=0:a=1", file]);
    const seconds = await soundStart("", file);
    assert.ok(seconds > 2.8 && seconds < 3.2, `quiet part is 3 s, got ${seconds}`);
    const loud = path.join(dir, "loud.wav");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2:sample_rate=16000", loud]);
    assert.equal(await soundStart("", loud), 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
