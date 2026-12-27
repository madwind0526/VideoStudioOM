import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { TOKEN_HEADER } from "../server/guard.mjs";
import { startServer } from "../server/index.mjs";

async function withServer(run) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "vsom-api-"));
  const { port, token, stop } = await startServer({ port: 0, dataDir: path.join(dir, "data"), projectsRoot: path.join(dir, "projects"), appRoot: dir });
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, url, body, { auth = true } = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { "content-type": "application/json", ...(auth ? { [TOKEN_HEADER]: token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  try {
    await run(call, { root: path.join(dir, "projects") });
  } finally {
    await stop();
    await rm(dir, { recursive: true, force: true });
  }
}

test("global settings: defaults, partial update, validation errors leave the file alone", () =>
  withServer(async (call) => {
    const initial = await call("GET", "/api/settings");
    assert.equal(initial.status, 200);
    assert.equal(initial.body.settings.defaults.aspect, "16x9");

    const updated = await call("PUT", "/api/settings", { video: { finalFps: 30 } });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.settings.video.finalFps, 30);
    assert.equal(updated.body.settings.video.upscale, "rtx-2pass");

    const bad = await call("PUT", "/api/settings", { defaults: { customSize: { generate: [740, 416] } } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.errors[0].path, "defaults.customSize.generate");
    assert.equal((await call("GET", "/api/settings")).body.settings.video.finalFps, 30);

    assert.equal((await call("PUT", "/api/settings", [1])).status, 400);
    assert.equal((await call("PUT", "/api/settings", undefined)).status, 400);
  }));

test("writes need the token, reads do not", () =>
  withServer(async (call) => {
    assert.equal((await call("PUT", "/api/settings", { video: { finalFps: 30 } }, { auth: false })).status, 403);
    assert.equal((await call("POST", "/api/projects", { title: "x" }, { auth: false })).status, 403);
    assert.equal((await call("GET", "/api/projects", undefined, { auth: false })).status, 200);
  }));

test("project flow: create, save with conflict check, settings overrides", () =>
  withServer(async (call) => {
    const created = await call("POST", "/api/projects", { title: "벌 이야기" });
    assert.equal(created.status, 201);
    const id = encodeURIComponent(created.body.project.id);

    const saved = await call("PUT", `/api/projects/${id}/file`, { path: "studio/synopsis.md", content: "v1" });
    assert.equal(saved.status, 200);
    const read = await call("GET", `/api/projects/${id}/file?path=${encodeURIComponent("studio/synopsis.md")}`);
    assert.equal(read.body.content, "v1");

    const stale = await call("PUT", `/api/projects/${id}/file`, { path: "studio/synopsis.md", content: "x", expectedMtimeMs: 1 });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.mtimeMs, read.body.mtimeMs);

    const escape = await call("PUT", `/api/projects/${id}/file`, { path: "../other/x.md", content: "x" });
    assert.equal(escape.status, 400);
    assert.equal((await call("GET", `/api/projects/${id}/file?path=${encodeURIComponent("C:\\Windows\\win.ini")}`)).status, 400);
    assert.equal((await call("GET", "/api/projects/..%2Fsecret")).status, 400);
    assert.equal((await call("GET", "/api/projects/%E0%A4%A")).status, 400);

    await call("PUT", "/api/settings", { video: { finalFps: 30 } });
    const view = await call("PUT", `/api/projects/${id}/settings`, { set: { defaults: { aspect: "21x9" } } });
    assert.equal(view.status, 200);
    assert.equal(view.body.effective.defaults.aspect, "21x9");
    assert.equal(view.body.effective.video.finalFps, 30);
    assert.deepEqual(view.body.overridden, ["defaults.aspect"]);

    const reset = await call("PUT", `/api/projects/${id}/settings`, { unset: ["defaults.aspect"] });
    assert.equal(reset.body.effective.defaults.aspect, "16x9");
    assert.deepEqual(reset.body.overridden, []);

    const list = await call("GET", "/api/projects");
    assert.equal(list.body.projects.length, 1);
    assert.equal((await call("GET", "/api/projects/no-such-project")).status, 404);
  }));

test("the image library is a hidden project: made on first use, never listed, its settings and detail are readable", () =>
  withServer(async (call) => {
    assert.equal((await call("POST", "/api/images/ensure", {}, { auth: false })).status, 403);
    const made = await call("POST", "/api/images/ensure", {});
    assert.equal(made.status, 200);
    assert.equal(made.body.project.id, "_images");
    assert.equal((await call("POST", "/api/images/ensure", {})).status, 200);
    assert.deepEqual((await call("GET", "/api/projects")).body.projects, []);
    assert.equal((await call("GET", "/api/projects/_images")).body.project.media.images.length, 0);
    assert.equal((await call("GET", "/api/projects/_images/settings")).status, 200);
  }));

test("the file browser lists a folder and adds the open project as a shortcut", () =>
  withServer(async (call) => {
    const { body } = await call("POST", "/api/projects", { title: "browse" });
    const listed = await call("GET", `/api/fs?dir=${encodeURIComponent(os.tmpdir())}&project=${encodeURIComponent(body.project.id)}`);
    assert.equal(listed.status, 200);
    assert.equal(listed.body.path, path.resolve(os.tmpdir()));
    const labels = listed.body.shortcuts.map((item) => item.label);
    assert.ok(labels.includes("현재 프로젝트"));
    assert.ok(listed.body.shortcuts.find((item) => item.label === "현재 프로젝트").path.endsWith(body.project.id));
    assert.equal((await call("GET", "/api/fs")).status, 200);
    assert.equal((await call("GET", "/api/fs?dir=relative")).status, 400);
  }));

test("a picture is put at a fixed name, cut to the size without stretching, and a second one becomes the chosen next version", () =>
  withServer(async (call, { root }) => {
    const { body } = await call("POST", "/api/projects", { title: "pics" });
    const id = encodeURIComponent(body.project.id);
    const dir = await mkdtemp(path.join(os.tmpdir(), "vsom-pics-"));
    try {
      const wide = path.join(dir, "wide.png");
      const red = path.join(dir, "red.png");
      execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=green:s=200x100", "-frames:v", "1", wide]);
      execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=100x200", "-frames:v", "1", red]);
      const first = await call("POST", `/api/projects/${id}/import`, { from: wide, as: "assets/images/1-1.png", fit: [96, 128] });
      assert.equal(first.status, 200);
      const size = (file) => execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]).toString().trim();
      const detail = async () => (await call("GET", `/api/projects/${id}`)).body.project;
      let image = (await detail()).media.images.find((item) => item.path === "assets/images/1-1.png");
      assert.equal(image.versions, 0);
      // 200x100 cut to 96x128 keeps the middle: the picture is the asked size
      assert.equal(size(path.join(root, body.project.id, "assets", "images", "1-1.png")), "96,128");
      // a second picture replaces it: the old one stays as version 1, the new one is chosen
      await call("POST", `/api/projects/${id}/import`, { from: red, as: "assets/images/1-1.png", fit: [96, 128] });
      image = (await detail()).media.images.find((item) => item.path === "assets/images/1-1.png");
      assert.equal(image.versions, 2);
      const versions = (await call("GET", `/api/projects/${id}/versions?path=${encodeURIComponent("assets/images/1-1.png")}`)).body.entry;
      assert.equal(versions.selected, "v2");
      // refused: a name outside assets/images, a size outside the limits
      assert.equal((await call("POST", `/api/projects/${id}/import`, { from: red, as: "assets/images/../x.png", fit: [96, 128] })).status, 400);
      assert.equal((await call("POST", `/api/projects/${id}/import`, { from: red, as: "assets/images/2-1.png", fit: [8, 8] })).status, 400);
      // without a size (a character sheet made elsewhere) the whole picture is kept as it is; a side over 2048 is made smaller
      const sheet = path.join(dir, "sheet.png");
      const huge = path.join(dir, "huge.png");
      execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:s=300x150", "-frames:v", "1", sheet]);
      execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:s=4096x1024", "-frames:v", "1", huge]);
      assert.equal((await call("POST", `/api/projects/${id}/import`, { from: sheet, as: "assets/images/sheet-c1.png" })).status, 200);
      assert.equal(size(path.join(root, body.project.id, "assets", "images", "sheet-c1.png")), "300,150");
      assert.equal((await call("POST", `/api/projects/${id}/import`, { from: huge, as: "assets/images/sheet-c2.png" })).status, 200);
      assert.equal(size(path.join(root, body.project.id, "assets", "images", "sheet-c2.png")), "2048,512");
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }));

