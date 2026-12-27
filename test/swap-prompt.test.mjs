import assert from "node:assert/strict";
import test from "node:test";

import { swapPrompt } from "../shared/swapPrompt.mjs";

test("swap prompt: the person, the outfit lock, a place and a prop are named by picture number", () => {
  const text = swapPrompt({ pictures: [{ role: "identity" }, { role: "background", name: "복도" }, { role: "prop", name: "우산" }] });
  assert.match(text, /^Use <Video 1> as the master video\. Replace the person in <Video 1> with the person shown in <Picture 1>/);
  // the clothes come from the picture, never from words
  assert.match(text, /wears exactly the outfit shown in <Picture 1>/);
  assert.doesNotMatch(text, /sweater|chestnut/);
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

test("swap prompt: a clothing picture dresses the person", () => {
  const text = swapPrompt({ pictures: [{ role: "identity" }, { role: "clothing" }] });
  assert.match(text, /wears exactly the outfit shown in <Picture 2>/);
});

test("swap prompt: a second picture of the person only adds the face and the outfit to picture 1 and the video", () => {
  const text = swapPrompt({ pictures: [{ role: "identity", who: "a" }, { role: "identity", who: "a" }] });
  assert.match(text, /From <Picture 1> take the person \(the body and the overall look\); the face and the outfit of the new person are the face and the outfit shown in <Picture 2>/);
  assert.match(text, /Take ONLY the face and the outfit from <Picture 2>/);
  assert.match(text, /wears exactly the outfit shown in <Picture 2>/);
});

test("swap prompt: says nothing about sitting or standing (the video decides the posture)", () => {
  assert.doesNotMatch(swapPrompt({ pictures: [{ role: "identity" }] }), /sitting|standing|posture of the person/);
});

test("swap prompt: a drawn (anime) sheet makes only the person drawn; a normal sheet leaves the prompt as it was", () => {
  const plain = swapPrompt({ pictures: [{ role: "identity", who: "a" }] });
  const drawn = swapPrompt({ pictures: [{ role: "identity", who: "a", drawn: true }] });
  assert.doesNotMatch(plain, /anime/);
  assert.match(drawn, /keeps the drawn anime look of <Picture 1>/);
  assert.match(drawn, /the background and everything else in <Video 1> stay a live-action photograph/);
  assert.match(drawn, /hair colour, the hairstyle and the clothes of the new person are exactly those of <Picture 1>/);
  // nothing else changes: the drawn prompt is the plain one plus those sentences
  assert.equal(drawn.replace(/ The new person keeps the drawn anime look.*?remains\./, ""), plain);
});
