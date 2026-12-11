import assert from "node:assert/strict";
import test from "node:test";

import { swapPrompt } from "../shared/swapPrompt.mjs";

test("swap prompt: the person, the outfit lock, a place and a prop are named by picture number", () => {
  const text = swapPrompt({ pictures: [{ role: "identity" }, { role: "background", name: "복도" }, { role: "prop", name: "우산" }], look: "wavy chestnut hair", outfit: "a cream knit sweater" });
  assert.match(text, /^Use <Video 1> as the master video\. Replace the person in <Video 1> with the person shown in <Picture 1>/);
  assert.match(text, /wavy chestnut hair/);
  assert.match(text, /wears a cream knit sweater/);
  assert.match(text, /every single frame/);
  assert.match(text, /background and the environment of <Video 1> with <Picture 2> "복도"/);
  assert.match(text, /"우산" is a prop[^.]*\./);
  assert.match(text, /<Picture 3>/);
});

test("swap prompt: without a place picture the environment of the video is kept", () => {
  const text = swapPrompt({ pictures: [{ role: "identity" }] });
  assert.match(text, /Keep the environment, the background and the lighting of <Video 1>/);
  assert.doesNotMatch(text, / is a prop:/);
});
