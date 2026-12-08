import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { collectorSource } from "../server/browser-collect.mjs";

test("collector source: the constants of the collector are set, a missing one is an error", async () => {
  const text = await readFile(new URL("../scripts/browser-collectors/civitai.js", import.meta.url), "utf8");
  const source = collectorSource(text, { TYPE: "video", LEVEL: 31 });
  assert.match(source, /const TYPE = "video";/);
  assert.match(source, /const LEVEL = 31;/);
  assert.doesNotMatch(source, /;\s*$/, "the trailing semicolon is removed so it can be called as an expression");
  assert.throws(() => collectorSource("async () => 1", { TYPE: "image" }), /TYPE/);
});

test("collector source: the collectors are function expressions that can be parsed", async () => {
  for (const name of ["civitai.js", "higgsfield.js"]) {
    const text = await readFile(new URL(`../scripts/browser-collectors/${name}`, import.meta.url), "utf8");
    const source = collectorSource(text, name === "civitai.js" ? { TYPE: "image", LEVEL: 1 } : {});
    assert.equal(typeof new Function(`return (${source})`)(), "function", name);
  }
});
