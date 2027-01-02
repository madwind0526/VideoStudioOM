import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { catalog } from "../server/reference.mjs";
import { boardProblems, isDuo } from "../shared/board.mjs";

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

test("own pose pictures of one name are one pose with its angles and depth maps, filed under two folder levels", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "vsom-ref-"));
  const dir = path.join(root, "my/pose/wavespeed/selfie");
  await fs.mkdir(dir, { recursive: true });
  for (const name of ["wave_front.png", "wave_34.png", "wave_side.png", "wave_front_depth.png", "sit.png"]) await fs.writeFile(path.join(dir, name), "x");
  const poses = (await catalog(root)).pose;
  assert.deepEqual(poses.map((item) => item.name).sort(), ["sit", "wave"]);
  const wave = poses.find((item) => item.name === "wave");
  assert.equal(wave.category, "내 자료 · wavespeed · selfie");
  assert.deepEqual(Object.keys(wave.angles).sort(), ["diag", "front", "side"]);
  assert.match(wave.angles.front.depth, /wave_front_depth\.png$/);
  await fs.rm(root, { recursive: true, force: true });
});

test("line drawings, back views and the adult and two-person folders of own pictures", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "vsom-ref-"));
  const put = async (rel) => {
    await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await fs.writeFile(path.join(root, rel), "x");
  };
  for (const name of ["hug_front.webp", "hug_front_line.webp", "hug_front_depth.webp"]) await put(`my/pose/w/couple/성인/${name}`);
  for (const name of ["coat.webp", "coat_back.webp", "only_back.webp"]) await put(`my/costume/w/봄/${name}`);
  const { pose, costume } = await catalog(root);
  assert.equal(pose.length, 1);
  assert.equal(pose[0].adult, true);
  assert.equal(isDuo(pose[0]), true);
  assert.equal(pose[0].category, "내 자료 · w · couple");
  assert.match(pose[0].angles.front.line, /hug_front_line\.webp$/);
  assert.match(pose[0].angles.front.file, /hug_front\.webp$/);
  assert.deepEqual(costume.map((item) => item.name).sort(), ["coat", "only_back"]);
  await fs.rm(root, { recursive: true, force: true });
});

test("an adult costume is refused with a school style character sheet", () => {
  const base = { portrait: { key: "c", label: "교복풍 001" }, costume: { key: "x", label: "란제리", adult: true } };
  const problems = boardProblems({ x: "light", y: "background", values: { light: [1], background: [1] }, base });
  assert.ok(problems.some((text) => text.startsWith("성인 의상")));
});
