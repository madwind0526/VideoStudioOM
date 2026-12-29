import assert from "node:assert/strict";
import { test } from "node:test";

import { EMPTY_DESIGN, LAYOUTS, designProblem, designPrompt } from "../shared/characterSheet.mjs";

test("character design: a portrait, an adult age and some outfit are needed", () => {
  const has = { hasPortrait: true, hasCostume: true };
  assert.equal(designProblem(EMPTY_DESIGN, has), "");
  assert.match(designProblem(EMPTY_DESIGN, { ...has, hasPortrait: false }), /초상/);
  assert.match(designProblem({ ...EMPTY_DESIGN, age: 17 }, has), /20/);
  assert.match(designProblem(EMPTY_DESIGN, { ...has, hasCostume: false }), /의상/);
  assert.equal(designProblem({ ...EMPTY_DESIGN, outfit: "a red coat" }, { ...has, hasCostume: false }), "");
});

test("character design: every layout names the references it was given", () => {
  for (const layout of LAYOUTS) {
    const both = designPrompt({ ...EMPTY_DESIGN, layout: layout.id }, { portrait: "<image2>", costume: "<image3>" });
    assert.match(both, /<image2> is the character/);
    assert.match(both, /<image3> is the outfit/);
    assert.match(both, /Adult woman, 25 years old/);
    assert.doesNotMatch(designPrompt({ ...EMPTY_DESIGN, layout: layout.id }, { portrait: "<image2>" }), /<image3>/);
  }
});
