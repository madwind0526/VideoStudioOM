// Repairs phrases of the pool that were cut off in the middle of a word (place, expression, outfit, action, mood, lighting).
// Weights and gender marks are kept; phrases that are equal after the repair are merged (the larger weight stays).
//
//   node scripts/extract-prompts/fix-cut.mjs <prompts.txt> <pool json> [--write]
import fs from "node:fs";

import { keyOf, tidyCut } from "./classify.mjs";

const [promptsFile, poolFile, ...flags] = process.argv.slice(2);
if (!promptsFile || !poolFile) {
  console.error("usage: node scripts/extract-prompts/fix-cut.mjs <prompts.txt> <pool json> [--write]");
  process.exit(1);
}
const write = flags.includes("--write");
const IDS = ["place", "expression", "outfit", "action", "mood", "lighting"];

const vocab = new Map();
for (const word of fs.readFileSync(promptsFile, "utf8").toLowerCase().match(/[a-z]+(?:-[a-z]+)*/g) ?? []) vocab.set(word, (vocab.get(word) ?? 0) + 1);

const pool = JSON.parse(fs.readFileSync(poolFile, "utf8"));
for (const category of pool.categories.filter((item) => IDS.includes(item.id))) {
  const merged = new Map();
  let changed = 0;
  let dropped = 0;
  const samples = [];
  for (const phrase of category.phrases) {
    const text = tidyCut(phrase.text, vocab);
    if (!text) { dropped += 1; continue; }
    if (text !== phrase.text) { changed += 1; if (samples.length < 4) samples.push(`  ${phrase.text.slice(-50)}  ->  ${text.slice(-50)}`); }
    const key = keyOf(text);
    const same = merged.get(key);
    if (same) {
      same.weight = Math.max(same.weight ?? 1, phrase.weight ?? 1);
      if (same.for !== phrase.for) delete same.for;
    } else merged.set(key, { ...phrase, text });
  }
  console.log(`${category.id}: ${category.phrases.length} -> ${merged.size} (repaired ${changed}, dropped ${dropped})`);
  console.log(samples.join("\n"));
  if (write) category.phrases = [...merged.values()];
}
if (write) {
  fs.copyFileSync(poolFile, `${poolFile}.bak-before-cut-fix`);
  fs.writeFileSync(poolFile, JSON.stringify(pool, null, 2));
  console.log("written");
}