test("a finished video (renders/<name>.mp4) can be sent to the trash; other files outside assets/ cannot", () =>
  withServer(async (call, { root }) => {
    const { body } = await call("POST", "/api/projects", { title: "finals" });
    const id = encodeURIComponent(body.project.id);
    const dir = path.join(root, body.project.id, "renders");
    await mkdir(dir, { recursive: true });
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=64x64:d=1", "-pix_fmt", "yuv420p", path.join(dir, "export-up-x.mp4")]);
    assert.equal((await call("DELETE", `/api/projects/${id}/media?path=${encodeURIComponent("renders/../project.json")}`)).status, 400);
    assert.equal((await call("DELETE", `/api/projects/${id}/media?path=${encodeURIComponent("renders/subtitles.srt")}`)).status, 400);
    assert.equal((await call("DELETE", `/api/projects/${id}/media?path=${encodeURIComponent("renders/export-up-x.mp4")}`)).status, 200);
    await assert.rejects(readFile(path.join(dir, "export-up-x.mp4")));
  }));

test("arranging pictures: a picture follows its scene, the one that stood there is put aside, a name outside assets/images is refused", () =>
  withServer(async (call, { root }) => {
    const { body } = await call("POST", "/api/projects", { title: "arrange" });
    const id = encodeURIComponent(body.project.id);
    const dir = await mkdtemp(path.join(os.tmpdir(), "vsom-arrange-"));
    try {
      const picture = (name, color) => {
        const file = path.join(dir, name);
        execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=${color}:s=64x64`, "-frames:v", "1", file]);
        return file;
      };
      for (const [name, color] of [["1-1", "red"], ["2-1", "green"]]) {
        await call("POST", `/api/projects/${id}/import`, { from: picture(`${name}.png`, color), as: `assets/images/${name}.png`, fit: [64, 64] });
      }
      const at = (name) => path.join(root, body.project.id, "assets", "images", name);
      const before = (await readFile(at("2-1.png"))).length;
      const moved = await call("POST", `/api/projects/${id}/arrange`, { moves: [{ from: "assets/images/2-1.png", to: "assets/images/3-1.png" }, { from: "assets/images/2-1.png", to: "assets/images/2-2.png" }, { from: "assets/images/1-1.png", to: "assets/images/1-1.png" }, { from: null, to: "assets/images/2-1.png" }] });
      assert.equal(moved.status, 200);
      assert.equal(moved.body.copied, 2);
      assert.equal((await readFile(at("3-1.png"))).length, before);
      assert.equal((await readFile(at("2-2.png"))).length, before);
      const names = (await call("GET", `/api/projects/${id}`)).body.project.media.images.map((item) => item.path);
      // 2-1 was emptied (its picture stands at 3-1 and 2-2), 1-1 stayed where it was
      assert.deepEqual(names.filter((name) => !name.includes("versions")).sort(), ["assets/images/1-1.png", "assets/images/2-2.png", "assets/images/3-1.png"]);
      assert.equal((await call("POST", `/api/projects/${id}/arrange`, { moves: [{ from: "assets/images/../x.png", to: "assets/images/1-1.png" }] })).status, 400);
      // a copy leaves its source in place (a reference picture put on a slot stays a reference picture)
      const copied = await call("POST", `/api/projects/${id}/arrange`, { moves: [{ from: "assets/images/1-1.png", to: "assets/images/4-1.png", copy: true }], clips: [] });
      assert.equal(copied.body.copied, 1);
      assert.ok((await readFile(at("1-1.png"))).length > 0 && (await readFile(at("4-1.png"))).length === (await readFile(at("1-1.png"))).length);
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }));
