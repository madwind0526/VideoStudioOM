import assert from "node:assert/strict";
import { test } from "node:test";

import { boardProblems, boardPrompt, hashOf, kreaBoardPrompt } from "../shared/board.mjs";

test("board prompt: pictures are numbered after the empty canvas, in the fixed order", () => {
  const prompt = boardPrompt({ portrait: true, pose: true, angle: true, costume: true }, { sheet: true });
  assert.match(prompt, /Person: the person of <image2>/);
  assert.match(prompt, /accessories of <image3>/);
  assert.match(prompt, /mannequin in <image4>/);
  assert.match(prompt, /<image5> is the depth map/);
  assert.match(prompt, /<image2>, shown on a character sheet/);
});

test("board prompt: a missing picture closes the numbers up", () => {
  const prompt = boardPrompt({ portrait: true, costume: true }, { light: "neon", background: "a beach" });
  assert.match(prompt, /accessories of <image3>/);
  assert.match(prompt, /Lighting: neon\.\n- Background: a beach\./);
  assert.doesNotMatch(prompt, /mannequin/);
});

test("board problems: axes differ, values and every other base are needed, at most 25 cells", () => {
  assert.equal(boardProblems({ x: "pose", y: "pose", values: {}, base: {} }).length, 1);
  const base = { portrait: {}, angle: "front", light: "none", background: "none" };
  assert.deepEqual(boardProblems({ x: "pose", y: "costume", values: { pose: [1], costume: [1, 2] }, base }), []);
  assert.match(boardProblems({ x: "pose", y: "costume", values: { pose: [1], costume: [1] }, base: { ...base, light: undefined } })[0], /조명/);
  assert.match(boardProblems({ x: "pose", y: "costume", values: { pose: [1, 2, 3, 4, 5, 6], costume: [1, 2, 3, 4, 5] }, base }).join(), /25장/);
  assert.match(boardProblems({ x: "angle", y: "costume", values: { angle: ["front"], costume: [1] }, base: { portrait: {}, pose: "none", light: "none", background: "none" } }).join(), /포즈를 골라야/);
});

test("board problems: a photo shoot pose is not combined with a school style sheet", () => {
  const base = { portrait: { key: "char_005", label: "교복풍 005" }, angle: "front", light: "none", background: "none" };
  const pick = (key) => boardProblems({ x: "pose", y: "costume", values: { pose: [{ key }], costume: [1] }, base }).join();
  assert.match(pick("glam_P001"), /교복풍/);
  assert.equal(pick("full_P001"), "");
});

test("board problems: adult-flagged upper and couple poses stay away from school style sheets and outfits", () => {
  const schoolSheet = { portrait: { key: "char_005", label: "교복풍 005" }, angle: "front", light: "none", background: "none", costume: { key: "S1", label: "plain" } };
  const schoolOutfit = { portrait: {}, angle: "front", light: "none", background: "none", costume: { key: "charadb-O001", label: "교복풍 세일러복" } };
  const check = (pose, base) => boardProblems({ x: "pose", y: "light", values: { pose: [pose], light: [1] }, base }).join();
  assert.match(check({ key: "upper_P051", adult: true }, schoolSheet), /교복풍 캐릭터 시트/);
  assert.match(check({ key: "upper_P026", adult: true }, schoolOutfit), /교복풍 의상/);
  assert.equal(check({ key: "upper_P051" }, schoolSheet), "");
  assert.equal(check({ key: "upper_P001" }, schoolSheet), "");
});

test("board prompt for Krea 2: the outfit goes in as words, with or without a pose", () => {
  assert.match(kreaBoardPrompt({ pose: true, outfit: "red coat", angle: "side" }), /mannequin in the first picture.*red coat.*in profile/);
  assert.match(kreaBoardPrompt({ pose: false }), /person in the first picture.*everyday clothes/);
});

test("board hash: the same choices give the same name", () => {
  assert.equal(hashOf({ a: 1 }), hashOf({ a: 1 }));
  assert.notEqual(hashOf({ a: 1 }), hashOf({ a: 2 }));
});

test("a couple pose: three pictures (two people and the pose), the outfits as words", () => {
  const prompt = boardPrompt({ portrait: true, portrait2: true, pose: true }, { outfit1: "a red coat" });
  assert.match(prompt, /Person 1: the person of <image2>/);
  assert.match(prompt, /Person 2: the person of <image3>/);
  assert.match(prompt, /Outfit of person 1: a red coat\./);
  assert.match(prompt, /Outfit of person 2: a plain white long-sleeved shirt/);
  assert.match(prompt, /two mannequins in <image4>/);
  const base = { portrait: {}, angle: "front", light: "none", background: "none" };
  const selection = { x: "pose", y: "light", values: { pose: [{ key: "duo_P054" }], light: [1] }, base };
  assert.match(boardProblems(selection).join(), /인물 2/);
  assert.deepEqual(boardProblems({ ...selection, base: { ...base, portrait2: {} } }), []);
});

test("a couple with one outfit picture: the same for both, or matched", () => {
  const given = { portrait: true, portrait2: true, costume: true, pose: true };
  assert.match(boardPrompt(given, { couple: "same" }), /both wear the outfit of <image4>/);
  assert.match(boardPrompt(given, { couple: "match" }), /matching men's version of the outfit of <image4>/);
});

test("board prompt: the descriptions of the chosen items go in", () => {
  const solo = boardPrompt({ portrait: true, pose: true }, { poseName: "Finger heart beside cheek", hair1: "short hair" });
  assert.match(solo, /Hair: short hair\./);
  assert.match(solo, /- Action: Finger heart beside cheek\./);
  assert.match(boardPrompt({ portrait: true }, { sheet: true, sheetOutfit1: "a cream knit" }), /character sheet \(a cream knit\)/);
  assert.match(kreaBoardPrompt({ pose: true, poseName: "Hand on ankle", hair: "long hair" }), /The pose: Hand on ankle\. Hair: long hair\./);
});

test("school style costumes stay away from photo shoot poses; a drawn outfit is read for its clothes only", () => {
  const base = { portrait: {}, angle: "front", light: "none", background: "none", costume: { key: "charadb-O001", label: "교복풍 네이비 세일러복" } };
  const selection = { x: "pose", y: "light", values: { pose: [{ key: "glam_P001" }], light: [1] }, base };
  assert.match(boardProblems(selection).join(), /교복풍 의상/);
  assert.deepEqual(boardProblems({ ...selection, values: { pose: [{ key: "full_P001" }], light: [1] } }), []);
  assert.match(boardPrompt({ portrait: true, costume: true }, { drawnOutfit: true }), /<image3> is a drawing: take only the clothes/);
  const kept = boardPrompt({ portrait: true, costume: true }, { drawnOutfit: true, drawnStyle: "keep" });
  assert.match(kept, /Draw the clothes exactly in its style/);
  assert.doesNotMatch(kept, /fabric detail/);
});
