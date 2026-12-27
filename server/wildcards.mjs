// Wildcards of the image menu: a template such as "__outfit__, __place__, {soft|hard} light" is filled in by drawing one line from the
// wildcard named between the double underscores. A wildcard is a category of the mixing pool (by its id) or a text file of
// <data>/wildcards (by its path without ".txt", one line per entry; "3::text" gives the line a weight of 3). `{a|b|c}` picks one of the
// options (also weighted: `{2::a|b}`). What was drawn is expanded again, so a wildcard may use other wildcards (up to 5 levels).
// With a seed the same template gives the same prompts again.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { fitsGender } from "../shared/poolRules.mjs";
import { HttpError } from "./http.mjs";
import { isAutoText } from "./pool-wildcards.mjs";

const MAX_DEPTH = 5;
const MAX_TEMPLATE = 3000;
const MAX_RESULT = 7000;
/** The wildcard names that decide the gender of the rest (phrases made for the other gender are left out). */
const GENDER_NAMES = new Set(["gender"]);
const NAME = "[\\p{L}\\p{N}][\\p{L}\\p{N}_/-]*?";
const WILDCARD = new RegExp(`__(${NAME})__`, "gu");

/** A small seeded random number generator (mulberry32): the same seed gives the same run of numbers. */
export function seededRandom(seed) {
  let state = (Math.floor(Number(seed)) >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The lines of a wildcard file as { text, weight }: blank lines and lines starting with "#" are dropped. */
export function parseLines(text) {
  const out = [];
  for (const raw of String(text).replace(/^﻿/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const weighted = /^(\d+(?:\.\d+)?)::(.*)$/.exec(line);
    out.push(weighted && weighted[2].trim() ? { text: weighted[2].trim(), weight: Number(weighted[1]) } : { text: line, weight: 1 });
  }
  return out;
}

/** Every .txt file of the folder (and one level of sub folders) as name -> phrases; a missing folder gives nothing. */
export async function readWildcardFiles(dir) {
  const files = new Map();
  // `files.auto`: the names of files written by the program from the random categories (see pool-wildcards.mjs).
  files.auto = new Set();
  async function walk(folder, prefix, depth) {
    for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      if (entry.isDirectory() && depth < 2 && !entry.name.startsWith("_")) await walk(path.join(folder, entry.name), `${prefix}${entry.name}/`, depth + 1);
      else if (entry.isFile() && /\.txt$/i.test(entry.name)) {
        const name = `${prefix}${entry.name.replace(/\.txt$/i, "")}`;
        if (new RegExp(`^${NAME}$`, "u").test(name)) {
          const text = await readFile(path.join(folder, entry.name), "utf8");
          files.set(name, parseLines(text));
          if (isAutoText(text)) files.auto.add(name);
        }
      }
    }
  }
  await walk(dir, "", 0);
  return files;
}

/** All wildcards: the categories of the pool (by id) and the files; a file wins over a category of the same name. */
export function buildSources(pool, files) {
  const sources = new Map();
  for (const category of pool.categories) if (category.phrases.length > 0) sources.set(category.id, { kind: "pool", label: category.label, phrases: category.phrases });
  for (const [name, phrases] of files) {
    const auto = Boolean(files.auto?.has(name));
    // A copy of a category never replaces the category (the category keeps the weights and the gender rules).
    if (phrases.length > 0 && !(auto && sources.has(name))) sources.set(name, { kind: "file", label: name, phrases, auto });
  }
  return sources;
}

function draw(phrases, random) {
  const total = phrases.reduce((sum, phrase) => sum + phrase.weight, 0);
  if (total <= 0) return null;
  let at = random() * total;
  for (const phrase of phrases) {
    at -= phrase.weight;
    if (at < 0) return phrase;
  }
  return phrases.findLast((phrase) => phrase.weight > 0) ?? null;
}

/** `{a|b|c}` (and `{2::a|b}`) groups, the innermost first; braces without a "|" are left as they are. */
function pickGroups(text, random) {
  const group = /\{([^{}|]*\|[^{}]*)\}/;
  for (let round = 0; round < 50 && group.test(text); round += 1) {
    text = text.replace(group, (_, inner) => {
      const options = inner.split("|").map((option) => {
        const weighted = /^\s*(\d+(?:\.\d+)?)::([\s\S]*)$/.exec(option);
        return weighted ? { text: weighted[2].trim(), weight: Number(weighted[1]) } : { text: option.trim(), weight: 1 };
      });
      return draw(options, random)?.text ?? "";
    });
  }
  return text;
}

/**
 * Fills in one template. Returns { text, missing } where `missing` lists the wildcard names that do not exist (they stay in the text).
 * The gender wildcard is drawn first, so outfits and the like made for the other gender are not drawn after it.
 */
export function expandTemplate(template, sources, { random = Math.random } = {}) {
  const missing = new Set();
  const state = { gender: "" };
  const lower = new Map([...sources].map(([key, source]) => [key.toLowerCase(), source]));
  const lookup = (name) => sources.get(name) ?? lower.get(name.toLowerCase());

  function fill(text, depth, only) {
    return pickGroups(text, random).replace(WILDCARD, (whole, name) => {
      const isGender = GENDER_NAMES.has(name.toLowerCase());
      if (only === "gender" ? !isGender : false) return whole;
      const source = lookup(name);
      if (!source) {
        missing.add(name);
        return whole;
      }
      const phrase = draw(source.phrases.filter((item) => item.weight > 0 && fitsGender(item, isGender ? "" : state.gender)), random);
      if (!phrase) return "";
      if (isGender) state.gender = phrase.text;
      return depth < MAX_DEPTH ? fill(phrase.text, depth + 1) : phrase.text;
    });
  }
  const text = fill(fill(template, 0, "gender"), 0).replace(/[ \t]+\n/g, "\n").trim();
  return { text, missing: [...missing] };
}

/** `count` prompts from one template; with a seed the n-th prompt always uses seed + n. */
export function expandMany(template, sources, { count = 1, seed = null } = {}) {
  if (typeof template !== "string" || !template.trim()) throw new HttpError(400, "템플릿을 적어 주세요.");
  if (template.length > MAX_TEMPLATE) throw new HttpError(400, `템플릿은 ${MAX_TEMPLATE}자 이하여야 합니다.`);
  const wanted = Math.min(24, Math.max(1, Math.floor(Number(count)) || 1));
  const hasSeed = seed !== null && seed !== undefined && seed !== "" && Number.isFinite(Number(seed));
  const missing = new Set();
  const prompts = Array.from({ length: wanted }, (_, index) => {
    const result = expandTemplate(template, sources, { random: hasSeed ? seededRandom(Number(seed) + index) : Math.random });
    result.missing.forEach((name) => missing.add(name));
    return result.text.slice(0, MAX_RESULT);
  });
  return { prompts, missing: [...missing] };
}
