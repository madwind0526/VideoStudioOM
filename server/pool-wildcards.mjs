// Text copies of the random categories for ComfyUI (ImpactWildcardProcessor reads plain .txt files, one phrase per line).
// They are written into the wildcards folder every time the pool is saved and marked with a first line, so that they are
// read-only for the screen and never replace the category itself (the category keeps the weights and the gender rules).
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";

import { writeFileAtomic } from "./fs-util.mjs";
import { NO_PERSON } from "../shared/poolRules.mjs";

export const AUTO_MARK = "# [auto]";
const MAX_REPEAT = 5;

const oneLine = (text) => String(text).replace(/\s*\n\s*/g, " ").trim();
/** A weight of 3 means three lines: ComfyUI does not know weights. A weight of 0 is never drawn, so it is not written. */
const repeats = (phrase) => (phrase.weight > 0 ? Math.min(MAX_REPEAT, Math.max(1, Math.round(phrase.weight))) : 0);
const lines = (phrases) => phrases.flatMap((phrase) => Array.from({ length: repeats(phrase) }, () => oneLine(phrase.text))).filter(Boolean);

/**
 * The files for a pool: { file name without .txt -> lines }.
 * A category with phrases made for one gender is split into <id>_woman and <id>_man (phrases for everyone go into both) and <id>_noperson;
 * the others are one file. "tone" joins the palette and the mood, as the server's tone list does.
 */
export function poolFiles(pool) {
  const out = new Map();
  const ids = new Set(pool.categories.map((category) => category.id));
  for (const { id, label, phrases } of pool.categories) {
    if (phrases.length === 0) continue;
    const gendered = id !== "gender" && phrases.some((phrase) => phrase.for === "woman" || phrase.for === "man");
    if (!gendered) {
      out.set(id, { label, lines: lines(phrases.filter((phrase) => phrase.for !== NO_PERSON || id === "gender")) });
      continue;
    }
    for (const gender of ["woman", "man"]) out.set(`${id}_${gender}`, { label: `${label} (${gender})`, lines: lines(phrases.filter((phrase) => !phrase.for || phrase.for === gender)) });
    const alone = phrases.filter((phrase) => phrase.for === NO_PERSON);
    if (alone.length) out.set(`${id}_noperson`, { label: `${label} (${NO_PERSON})`, lines: lines(alone) });
  }
  const tone = ["palette", "mood"].flatMap((id) => pool.categories.find((category) => category.id === id)?.phrases ?? []);
  if (!ids.has("tone") && tone.length) out.set("tone", { label: "색감 + 분위기", lines: lines(tone) });
  for (const [name, file] of out) if (file.lines.length === 0) out.delete(name);
  return out;
}

const header = (label) => `${AUTO_MARK} Made from the random category "${label}". Do not edit here: change it in 프롬프트 관리 > 랜덤 카테고리 (this file is written again when the pool is saved).\n`;

export const isAutoText = (text) => String(text).replace(/^﻿/, "").startsWith(AUTO_MARK);

/** Writes the files that changed and removes auto files that no longer have a category. Returns the names written. */
export async function syncPoolWildcards(pool, dir) {
  const wanted = poolFiles(pool);
  const written = [];
  for (const [name, { label, lines: body }] of wanted) {
    const target = path.join(dir, `${name}.txt`);
    const existing = await readFile(target, "utf8").catch(() => null);
    // A file of the same name that the user made by hand is left alone.
    if (existing !== null && !isAutoText(existing)) continue;
    const content = `${header(label)}${body.join("\n")}\n`;
    if (existing !== content) {
      await writeFileAtomic(target, content);
      written.push(name);
    }
  }
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isFile() || !/\.txt$/i.test(entry.name) || wanted.has(entry.name.replace(/\.txt$/i, ""))) continue;
    const file = path.join(dir, entry.name);
    if (isAutoText(await readFile(file, "utf8"))) await rm(file);
  }
  return written;
}
