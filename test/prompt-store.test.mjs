import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { readFavorites, setFavorite } from "../server/prompt-favorites.mjs";
import { changeEntries, joinEntries, listEntries, splitEntries, storeOf } from "../server/prompt-store.mjs";

const setup = async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "vsom-store-"));
  const where = { promptsFile: path.join(dir, "prompts.txt"), wildcardsDir: path.join(dir, "wc"), backupDir: path.join(dir, "backups") };
  await writeFile(where.promptsFile, "first one\nsecond line\n\n-----\n\nsecond\n\n-----\n\nthird\n");
  return where;
};

test("blocks and lines split and join back unchanged", () => {
  const text = "a\nb\n\n-----\n\nc\n";
  assert.deepEqual(splitEntries(text, true), ["a\nb", "c"]);
  assert.equal(joinEntries(splitEntries(text, true), true), text);
  assert.deepEqual(splitEntries("x\r\ny\r\n", false), ["x", "y"]);
  assert.deepEqual(splitEntries("", true), []);
});

test("listing searches, pages and keeps the real position", async () => {
  const store = storeOf("all", "", await setup());
  const page = await listEntries(store, { q: "SECOND", limit: 1 });
  assert.equal(page.total, 3);
  assert.equal(page.matched, 2);
  assert.deepEqual(page.items.map((item) => item.index), [0]);
  assert.deepEqual((await listEntries(store, { q: "second", offset: 1 })).items.map((item) => item.index), [1]);
});

test("edit and remove need the old text; a stale list is refused; the file is backed up once", async () => {
  const where = await setup();
  const store = storeOf("all", "", where);
  await assert.rejects(changeEntries(store, { op: "edit", index: 1, from: "other", to: "x" }), /바뀌었습니다/);
  await changeEntries(store, { op: "edit", index: 1, from: "second", to: "changed" });
  await changeEntries(store, { op: "remove", index: 2, from: "third" });
  assert.equal(await readFile(where.promptsFile, "utf8"), "first one\nsecond line\n\n-----\n\nchanged\n");
  assert.match(await readFile(path.join(where.backupDir, "prompts.txt.bak-before-manage"), "utf8"), /third/);
  await assert.rejects(changeEntries(store, { op: "add", to: "changed" }), /이미 있는/);
  await assert.rejects(changeEntries(store, { op: "add", to: "a\n-----\nb" }), /-----/);
});

test("a wildcard file is created by the first add, one phrase per line, names are checked", async () => {
  const where = await setup();
  const store = storeOf("wildcard", "mood", where);
  assert.equal((await changeEntries(store, { op: "add", to: "calm\nquiet" })).total, 1);
  await changeEntries(store, { op: "add", to: "2::stormy" });
  assert.equal(await readFile(path.join(where.wildcardsDir, "mood.txt"), "utf8"), "calm quiet\n2::stormy\n");
  assert.throws(() => storeOf("wildcard", "../x", where), /이름/);
  assert.throws(() => storeOf("wildcard", "a/b/c", where), /이름/);
});

test("deleting a wildcard file moves it to _deleted, where it is no longer a wildcard", async () => {
  const { deleteStoreFile } = await import("../server/prompt-store.mjs");
  const { readWildcardFiles } = await import("../server/wildcards.mjs");
  const where = await setup();
  const store = storeOf("wildcard", "gone", where);
  await changeEntries(store, { op: "add", to: "one" });
  assert.ok((await readWildcardFiles(where.wildcardsDir)).has("gone"));
  const { moved } = await deleteStoreFile(store, where.wildcardsDir);
  assert.equal(await readFile(moved, "utf8"), "one\n");
  assert.equal((await readWildcardFiles(where.wildcardsDir)).has("gone"), false);
  await assert.rejects(deleteStoreFile(store, where.wildcardsDir), /없습니다/);
  await assert.rejects(deleteStoreFile(storeOf("all", "", where), where.wildcardsDir), /지울 수 없/);
});

test("older prompt files are gathered into the prompts folder once", async () => {
  const { migratePromptFolder, promptPaths } = await import("../server/prompt-paths.mjs");
  const { mkdir } = await import("node:fs/promises");
  const base = await mkdtemp(path.join(os.tmpdir(), "vsom-migrate-"));
  const data = path.join(base, "data");
  const shelf = path.join(base, "shelf");
  await mkdir(path.join(data, "wildcards"), { recursive: true });
  await mkdir(shelf, { recursive: true });
  await writeFile(path.join(data, "image-pools.json"), "{}");
  await writeFile(path.join(data, "image-pools.json.bak-before-x"), "old");
  await writeFile(path.join(data, "settings.json.bak"), "keep");
  await writeFile(path.join(data, "wildcards", "scene.txt"), "a\n");
  await writeFile(path.join(shelf, "prompts.txt"), "p");
  await writeFile(path.join(shelf, "prompts.txt.bak-before-y"), "b");
  await writeFile(path.join(shelf, "prompts-skipped-minor.txt"), "s");
  const to = promptPaths(data);
  assert.equal((await migratePromptFolder(data, shelf)).length, 6);
  assert.equal(await readFile(to.pool, "utf8"), "{}");
  assert.equal(await readFile(path.join(to.wildcards, "scene.txt"), "utf8"), "a\n");
  assert.equal(await readFile(to.promptsFile, "utf8"), "p");
  assert.equal(await readFile(path.join(to.backups, "prompts.txt.bak-before-y"), "utf8"), "b");
  assert.equal(await readFile(path.join(to.collected, "prompts-skipped-minor.txt"), "utf8"), "s");
  assert.equal(await readFile(path.join(data, "settings.json.bak"), "utf8"), "keep");
  assert.deepEqual(await migratePromptFolder(data, shelf), []);
});

test("listing can put the short entries first and keeps the file position of each", async () => {
  const store = storeOf("all", "", await setup());
  const page = await listEntries(store, { sort: "length" });
  assert.deepEqual(page.items.map((item) => item.text), ["third", "second", "first one\nsecond line"]);
  assert.deepEqual(page.items.map((item) => item.index), [2, 1, 0]);
});

test("alphabet, newest and favorite orders; favorites are kept by text", async () => {
  const where = await setup();
  const store = storeOf("all", "", where);
  const alpha = await listEntries(store, { sort: "alpha" });
  assert.deepEqual(alpha.items.map((item) => item.text), ["first one\nsecond line", "second", "third"]);
  const fresh = await listEntries(store, { sort: "new" });
  assert.deepEqual(fresh.items.map((item) => item.index), [2, 1, 0]);
  const favorite = await listEntries(store, { sort: "favorite", favorites: new Set(["third"]) });
  assert.equal(favorite.items[0].text, "third");
  assert.equal(favorite.items[0].fav, true);

  const file = path.join(path.dirname(where.promptsFile), "favorites.json");
  assert.equal((await readFavorites(file)).size, 0);
  await setFavorite(file, "  a   soft smile ", true);
  assert.deepEqual([...(await readFavorites(file))], ["a soft smile"]);
  await setFavorite(file, "a soft smile", false);
  assert.equal((await readFavorites(file)).size, 0);
});
