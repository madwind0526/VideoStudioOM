import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULTS } from "../shared/settings.mjs";
import { serviceSpecs } from "../server/engine/services.mjs";

test("one ComfyUI: the Rev0 server makes everything (pictures, clips, the RTX upscale)", () => {
  const specs = serviceSpecs(DEFAULTS.connections);
  assert.deepEqual(Object.keys(specs).sort(), ["comfy", "songyue"]);
  assert.equal(specs.comfy.url, "http://127.0.0.1:8188/system_stats");
  assert.equal(specs.comfy.cwd, DEFAULTS.connections.comfyDir);
  assert.ok(specs.comfy.args.includes("8188"));
});

test("the port of the ComfyUI address is the port it is started on", () => {
  const specs = serviceSpecs({ ...DEFAULTS.connections, comfyUrl: "http://127.0.0.1:8200" });
  assert.equal(specs.comfy.url, "http://127.0.0.1:8200/system_stats");
  assert.ok(specs.comfy.args.includes("8200"));
});

test("the default ComfyUI folder keeps its backslashes", () => {
  assert.equal(DEFAULTS.connections.comfyDir, "E:\\ComfyUI-Portable\\ComfyUI-Rev0");
});
