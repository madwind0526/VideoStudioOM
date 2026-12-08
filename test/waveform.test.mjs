import assert from "node:assert/strict";
import test from "node:test";

import { peaksOf } from "../server/waveform.mjs";

const pcm = (values) => {
  const buffer = Buffer.alloc(values.length * 2);
  values.forEach((value, i) => buffer.writeInt16LE(value, i * 2));
  return buffer;
};

test("peaksOf takes the largest absolute sample of each part, scaled to 0-255", () => {
  assert.deepEqual(peaksOf(pcm([0, 16384, -32768, 100]), 2), [128, 255]);
});

test("peaksOf of silence or nothing is flat", () => {
  assert.deepEqual(peaksOf(pcm([0, 0, 0, 0]), 2), [0, 0]);
  assert.deepEqual(peaksOf(Buffer.alloc(0), 3), [0, 0, 0]);
});
