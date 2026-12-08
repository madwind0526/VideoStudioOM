import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createTrash } from "../server/trash.mjs";

const exists = (file) => stat(file).then(() => true, () => false);

async function setup() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "vsom-trash-"));
  const projects = path.join(dir, "projects");
  const shelf = path.join(dir, "shelf");
  await mkdir(path.join(projects, "demo", "assets", "images"), { recursive: true });
  await mkdir(path.join(shelf, "2026-01-01"), { recursive: true });
  const trash = createTrash({ file: path.join(dir, "data", "trash.json"), getProjectsRoot: async () => projects, shelfRoots: () => [shelf] });
  return { dir, projects, shelf, trash, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test("a project file goes to the trash, is listed, and comes back to its own place", async () => {
  const { projects, trash, cleanup } = await setup();
  try {
    const file = path.join(projects, "demo", "assets", "images", "a.png");
    await writeFile(file, "picture");
    await trash.moveIn({ originalPath: file, trashDir: path.join(projects, ".trash", "_media"), label: "demo · a.png", restore: { type: "project-media", project: "demo", rel: "assets/images/a.png", record: { prompt: "x" } } });
    assert.equal(await exists(file), false);
    const items = await trash.list();
    assert.deepEqual(items.map((item) => [item.kind, item.name]), [["image", "a.png"]]);

    const seen = [];
    const result = await trash.restore([items[0].id], { afterRestore: async (entry, target) => seen.push([entry.restore.record, target]), projectExists: async () => true });
    assert.equal(result.restored.length, 1);
    assert.equal(await readFile(file, "utf8"), "picture");
    assert.deepEqual(seen, [[{ prompt: "x" }, file]]);
    assert.equal((await trash.list()).length, 0);
  } finally {
    await cleanup();
  }
});

test("a taken place gives a new name; a project file waits for its project", async () => {
  const { projects, trash, cleanup } = await setup();
  try {
    const file = path.join(projects, "demo", "assets", "images", "a.png");
    await writeFile(file, "old");
    const entry = await trash.moveIn({ originalPath: file, trashDir: path.join(projects, ".trash", "_media"), label: "x", restore: { type: "project-media", project: "demo", rel: "assets/images/a.png", record: null } });
    await writeFile(file, "new");
    const result = await trash.restore([entry.id], { projectExists: async () => true });
    assert.equal(result.restored.length, 1);
    assert.equal(await readFile(file, "utf8"), "new");
    assert.equal(await readFile(path.join(path.dirname(file), "a (복원).png"), "utf8"), "old");

    const other = path.join(projects, "demo", "assets", "images", "b.png");
    await writeFile(other, "b");
    const second = await trash.moveIn({ originalPath: other, trashDir: path.join(projects, ".trash", "_media"), label: "x", restore: { type: "project-media", project: "demo", rel: "assets/images/b.png", record: null } });
    const blocked = await trash.restore([second.id], { projectExists: async () => false });
    assert.equal(blocked.failed.length, 1);
    assert.match(blocked.failed[0].error, /프로젝트/);
    assert.equal((await trash.list()).length, 1);
  } finally {
    await cleanup();
  }
});

test("emptying the trash erases the files for good", async () => {
  const { projects, trash, cleanup } = await setup();
  try {
    const file = path.join(projects, "demo", "assets", "images", "a.png");
    await writeFile(file, "picture");
    const entry = await trash.moveIn({ originalPath: file, trashDir: path.join(projects, ".trash", "_media"), label: "x", restore: { type: "project-media", project: "demo", rel: "assets/images/a.png", record: null } });
    const stored = (await trash.fileOf(entry.id)).target;
    assert.equal(await exists(stored), true);
    assert.deepEqual(await trash.purge("all"), { purged: 1 });
    assert.equal(await exists(stored), false);
    assert.equal(await exists(path.dirname(stored)), false);
    assert.equal((await trash.list()).length, 0);
  } finally {
    await cleanup();
  }
});

test("what older versions set aside (deleted projects, shelf files) is listed and can be restored", async () => {
  const { projects, shelf, trash, cleanup } = await setup();
  try {
    await mkdir(path.join(projects, ".trash", "old-song-mvqshchz"), { recursive: true });
    await writeFile(path.join(projects, ".trash", "old-song-mvqshchz", "project.json"), "{}");
    await mkdir(path.join(shelf, "_deleted", "2026-01-01"), { recursive: true });
    await writeFile(path.join(shelf, "_deleted", "2026-01-01", "p.png"), "p");
    const items = await trash.list();
    assert.deepEqual(items.map((item) => item.kind).sort(), ["image", "project"]);
    const result = await trash.restore("all");
    assert.equal(result.failed.length, 0);
    assert.equal(await exists(path.join(projects, "old-song", "project.json")), true);
    assert.equal(await readFile(path.join(shelf, "2026-01-01", "p.png"), "utf8"), "p");
    assert.equal((await trash.list()).length, 0);
  } finally {
    await cleanup();
  }
});
