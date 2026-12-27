import assert from "node:assert/strict";
import test from "node:test";

import { checkStyles, readStyles, writeStyles } from "../server/image-styles.mjs";
import { checkPool } from "../server/image-pool.mjs";
import { buildSources, expandMany, expandTemplate, parseLines, readWildcardFiles, seededRandom } from "../server/wildcards.mjs";

const pool = checkPool({
  categories: [
    { id: "gender", label: "성별", phrases: [{ text: "woman", weight: 1 }] },
    { id: "outfit", label: "의상", phrases: [{ text: "a dress", weight: 1, for: "woman" }, { text: "a tuxedo", weight: 1, for: "man" }, { text: "a coat", weight: 1 }] },
    { id: "place", label: "배경", phrases: ["a beach", "a forest"] },
  ],
});

test("wildcard files: lines, weights, comments", () => {
  assert.deepEqual(parseLines("# note\n\nplain\n3::heavy\n 2.5::half \n"), [{ text: "plain", weight: 1 }, { text: "heavy", weight: 3 }, { text: "half", weight: 2.5 }]);
});

test("template: pool categories and files are wildcards; a wildcard may use another one", () => {
  const files = new Map([["scene", parseLines("walks in __place__")], ["tone/warm", parseLines("warm light")]]);
  const sources = buildSources(pool, files);
  const { text, missing } = expandTemplate("__gender__, __scene__, __tone/warm__, __Place__", sources, { random: seededRandom(1) });
  assert.match(text, /^woman, walks in a (beach|forest), warm light, a (beach|forest)$/);
  assert.deepEqual(missing, []);
});

test("template: unknown wildcards stay and are reported; braces choose one option, weights work", () => {
  const sources = buildSources(pool, new Map());
  const result = expandTemplate("__nothing__ {a|b} {0::x|1::y} {not a choice}", sources, { random: seededRandom(3) });
  assert.deepEqual(result.missing, ["nothing"]);
  assert.match(result.text, /^__nothing__ [ab] y \{not a choice\}$/);
});

test("template: the gender drawn first keeps phrases of the other gender out", () => {
  const sources = buildSources(pool, new Map());
  for (let seed = 1; seed <= 40; seed += 1) {
    const { text } = expandTemplate("__outfit__ / __gender__", sources, { random: seededRandom(seed) });
    assert.doesNotMatch(text, /tuxedo/);
  }
});

test("template: the same seed gives the same prompts, other seeds differ, count is limited to 24", () => {
  const sources = buildSources(pool, new Map([["scene", parseLines(Array.from({ length: 50 }, (_, index) => `line ${index}`).join("\n"))]]));
  const first = expandMany("__scene__", sources, { count: 5, seed: 100 });
  assert.deepEqual(first, expandMany("__scene__", sources, { count: 5, seed: 100 }));
  assert.notDeepEqual(first.prompts, expandMany("__scene__", sources, { count: 5, seed: 200 }).prompts);
  assert.equal(expandMany("__scene__", sources, { count: 99 }).prompts.length, 24);
  assert.throws(() => expandMany("  ", sources, {}), /템플릿/);
});

test("template: a wildcard that calls itself stops", () => {
  const sources = buildSources(pool, new Map([["loop", parseLines("again __loop__")]]));
  const { text } = expandTemplate("__loop__", sources, { random: seededRandom(1) });
  assert.ok(text.split("again").length <= 8);
});

