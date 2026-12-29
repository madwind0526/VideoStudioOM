import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { catalog } from "../server/reference.mjs";

test("own pictures appear and vanish with their files; deleted listed pictures are left out", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "vsom-ref-"));
  const put = async (rel, text = "x") => {
    await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await fs.writeFile(path.join(root, rel), text);
  };
  await put("img/costume/A.webp");
  await put("catalog.json", JSON.stringify({ costume: [{ id: "A", name: "a", category: "봄", file: "img/costume/A.webp" }, { id: "B", name: "b", category: "봄", file: "img/costume/B.webp" }] }));
  assert.deepEqual((await catalog(root)).costume.map((item) => item.id), ["A"]);

  await put("my/costume/애니/교복 하늘.png");
  await put("my/costume/애니/교복 하늘.txt", "blue sailor collar");
  const [own] = (await catalog(root)).costume;
  assert.equal(own.name, "교복풍 교복 하늘");
  assert.equal(own.category, "내 자료 · 애니");
  assert.equal(own.keywords, "blue sailor collar");
  assert.equal(own.drawn, true);
  assert.match(own.id, /^my_/);

  await fs.rm(path.join(root, "my/costume/애니/교복 하늘.png"));
  assert.deepEqual((await catalog(root)).costume.map((item) => item.id), ["A"]);
  await fs.rm(root, { recursive: true, force: true });
});
