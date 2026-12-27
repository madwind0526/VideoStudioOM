// Cleans the hair category of the saved pool: cuts every phrase down to the hair (no leading noun, no pose or place after it, no word
// cut off in the middle), then merges phrases that became equal. Weights and gender marks of the old phrases are kept.
//
//   node scripts/extract-prompts/fix-hair.mjs <prompts.txt> <pool json> [--write]
//
// Without --write only the result is shown.
import fs from "node:fs";

import { keyOf, tidyHair } from "./classify.mjs";

const [promptsFile, poolFile, ...flags] = process.argv.slice(2);
if (!promptsFile || !poolFile) {
  console.error("usage: node scripts/extract-prompts/fix-hair.mjs <prompts.txt> <pool json> [--write]");
  process.exit(1);
}
const write = flags.includes("--write");

// How often each word is written in the collected prompts: a last word that is rare is probably cut off.
const vocab = new Map();
for (const word of fs.readFileSync(promptsFile, "utf8").toLowerCase().match(/[a-z]+(?:-[a-z]+)*/g) ?? []) vocab.set(word, (vocab.get(word) ?? 0) + 1);

const pool = JSON.parse(fs.readFileSync(poolFile, "utf8"));
const hair = pool.categories.find((item) => item.id === "hair");
const merged = new Map();
let changed = 0;
let dropped = 0;
const samples = [];
for (const phrase of hair.phrases) {
  const text = tidyHair(phrase.text, vocab);
  if (!text) { dropped += 1; if (samples.length < 400) samples.push(`DROP  ${phrase.text}`); continue; }
  if (text !== phrase.text) { changed += 1; if (samples.length < 400) samples.push(`${phrase.text}\n   -> ${text}`); }
  const key = keyOf(text);
  const same = merged.get(key);
  if (same) {
    // Equal after cleaning: the larger weight stays, a gender mark stays when both have the same one.
    same.weight = Math.max(same.weight ?? 1, phrase.weight ?? 1);
    if (same.for !== phrase.for) delete same.for;
  } else merged.set(key, { ...phrase, text });
}
const next = [...merged.values()];
console.log(`before ${hair.phrases.length}, after ${next.length} (changed ${changed}, dropped ${dropped}, merged ${hair.phrases.length - dropped - next.length})`);
console.log(samples.join("\n"));
if (write) {
  fs.copyFileSync(poolFile, `${poolFile}.bak-before-hair-fix`);
  hair.phrases = next;
  fs.writeFileSync(poolFile, JSON.stringify(pool, null, 2));
  console.log("written");
}
