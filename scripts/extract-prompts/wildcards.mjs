// Makes the "scene" wildcard of the image menu from the collected prompts: every different prompt on one line (a prompt flagged by
// promptIsMinor is left out), written to <data>/wildcards/scene.txt. The pool categories (outfit, place, ...) need no file: they are wildcards by their id.
//
//   node scripts/extract-prompts/wildcards.mjs <prompts.txt> <wildcards folder>
import fs from "node:fs";
import path from "node:path";

import { promptIsMinor } from "./classify.mjs";

const [promptsFile, outDir] = process.argv.slice(2);
if (!promptsFile || !outDir) {
  console.error("usage: node scripts/extract-prompts/wildcards.mjs <prompts.txt> <wildcards folder>");
  process.exit(1);
}
const prompts = fs.readFileSync(promptsFile, "utf8").split(/\n\n-----\n\n/).map((item) => item.trim()).filter(Boolean);
const seen = new Set();
const lines = [];
let skippedMinor = 0;
for (const prompt of prompts) {
  if (promptIsMinor(prompt)) {
    skippedMinor += 1;
    continue;
  }
  // One line per entry; a line that starts with "#" or a weight such as "3::" would be read as a comment or a weight.
  const flat = prompt.replace(/\s+/g, " ").trim();
  const line = /^(#|\d+(?:\.\d+)?::)/.test(flat) ? `1::${flat}` : flat;
  if (!seen.has(line)) {
    seen.add(line);
    lines.push(line);
  }
}
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "scene.txt"), `# Whole prompts collected from the Deep-F pictures (made by scripts/extract-prompts/wildcards.mjs). One prompt per line.\n${lines.join("\n")}\n`, "utf8");
console.log(JSON.stringify({ prompts: prompts.length, lines: lines.length, skippedMinor }));
