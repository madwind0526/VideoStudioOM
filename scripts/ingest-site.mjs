// Puts items collected from a site onto a DataBase shelf (see server/ingest.mjs).
//   node scripts/ingest-site.mjs <hf-image|cv-image|cv-video> <items.json>
// items.json: [{ id, url, ext, date, title, prompt, info }]
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { SOURCES } from "../server/database.mjs";
import { ingest } from "../server/ingest.mjs";
import { recordManualRun } from "../server/sync.mjs";

const [source, file] = process.argv.slice(2);
if (!SOURCES[source] || !file) {
  console.error(`usage: node scripts/ingest-site.mjs <${Object.keys(SOURCES).join("|")}> <items.json>`);
  process.exit(1);
}
const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
// The file is the list, or an object { items }, or either as a JSON string (as the browser tool saves a returned string).
let data = JSON.parse(await readFile(file, "utf8"));
if (typeof data === "string") data = JSON.parse(data);
const items = Array.isArray(data) ? data : data.items;
const result = await ingest({ root: SOURCES[source].root, seenFile: path.join(dataDir, "sync", `${source}.seen.json`), items });
// The site of the shelf (so the settings screen shows when it was collected last).
const site = { "hf-image": "higgsfield", "cv-image": "civitai", "cv-video": "civitai" }[source];
if (site) await recordManualRun(dataDir, site, { checked: result.checked, added: result.added, failed: result.failed.length, note: `${source} 선반에 ${result.added}개 추가` });
console.log(JSON.stringify({ source, ...result, failed: result.failed.slice(0, 10) }, null, 1));
