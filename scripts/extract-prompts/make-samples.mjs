// Makes a small sample of the prompt data that can be committed (data/ is not): a few phrases of every random category and a few
// wildcard lines, spread over short and long ones. Phrases about nudity or underwear are left out.
//
//   node scripts/extract-prompts/make-samples.mjs <data/prompts folder> <output folder> [per category, default 20]
import fs from "node:fs";
import path from "node:path";

import { hasMinor } from "./classify.mjs";

const [dir, out, countArg] = process.argv.slice(2);
if (!dir || !out) {
  console.error("usage: node scripts/extract-prompts/make-samples.mjs <data/prompts folder> <output folder> [per category]");
  process.exit(1);
}
const count = Number(countArg) || 20;
const AVOID = /\b(nude|naked|nsfw|topless|lingerie|underwear|panties|bra|cleavage|breasts?|erotic|sexual|sensual|seductive|thong|bikini|boy|girl|kid|child)\b/i;
const ok = (text) => !AVOID.test(text) && !hasMinor(text);

/** `n` items spread evenly over the list sorted by length, so short and long ones both show. */
function spread(items, n, textOf) {
  const sorted = items.filter((item) => ok(textOf(item))).sort((a, b) => textOf(a).length - textOf(b).length);
  if (sorted.length <= n) return sorted;
  return Array.from({ length: n }, (_, at) => sorted[Math.floor((at * sorted.length) / n)]);
}

fs.mkdirSync(path.join(out, "wildcards"), { recursive: true });
const pool = JSON.parse(fs.readFileSync(path.join(dir, "image-pools.json"), "utf8"));
const sample = {
  categories: pool.categories.map((category) => ({
    id: category.id,
    label: category.label,
    phrases: spread(category.phrases, count, (phrase) => phrase.text).map((phrase) => ({ ...phrase, weight: 1 })),
  })),
};
fs.writeFileSync(path.join(out, "image-pools.sample.json"), JSON.stringify(sample, null, 2));

// The scene wildcard: whole paragraphs, one per line.
const scene = fs.readFileSync(path.join(dir, "wildcards", "scene.txt"), "utf8").split(/\r?\n/).filter((line) => line.trim().length >= 200 && !line.startsWith("#"));
fs.writeFileSync(path.join(out, "wildcards", "scene.sample.txt"), `${spread(scene, 10, (line) => line).join("\n")}\n`);
console.log(sample.categories.map((item) => `${item.id}:${item.phrases.length}`).join(" "));
