// Reading and editing the collected prompts (prompts.txt of the Krea2-Photo shelf, blocks split by a "-----" line) and the
// wildcard files of data/wildcards (one phrase per line) for the prompt management screen. Entries are addressed by their
// position and must be sent back with their old text, so an edit made on a stale list is refused instead of hitting another entry.
import { favoriteKey } from "./prompt-favorites.mjs";
import { copyFile, mkdir, readFile, rename, stat } from "node:fs/promises";
import path from "node:path";

import { writeFileAtomic } from "./fs-util.mjs";
import { isAutoText } from "./pool-wildcards.mjs";
import { HttpError } from "./http.mjs";

const BLOCK_SEPARATOR = "\n\n-----\n\n";
const MAX_ENTRY = 20000;
const PAGE_MAX = 200;
const FILE_NAME = /^[\p{L}\p{N}_-]{1,40}(\/[\p{L}\p{N}_-]{1,40})?$/u;

/** The store of a kind: where it lives and how its entries are cut. */
export function storeOf(kind, name, { promptsFile, wildcardsDir, backupDir }) {
  if (kind === "all") return { file: promptsFile, blocks: true, label: "전체 프롬프트", backupDir };
  if (kind === "wildcard") {
    if (typeof name !== "string" || !FILE_NAME.test(name)) throw new HttpError(400, "와일드카드 이름이 올바르지 않습니다. 글자, 숫자, _ , - 만 쓰세요.");
    const file = path.join(wildcardsDir, `${name}.txt`);
    if (!path.resolve(file).startsWith(path.resolve(wildcardsDir) + path.sep)) throw new HttpError(400, "경로가 올바르지 않습니다.");
    return { file, blocks: false, label: name, backupDir };
  }
  throw new HttpError(400, "알 수 없는 종류입니다.");
}

export function splitEntries(text, blocks) {
  const body = String(text).replace(/^﻿/, "");
  if (blocks) return body.trim() ? body.replace(/\n+$/, "").split(BLOCK_SEPARATOR) : [];
  return body.length ? body.replace(/\r?\n$/, "").split(/\r?\n/) : [];
}

export const joinEntries = (entries, blocks) => (entries.length ? `${entries.join(blocks ? BLOCK_SEPARATOR : "\n")}\n` : "");

async function load(store, { mustExist = true } = {}) {
  try {
    return splitEntries(await readFile(store.file, "utf8"), store.blocks);
  } catch (error) {
    if (error.code === "ENOENT" && !mustExist) return [];
    if (error.code === "ENOENT") throw new HttpError(404, "파일이 없습니다.");
    throw error;
  }
}

/** A page of the entries that contain `q` (case ignored): { total, matched, items: [{ index, text }] }. */
export async function listEntries(store, { q = "", offset = 0, limit = 30, sort = "", unique = false, favorites = new Set() } = {}) {
  const entries = await load(store, { mustExist: false });
  const needle = String(q).trim().toLowerCase();
  const picked = [];
  entries.forEach((text, index) => {
    // Comment lines of a wildcard file are not phrases; they are not listed.
    if (!store.blocks && text.trimStart().startsWith("#")) return;
    if (text.trim() && (!needle || text.toLowerCase().includes(needle))) picked.push({ index, text });
  });
  // "unique": equal entries are shown once with how many there are (a weight written as repeated lines in a copy of a category).
  if (unique) {
    const seen = new Map();
    for (const entry of picked.splice(0)) {
      const same = seen.get(entry.text);
      if (same) same.count += 1;
      else {
        const first = { ...entry, count: 1 };
        seen.set(entry.text, first);
        picked.push(first);
      }
    }
  }
  for (const entry of picked) entry.fav = favorites.has(favoriteKey(entry.text));
  // The order inside equal keys stays the order of the file. "length": short first; "alpha": A to Z; "new": the last written first;
  // "favorite": the favorites first, then the short ones.
  if (sort === "length") picked.sort((a, b) => a.text.length - b.text.length || a.index - b.index);
  else if (sort === "alpha") picked.sort((a, b) => a.text.localeCompare(b.text, "en", { sensitivity: "base" }) || a.index - b.index);
  else if (sort === "new") picked.sort((a, b) => b.index - a.index);
  else if (sort === "favorite") picked.sort((a, b) => Number(b.fav) - Number(a.fav) || a.text.length - b.text.length || a.index - b.index);
  const start = Math.max(0, Math.floor(Number(offset)) || 0);
  const size = Math.min(PAGE_MAX, Math.max(1, Math.floor(Number(limit)) || 30));
  return { total: entries.length, matched: picked.length, items: picked.slice(start, start + size) };
}

