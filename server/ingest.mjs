// Puts a list of items collected from a site (picture or clip file address + prompt + everything that came with it) onto a DataBase shelf:
// the file goes to <shelf>/<day>/<id>.<ext>, the prompt and the other information into the prompts.json of that day (the format the
// RunningHub shelf uses). Items without a prompt are left out; an item already on the shelf or seen before (also when it was deleted
// later) is not downloaded again; prompts about minors are left out.
import fsp from "node:fs/promises";
import path from "node:path";

import { hasMinor } from "../scripts/extract-prompts/classify.mjs";
import { writeFileAtomic } from "./fs-util.mjs";
import { download, retried } from "./sync.mjs";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_ID = /^[\w.-]{1,80}$/;

async function knownIds(root) {
  const ids = new Set();
  for (const day of await fsp.readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (!day.isDirectory() || day.name.startsWith("_")) continue;
    try {
      for (const entry of JSON.parse(await fsp.readFile(path.join(root, day.name, "prompts.json"), "utf8"))) ids.add(String(entry.id ?? entry.templateId));
    } catch {
      /* a day without prompts.json */
    }
  }
  return ids;
}

/**
 * items: [{ id, url, ext, date: "YYYY-MM-DD", title, prompt, info: { ...anything } }]. `seenFile` remembers the ids that were handled.
 * Returns { checked, added, skipped: { noPrompt, minor, known }, failed }.
 */
export async function ingest({ root, seenFile, items }) {
  const seen = new Set(await fsp.readFile(seenFile, "utf8").then((text) => JSON.parse(text), () => []));
  const known = await knownIds(root);
  const result = { checked: items.length, added: 0, skipped: { noPrompt: 0, minor: 0, known: 0 }, failed: [] };
  for (const item of items) {
    const id = String(item.id);
    const prompt = typeof item.prompt === "string" ? item.prompt.trim() : "";
    if (!SAFE_ID.test(id) || !DAY.test(item.date ?? "") || !/^[a-z0-9]{2,5}$/i.test(item.ext ?? "") || !/^https:\/\//.test(item.url ?? "")) {
      result.failed.push(`${id}: 항목 형식이 올바르지 않습니다.`);
      continue;
    }
    if (!prompt) {
      result.skipped.noPrompt += 1;
      continue;
    }
    if (seen.has(id) || known.has(id)) {
      result.skipped.known += 1;
      continue;
    }
    if (hasMinor(prompt) || item.info?.minor === true) {
      result.skipped.minor += 1;
      seen.add(id);
      continue;
    }
    const file = `${id}.${item.ext.toLowerCase()}`;
    const dir = path.join(root, item.date);
    try {
      await retried(() => download(item.url, path.join(dir, file)));
      const jsonFile = path.join(dir, "prompts.json");
      const entries = JSON.parse(await fsp.readFile(jsonFile, "utf8").catch(() => "[]"));
      entries.push({ file, id, name: item.title || prompt.slice(0, 60), prompt, ...item.info, sourceUrl: item.url });
      await writeFileAtomic(jsonFile, `${JSON.stringify(entries, null, 2)}\n`);
      seen.add(id);
      result.added += 1;
    } catch (error) {
      result.failed.push(`${id}: ${error.message}`);
    }
  }
  await fsp.mkdir(path.dirname(seenFile), { recursive: true });
  await writeFileAtomic(seenFile, `${JSON.stringify([...seen])}\n`);
  return result;
}
