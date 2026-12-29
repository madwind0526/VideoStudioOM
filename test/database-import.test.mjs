import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { SOURCES } from "../server/database.mjs";
import { TOKEN_HEADER } from "../server/guard.mjs";
import { startServer } from "../server/index.mjs";

test("a picture of a shelf is copied into the library project; a path outside the shelf is refused", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "vsom-db-"));
  const before = SOURCES.ref.root;
  SOURCES.ref.root = path.join(dir, "shelf");
  await mkdir(path.join(dir, "shelf", "img"), { recursive: true });
  await writeFile(path.join(dir, "shelf", "img", "a.png"), "x");
  await writeFile(path.join(dir, "outside.png"), "x");
  const { port, token, stop } = await startServer({ port: 0, dataDir: path.join(dir, "data"), projectsRoot: path.join(dir, "projects"), appRoot: dir });
  const post = async (rel) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/database/ref/import?rel=${encodeURIComponent(rel)}`, { method: "POST", headers: { [TOKEN_HEADER]: token } });
    return { status: res.status, body: await res.json() };
  };
  try {
    const made = await post("img/a.png");
    assert.equal(made.status, 200, JSON.stringify(made.body));
    assert.match(made.body.path, /^assets\//);
    assert.equal((await post("../outside.png")).status, 400);
    assert.equal((await post(path.join(dir, "shelf", "img", "a.png"))).status, 400);
    assert.equal((await post("img/none.png")).status, 404);
  } finally {
    await stop();
    SOURCES.ref.root = before;
    await rm(dir, { recursive: true, force: true });
  }
});