test("wildcard files are read from a folder; a missing folder gives nothing", async () => {
  const { mkdtemp, mkdir, rm, writeFile } = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = await mkdtemp(path.join(os.tmpdir(), "vsom-wild-"));
  try {
    await mkdir(path.join(dir, "tone"));
    await writeFile(path.join(dir, "scene.txt"), "a\nb\n");
    await writeFile(path.join(dir, "tone", "warm.txt"), "w\n");
    await writeFile(path.join(dir, "notes.md"), "x");
    const files = await readWildcardFiles(dir);
    assert.deepEqual([...files.keys()].sort(), ["scene", "tone/warm"]);
    assert.equal((await readWildcardFiles(path.join(dir, "nope"))).size, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("styles: only known settings are kept, names must be unique, saved whole", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = await mkdtemp(path.join(os.tmpdir(), "vsom-style-"));
  try {
    const file = path.join(dir, "image-styles.json");
    assert.deepEqual(await readStyles(file), []);
    const saved = await writeStyles(file, [
      { name: " 필름 ", settings: { model: "krea2-turbo", values: { seed: 42, steps: 4, "bad key!": 1 }, size: { megapixels: 2, aspect: "3:4", orientation: "portrait" }, loras: [{ name: "a.safetensors", strength: 0.8 }, { name: " " }], upscale: { scale: 2, workflow: "rtx" }, count: 6, template: "__scene__", evil: "dropped" } },
    ]);
    assert.equal(saved[0].name, "필름");
    assert.deepEqual(saved[0].settings.values, { seed: 42, steps: 4 });
    assert.deepEqual(saved[0].settings.loras, [{ name: "a.safetensors", strength: 0.8 }]);
    assert.equal(saved[0].settings.size.orientation, "portrait");
    assert.equal(saved[0].settings.count, "6");
    assert.ok(!("evil" in saved[0].settings));
    assert.deepEqual(await readStyles(file), saved);
    assert.throws(() => checkStyles([{ name: "a", settings: {} }, { name: "a", settings: {} }]), /겹칩니다/);
    assert.throws(() => checkStyles([{ name: "", settings: {} }]), /이름/);
    assert.throws(() => checkStyles({}), /목록/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("pool copies for ComfyUI: gendered categories split by gender, tone joins palette and mood, copies never replace a category", async () => {
  const { poolFiles, syncPoolWildcards, AUTO_MARK } = await import("../server/pool-wildcards.mjs");
  const { mkdtemp, readFile, writeFile, readdir } = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const mixed = checkPool({
    categories: [
      { id: "gender", label: "성별", phrases: [{ text: "woman", weight: 1 }, { text: "man", weight: 1 }] },
      { id: "outfit", label: "의상", phrases: [{ text: "a dress", weight: 2, for: "woman" }, { text: "a tuxedo", weight: 1, for: "man" }, { text: "a coat", weight: 1 }, { text: "never", weight: 0 }] },
      { id: "place", label: "배경", phrases: ["a beach"] },
      { id: "palette", label: "색감", phrases: ["teal and orange"] },
      { id: "mood", label: "분위기", phrases: ["calm"] },
    ],
  });
  const files = poolFiles(mixed);
  assert.deepEqual([...files.keys()].sort(), ["gender", "mood", "outfit_man", "outfit_woman", "palette", "place", "tone"]);
  assert.deepEqual(files.get("outfit_woman").lines, ["a dress", "a dress", "a coat"]);
  assert.deepEqual(files.get("outfit_man").lines, ["a tuxedo", "a coat"]);
  assert.deepEqual(files.get("tone").lines, ["teal and orange", "calm"]);

  const dir = await mkdtemp(path.join(os.tmpdir(), "vsom-pw-"));
  await writeFile(path.join(dir, "place.txt"), "mine\n");
  assert.deepEqual((await syncPoolWildcards(mixed, dir)).sort(), ["gender", "mood", "outfit_man", "outfit_woman", "palette", "tone"]);
  assert.equal(await readFile(path.join(dir, "place.txt"), "utf8"), "mine\n");
  assert.deepEqual(await syncPoolWildcards(mixed, dir), []);
  assert.ok((await readFile(path.join(dir, "outfit_man.txt"), "utf8")).startsWith(AUTO_MARK));
  // The copy of the gender category does not replace the category (its gender rules stay); the gendered ones are plain files.
  const read = await readWildcardFiles(dir);
  assert.ok(read.auto.has("gender") && read.auto.has("outfit_man"));
  const sources = buildSources(mixed, read);
  assert.equal(sources.get("gender").kind, "pool");
  assert.equal(sources.get("outfit_man").kind, "file");
  assert.equal(sources.get("outfit_man").auto, true);
  // A category that is gone takes its copy with it.
  await syncPoolWildcards(checkPool({ categories: [{ id: "place", label: "배경", phrases: ["a beach"] }] }), dir);
  assert.deepEqual((await readdir(dir)).sort(), ["place.txt"]);
});
