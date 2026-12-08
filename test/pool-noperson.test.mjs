import assert from "node:assert/strict";
import test from "node:test";

import { pickCombinations } from "../server/image-pool.mjs";
import { fitsGender, NO_PERSON } from "../shared/poolRules.mjs";

const pool = {
  categories: [
    { id: "gender", label: "성별", phrases: [{ text: "woman", weight: 1 }, { text: NO_PERSON, weight: 0 }] },
    { id: "hair", label: "머리", phrases: [{ text: "long hair", weight: 1 }] },
    { id: "lighting", label: "조명", phrases: [{ text: "soft light", weight: 1 }, { text: "product spot light", weight: 1, for: NO_PERSON }] },
  ],
};

test("a phrase for no person is never used with a person, and only such phrases with no person", () => {
  assert.equal(fitsGender({ text: "x", weight: 1, for: NO_PERSON }, "woman"), false);
  assert.equal(fitsGender({ text: "x", weight: 1 }, NO_PERSON), false);
  assert.equal(fitsGender({ text: "x", weight: 1, for: NO_PERSON }, NO_PERSON), true);
  assert.equal(fitsGender({ text: "x", weight: 1 }, "woman"), true);
});

test("random combinations never draw no person by chance (weight 0); locked, nothing made for people comes along", () => {
  for (const combination of pickCombinations(pool, { count: 12 })) {
    assert.equal(combination.gender, "woman");
    assert.equal(combination.lighting, "soft light");
  }
  const [locked] = pickCombinations(pool, { locked: { gender: NO_PERSON } });
  assert.deepEqual(locked, { gender: NO_PERSON, lighting: "product spot light" });
});
