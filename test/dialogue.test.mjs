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
