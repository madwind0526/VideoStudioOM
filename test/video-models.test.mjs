import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULTS, validateSettings } from "../shared/settings.mjs";
import { DEFAULT_VIDEO_MODEL, VIDEO_MODEL_IDS, videoModelOf, videoToolFor } from "../shared/videoModels.mjs";

test("video models: H3 makes every kind of clip, the candidate has no tools yet", () => {
  for (const kind of ["t2v", "i2v", "fl2v", "s2v"]) assert.equal(videoToolFor("minimax-h3-turbo", kind), "h3_local_video");
  assert.equal(videoToolFor("minimax-h3-turbo", "r2v"), "h3_reference_video");
  assert.equal(videoModelOf("ltx-2.5").ready, false);
  assert.equal(videoToolFor("ltx-2.5", "t2v"), null);
  assert.equal(videoModelOf("gone").id, DEFAULT_VIDEO_MODEL, "an unknown id falls back to the first model");
});

test("video.model is a setting: the default is H3, every listed model is accepted, others are refused", () => {
  assert.equal(DEFAULTS.video.model, "minimax-h3-turbo");
  for (const id of VIDEO_MODEL_IDS) assert.equal(validateSettings({ video: { model: id } }).ok, true, id);
  assert.equal(validateSettings({ video: { model: "nope" } }).ok, false);
});
