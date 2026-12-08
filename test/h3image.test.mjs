import assert from "node:assert/strict";
import test from "node:test";

import { h3ImageGraph, h3SheetGraph } from "../server/engine/graphs.mjs";
import { h3SheetState, h3SheetStyle } from "../shared/h3Sheet.mjs";
import { IMAGE_MODELS, modelsFor } from "../shared/imageModels.mjs";

test("h3 sheet state: preset views and options go into the state_json, unknown ids are refused", () => {
  const state = JSON.parse(h3SheetState({ preset: "seven", clothing: "none", hand: "bare" }));
  assert.deepEqual(state.views, ["face_front", "face_left", "body_front", "body_left", "body_back", "hands", "feet"]);
  assert.equal(state.clothing_type, "none");
  assert.equal(state.hand_state, "bare");
  assert.equal(state.resolution_profile, "high");
  assert.throws(() => h3SheetState({ preset: "nope" }));
  assert.throws(() => h3SheetState({ hand: "claws" }));
  assert.throws(() => h3SheetState({ preset: "clothing", clothing: "none" }));
  assert.throws(() => h3SheetStyle("graffiti"));
});

test("h3 image graph: text to image has no pictures, an edit scales the first one and names the pictures", () => {
  const t2i = h3ImageGraph({ prompt: "a fox", width: 1000, height: 1500, seed: 1 });
  assert.equal(t2i[32].inputs.width, 992);
  assert.equal(t2i[32].inputs.height, 1504);
  assert.ok(!Object.keys(t2i[32].inputs).some((key) => key.startsWith("images.")));
  const edit = h3ImageGraph({ prompt: "<Picture 1> in red", images: ["a.png", "b.png"], seed: 1 });
  assert.deepEqual(edit[32].inputs["images.image_1"], ["48", 0]);
  assert.deepEqual(edit[32].inputs["images.image_2"], ["46", 0]);
  assert.deepEqual(edit[32].inputs.width, ["50", 0]);
  assert.equal(edit[56].inputs["resize_type.megapixels"], 4);
  assert.equal(edit[99].class_type, "PreviewImage");
});

test("h3 image graph: expand puts the caption writer in front of the conditioning", () => {
  const graph = h3ImageGraph({ prompt: "a fox", seed: 7, expand: true, systemPrompt: "S", taskPrompt: "T {input text}" });
  assert.deepEqual(graph[32].inputs.prompt, ["44", 0]);
  assert.equal(graph[43].inputs.value, "a fox");
  assert.equal(graph[34].inputs["sampling_mode.seed"], 7);
});

test("h3 sheet graph: the designer node feeds prompt, size and the character picture", () => {
  const graph = h3SheetGraph({ image: "c.png", state: h3SheetState({}), seed: 3 });
  assert.deepEqual(graph[32].inputs.prompt, ["115", 0]);
  assert.deepEqual(graph[32].inputs["images.image_0"], ["115", 4]);
  assert.ok(!("images.image_1" in graph[32].inputs));
  assert.equal(h3SheetGraph({ image: "c.png", state: "{}", useLayout: true, seed: 3 })[32].inputs["images.image_1"][1], 3);
});

test("image models: MiniMax H3 Image is offered for text to image and for edits", () => {
  assert.ok(modelsFor("t2i").some((model) => model.id === "minimax-h3-t2i"));
  assert.ok(modelsFor("i2i").some((model) => model.id === "minimax-h3-edit"));
  assert.ok(modelsFor("r2i").some((model) => model.id === "minimax-h3-edit"));
  assert.ok(IMAGE_MODELS.filter((model) => model.tool === "h3_image").every((model) => model.fields.includes("steps")));
});