function cleanText(store, value) {
  const text = typeof value === "string" ? value.replace(/\r\n/g, "\n").trim() : "";
  if (!text) throw new HttpError(400, "내용을 적어 주세요.");
  if (text.length > MAX_ENTRY) throw new HttpError(400, `한 항목은 ${MAX_ENTRY}자 이하여야 합니다.`);
  // A wildcard line is one line; a prompt block must not contain the separator line.
  if (!store.blocks) return text.replace(/\s*\n\s*/g, " ");
  if (/^-{5}$/m.test(text)) throw new HttpError(400, "프롬프트 안에 ----- 줄을 넣을 수 없습니다.");
  return text;
}

/** Keeps one copy of the file as it was before the first change made here. */
async function backupOnce(store) {
  const backup = path.join(store.backupDir ?? path.dirname(store.file), `${path.basename(store.file)}.bak-before-manage`);
  await readFile(backup).then(
    () => undefined,
    async () => {
      await mkdir(path.dirname(backup), { recursive: true });
      await copyFile(store.file, backup).catch(() => undefined);
    },
  );
}

/** A wildcard file made from a random category is read only here: it would be written again from the category. */
async function refuseAuto(store) {
  if (store.blocks) return;
  const text = await readFile(store.file, "utf8").catch(() => "");
  if (isAutoText(text)) throw new HttpError(400, "랜덤 카테고리에서 자동으로 만든 파일입니다. 프롬프트 관리의 랜덤 카테고리에서 고치세요.");
}

/** One change: { op: "edit" | "remove" | "add", index, from, to }. Returns the new entry count. */
export async function changeEntries(store, { op, index, from, to }) {
  await refuseAuto(store);
  const entries = await load(store, { mustExist: false });
  if (op === "add") {
    const text = cleanText(store, to);
    if (entries.includes(text)) throw new HttpError(409, "이미 있는 항목입니다.");
    entries.push(text);
  } else if (op === "edit" || op === "remove") {
    if (!Number.isInteger(index) || entries[index] === undefined) throw new HttpError(404, "항목을 찾을 수 없습니다. 목록을 새로 고쳐 주세요.");
    if (entries[index] !== from) throw new HttpError(409, "그 사이에 항목이 바뀌었습니다. 목록을 새로 고쳐 주세요.");
    if (op === "edit") entries[index] = cleanText(store, to);
    else entries.splice(index, 1);
  } else throw new HttpError(400, "알 수 없는 작업입니다.");
  await backupOnce(store);
  await mkdir(path.dirname(store.file), { recursive: true });
  await writeFileAtomic(store.file, joinEntries(entries, store.blocks));
  return { total: entries.length, ...(op === "add" ? { index: entries.length - 1 } : {}) };
}

/** Takes a wildcard file out of use by moving it to <wildcards>/_deleted (folders starting with "_" are not read as wildcards); the file can be moved back by hand. */
export async function deleteStoreFile(store, wildcardsDir) {
  await refuseAuto(store);
  if (store.blocks) throw new HttpError(400, "이 파일은 지울 수 없습니다.");
  if (!(await stat(store.file).catch(() => null))) throw new HttpError(404, "파일이 없습니다.");
  const target = path.join(wildcardsDir, "_deleted", `${path.basename(store.file, ".txt")}-${Date.now()}.txt`);
  await mkdir(path.dirname(target), { recursive: true });
  await rename(store.file, target);
  return { moved: target };
}
