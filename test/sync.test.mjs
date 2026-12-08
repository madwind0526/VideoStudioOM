import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { runGallery } from "../server/sync.mjs";

const FILES = {
  a1: { date: "2026-10-01", name: "krea2_00001_.png", body: "AAAA" },
  a2: { date: "2026-10-01", name: "krea2_00002_.png", body: "BBBBBB" },
  b1: { date: "2026-10-02", name: "krea2_00003_.png", body: "CC" },
};

/** A small gallery server like the real one: /api/images lists the files, /image/<id> sends one. */
async function gallery() {
  const server = createServer((req, res) => {
    if (req.url === "/api/images") {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(Object.entries(FILES).map(([id, f]) => ({ id, date: f.date, name: f.name, size: f.body.length, created: "2026-10-01T10:00:00Z" }))));
      return;
    }
    const file = FILES[req.url.replace("/image/", "")];
    if (!file) return res.writeHead(404).end();
    res.end(file.body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((resolve) => server.close(resolve)) };
}

test("gallery sync: new files are downloaded into their day folder, known ones and trashed ones are not", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "vsom-sync-"));
  const root = path.join(dir, "shelf");
  const site = await gallery();
  try {
    // a1 is on the shelf already (same size); b1 was deleted into the trash
    await mkdir(path.join(root, "2026-10-01"), { recursive: true });
    await writeFile(path.join(root, "2026-10-01", FILES.a1.name), FILES.a1.body);
    await mkdir(path.join(root, "_deleted", "2026-10-02"), { recursive: true });
    await writeFile(path.join(root, "_deleted", "2026-10-02", FILES.b1.name), FILES.b1.body);

    const seen = new Set();
    const first = await runGallery({ url: site.url, root, seen });
    assert.deepEqual([first.checked, first.added, first.failed], [3, 1, 0]);
    assert.equal(await readFile(path.join(root, "2026-10-01", FILES.a2.name), "utf8"), "BBBBBB");
    assert.equal(await stat(path.join(root, "2026-10-02", FILES.b1.name)).then(() => true, () => false), false);
    assert.equal(seen.size, 3);

    // The next check finds nothing new, also after the new file is deleted again (it is remembered).
    await rm(path.join(root, "2026-10-01", FILES.a2.name));
    const second = await runGallery({ url: site.url, root, seen });
    assert.equal(second.added, 0);
  } finally {
    await site.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("gallery sync: a closed address is an error of the caller to report, not a crash of the module", async () => {
  await assert.rejects(runGallery({ url: "http://127.0.0.1:9/", root: os.tmpdir(), seen: new Set() }));
});

test("sync settings: every site has its address, interval and save folders; a browser site is collected by the collector", async () => {
  const { createSync, recordManualRun } = await import("../server/sync.mjs");
  const dir = await mkdtemp(path.join(os.tmpdir(), "vsom-syncset-"));
  const roots = { df: "X:/df", "rh-image": "X:/rhi", "rh-video": "X:/rhv", "hf-image": "X:/hf", "cv-image": "X:/cvi", "cv-video": "X:/cvv" };
  try {
    const calls = [];
    const sync = createSync({ dir, roots, collect: async (id, options) => { calls.push([id, options.adult, options.url]); return { checked: 5, added: 3, failed: 0, note: "stub" }; } });
    const first = await sync.status();
    assert.deepEqual(first.sources.map((source) => [source.id, source.mode]), [["gallery", "auto"], ["runninghub", "auto"], ["higgsfield", "browser"], ["civitai", "browser"]]);
    assert.deepEqual(first.sources.find((source) => source.id === "civitai").saves.map((save) => save.path), ["X:/cvi", "X:/cvv"]);

    await sync.configure({ sources: { gallery: { url: "https://example.trycloudflare.com", intervalHours: 3 }, civitai: { enabled: false } } });
    const next = (await sync.status()).sources;
    assert.equal(next.find((source) => source.id === "gallery").intervalHours, 3);
    assert.equal(next.find((source) => source.id === "civitai").enabled, false);
    await assert.rejects(sync.configure({ sources: { gallery: { intervalHours: 0 } } }), /1~720/);
    await assert.rejects(sync.configure({ sources: { gallery: { url: "ftp://x" } } }), /http/);
    await assert.rejects(sync.configure({ sources: { civitai: { url: "" } } }), /비울 수 없습니다/);
    await assert.rejects(sync.login("gallery"), /로그인이 필요한 사이트가 아닙니다/);

    // A site that needs the browser is collected by the collector (Chrome); the result shows in the status.
    await sync.configure({ browserAuto: true, sources: { civitai: { enabled: true, adult: true } } });
    await sync.run("civitai");
    assert.deepEqual(calls, [["civitai", true, "https://civitai.red/images"]]);
    const after = (await sync.status()).sources.find((source) => source.id === "civitai");
    assert.equal(after.state.added, 3);
    assert.ok(after.dueAt > Date.now());
    assert.equal((await sync.status()).config.browserAuto, true);

    // A collection made by another program (scripts/ingest-site.mjs) is read again from the file.
    await recordManualRun(dir, "higgsfield", { checked: 43, added: 40, failed: 0, note: "ok" });
    assert.equal((await sync.status()).sources.find((source) => source.id === "higgsfield").state.added, 40);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
