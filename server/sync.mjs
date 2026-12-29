// Keeps the DataBase shelves up to date while the server runs: now and then it asks the sites it was given what is new and downloads only
// what it has not seen. Sources: the picture gallery (a server given by its address; Krea2-Photo shelf) and RunningHub (templates with prompts).
// Which ids were already handled is kept per source in <data>/sync/<source>.seen.json, so a file that was deleted (or emptied from the
// trash) is not downloaded again. Settings: <data>/sync-config.json; what the last run did: <data>/sync-state.json.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { createMutex, writeFileAtomic } from "./fs-util.mjs";
import { collectSite, loginOpen, openLogin } from "./browser-collect.mjs";
import { HttpError } from "./http.mjs";

/**
 * The sites. `mode: "auto"`: the server asks the site itself on its schedule. `mode: "browser"`: the site only answers a real browser, so
 * the Chrome of this PC is opened with an own profile of this app (server/browser-collect.mjs; the user logs in there once) and runs the
 * collector of scripts/browser-collectors in the page of the site. `shelves`: where the files are saved.
 */
export const SYNC_SOURCES = [
  { id: "gallery", label: "이미지 갤러리 (Krea2-Photo)", mode: "auto", shelves: ["df"], url: "", intervalHours: 6 },
  { id: "runninghub", label: "RunningHub 템플릿 (이미지 · 동영상 썸네일)", mode: "auto", shelves: ["rh-image", "rh-video"], url: "https://www.runninghub.ai", intervalHours: 6 },
  { id: "higgsfield", label: "HiggsField 커뮤니티 (일간 인기 50개)", mode: "browser", shelves: ["hf-image"], url: "https://higgsfield.ai/ko/community/generations?type=image", intervalHours: 24 },
  { id: "civitai", label: "CivitAI (일간 인기 50개, 이미지 · 동영상)", mode: "browser", shelves: ["cv-image", "cv-video"], url: "https://civitai.red/images", intervalHours: 24 },
];
const SITE = Object.fromEntries(SYNC_SOURCES.map((source) => [source.id, source]));
const defaultConfig = () => ({ enabled: true, browserAuto: false, sources: Object.fromEntries(SYNC_SOURCES.map((source) => [source.id, { enabled: true, url: source.url, intervalHours: source.intervalHours, ...(source.id === "civitai" ? { adult: false } : {}) }])) });
const MAX_NEW_PER_RUN = 400;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const exists = (file) => fsp.stat(file).then(() => true, () => false);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function getJson(url, init = {}) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${response.status} ${new URL(url).host}`);
  return response.json();
}

export async function download(url, dest, expectedSize) {
  const part = `${dest}.part`;
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const response = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  try {
    await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(part));
  } catch (error) {
    await fsp.rm(part, { force: true });
    throw error;
  }
  const written = (await fsp.stat(part)).size;
  if (written === 0 || (expectedSize && written !== expectedSize)) {
    await fsp.rm(part, { force: true });
    throw new Error(`size ${written} != ${expectedSize ?? "?"}`);
  }
  await fsp.rename(part, dest);
}

/** Runs `fn` up to three times with a pause between the tries. */
export async function retried(fn) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= 3) throw error;
      await sleep(1500 * attempt);
    }
  }
}

/** The picture gallery: GET <url>/api/images lists { id, date, name, size, created }, GET <url>/image/<id> is the file. */
export async function runGallery({ url, root, seen, log }) {
  const base = String(url).replace(/\/+$/, "");
  const list = await getJson(`${base}/api/images`);
  if (!Array.isArray(list)) throw new Error("갤러리 목록 형식이 올바르지 않습니다.");
  let added = 0;
  const failed = [];
  const fresh = [];
  for (const item of list) {
    const ok = item && typeof item.id === "string" && DAY.test(item.date ?? "") && typeof item.name === "string" && !/[\\/]/.test(item.name) && Number.isFinite(item.size);
    if (!ok || seen.has(item.id)) continue;
    const dest = path.join(root, item.date, item.name);
    // Already there (same size), or set aside in the trash: nothing to download, only remembered.
    if ((await fsp.stat(dest).catch(() => null))?.size === item.size || (await exists(path.join(root, "_deleted", item.date, item.name)))) {
      seen.add(item.id);
      continue;
    }
    fresh.push({ item, dest });
  }
  const queue = fresh.slice(0, MAX_NEW_PER_RUN);
  async function worker() {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { item, dest } = next;
      try {
        await retried(() => download(`${base}/image/${encodeURIComponent(item.id)}`, dest, item.size));
        const when = new Date(item.created);
        if (!Number.isNaN(when.getTime())) await fsp.utimes(dest, when, when).catch(() => undefined);
        seen.add(item.id);
        added += 1;
      } catch (error) {
        failed.push(`${item.date}/${item.name}: ${error.message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker));
  return { checked: list.length, added, failed: failed.length, note: failed[0] ?? (fresh.length > MAX_NEW_PER_RUN ? `이번에는 ${MAX_NEW_PER_RUN}장까지만 받았습니다. 다음 확인에서 이어서 받습니다.` : "") };
}

async function rhPost(base, endpoint, body) {
  const data = await getJson(`${base}/${endpoint}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (data.code !== 0) throw new Error(`RunningHub ${endpoint}: ${data.msg}`);
  return data.data;
}

/** The templateIds a shelf already has (every day folder's prompts.json). */
async function knownTemplates(root) {
  const ids = new Set();
  for (const day of await fsp.readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (!day.isDirectory() || day.name.startsWith("_")) continue;
    try {
      for (const entry of JSON.parse(await fsp.readFile(path.join(root, day.name, "prompts.json"), "utf8"))) ids.add(String(entry.templateId));
    } catch {
      /* a day without prompts.json */
    }
  }
  return ids;
}

/** RunningHub: every template not on the shelf yet gets its cover and prompt (prompts.json of its day, as scripts/fetch-runninghub.mjs does). */
export async function runRunninghub({ roots, seen, site = "https://www.runninghub.ai" }) {
  const base = `${new URL(site).origin}/qc-service/task/quick-creation/inspiration`;
  let checked = 0;
  let added = 0;
  const failed = [];
  for (const [category, root] of [["IMAGE", roots["rh-image"]], ["VIDEO", roots["rh-video"]]]) {
    const list = [];
    for (let page = 1; page <= 40; page += 1) {
      const data = await rhPost(base, "templates", { page, size: 50, categoryId: category });
      list.push(...data.records);
      if (!data.hasNext) break;
    }
    checked += list.length;
    const known = await knownTemplates(root);
    for (const template of list) {
      const id = String(template.templateId);
      if (known.has(id) || seen.has(id)) continue;
      try {
        const detail = await retried(() => rhPost(base, "template/detail", { templateId: id }));
        const snapshot = detail.snapshot ?? {};
        const params = snapshot.presetParams ?? {};
        const at = /^\d+$/.test(String(snapshot.snapshotAt)) ? new Date(Number(snapshot.snapshotAt)).toISOString() : String(snapshot.snapshotAt ?? "");
        const day = DAY.test(at.slice(0, 10)) ? at.slice(0, 10) : "unknown";
        const dir = path.join(root, day);
        const ext = path.extname(new URL(detail.coverUrl).pathname) || ".jpg";
        await retried(() => download(detail.coverUrl, path.join(dir, `${id}${ext}`)));
        const jsonFile = path.join(dir, "prompts.json");
        const entries = JSON.parse(await fsp.readFile(jsonFile, "utf8").catch(() => "[]"));
        entries.push({
          file: `${id}${ext}`, templateId: id, name: detail.nameAi, nameCn: detail.nameCn, createdAt: at, model: snapshot.bindingAiName, modelCn: snapshot.bindingCnName,
          prompt: params.promptAi ?? params.prompt ?? "", promptCn: params.prompt ?? "", aspectRatio: params.aspectRatio ?? params.ratio, resolution: params.resolution,
          duration: params.duration, refImages: params.imageUrls ?? [], videoUrl: detail.videoUrl ?? snapshot.videoUrl ?? null, params,
        });
        await writeFileAtomic(jsonFile, `${JSON.stringify(entries, null, 2)}\n`);
        seen.add(id);
        added += 1;
        await sleep(300);
      } catch (error) {
        failed.push(`${id}: ${error.message}`);
      }
    }
  }
  return { checked, added, failed: failed.length, note: failed[0] ?? "" };
}

const SHELF_LABELS = { df: "DB-이미지 · Deep-F", "rh-image": "DB-이미지 · RunningHub", "hf-image": "DB-이미지 · HiggsField", "cv-image": "DB-이미지 · CivitAI", "rh-video": "DB-동영상 · RunningHub", "cv-video": "DB-동영상 · CivitAI", "muse-image": "DB-이미지 · Muse", "muse-video": "DB-동영상 · Muse", "mr-video": "DB-동영상 · MemoReader", "etc-image": "DB-이미지 · ETC" };
const readJson = (file) => fsp.readFile(file, "utf8").then((text) => JSON.parse(text), () => null);

/** Notes that a collection made with the browser (scripts/ingest-site.mjs) put something on the shelf of `siteId`; the server shows it. */
export async function recordManualRun(dir, siteId, result) {
  const file = path.join(dir, "sync-state.json");
  const state = (await readJson(file)) ?? {};
  state[siteId] = { lastRun: Date.now(), seconds: 0, checked: result.checked, added: result.added, failed: result.failed, ok: result.failed === 0, note: result.note ?? "" };
  await fsp.mkdir(dir, { recursive: true });
  await writeFileAtomic(file, `${JSON.stringify(state, null, 2)}\n`);
}

/**
 * `dir` holds the files of this module; `roots` = { df, "rh-image", ... } are the shelf folders. `start()` begins the checks
 * (every 30 minutes it looks which auto source is due); `run(id)` checks one now.
 */
export function createSync({ dir, roots, collect = collectSite }) {
  const mutex = createMutex();
  const configFile = path.join(dir, "sync-config.json");
  const stateFile = path.join(dir, "sync-state.json");
  let config = null;
  let state = {};
  let running = null;
  let timer = null;

  async function load() {
    if (!config) {
      const saved = await readJson(configFile);
      config = defaultConfig();
      if (typeof saved?.enabled === "boolean") config.enabled = saved.enabled;
      if (typeof saved?.browserAuto === "boolean") config.browserAuto = saved.browserAuto;
      for (const id of Object.keys(config.sources)) {
        const old = saved?.sources?.[id] ?? {};
        // The old shape had one interval for all sources.
        const hours = Number(old.intervalHours ?? (SITE[id].mode === "auto" ? saved?.intervalHours : undefined));
        config.sources[id] = { enabled: old.enabled ?? true, url: typeof old.url === "string" ? old.url : SITE[id].url, intervalHours: hours >= 1 ? hours : SITE[id].intervalHours, ...(id === "civitai" ? { adult: old.adult === true } : {}) };
      }
    }
    // What the checks did is read again every time: a collection made with the browser is written by another program.
    state = (await readJson(stateFile)) ?? {};
  }
  const saveConfig = async () => {
    await fsp.mkdir(dir, { recursive: true });
    await writeFileAtomic(configFile, `${JSON.stringify(config, null, 2)}\n`);
  };
  const seenFile = (id) => path.join(dir, "sync", `${id}.seen.json`);
  const readSeen = async (id) => new Set((await readJson(seenFile(id))) ?? []);
  const writeSeen = async (id, seen) => {
    await fsp.mkdir(path.join(dir, "sync"), { recursive: true });
    await writeFileAtomic(seenFile(id), `${JSON.stringify([...seen])}\n`);
  };

  async function runSource(id) {
    const seen = await readSeen(id);
    const started = Date.now();
    const site = config.sources[id].url;
    let result;
    try {
      if (SITE[id].mode === "browser") {
        result = await collect(id, { profileDir: path.join(dir, "browser-profile"), url: site, adult: config.sources[id].adult === true, roots, seenDir: path.join(dir, "sync") });
      } else if (id === "gallery") {
        if (!site) result = { checked: 0, added: 0, failed: 0, note: "갤러리 주소가 비어 있습니다." };
        else result = await runGallery({ url: site, root: roots.df, seen });
      } else result = await runRunninghub({ roots, seen, site });
      result.ok = result.failed === 0;
    } catch (error) {
      // An address that is closed (a temporary tunnel) is not an error of the program: it is tried again at the next check.
      result = { checked: 0, added: 0, failed: 0, ok: false, note: error instanceof Error ? (error.cause?.code === "ENOTFOUND" ? "접속할 수 없습니다 (주소가 닫혀 있습니다)." : error.message) : String(error) };
    }
    await writeSeen(id, seen);
    state = { ...((await readJson(stateFile)) ?? {}), [id]: { lastRun: started, seconds: Math.round((Date.now() - started) / 1000), ...result } };
    await writeFileAtomic(stateFile, `${JSON.stringify(state, null, 2)}\n`);
  }

  const hoursOf = (id) => config.sources[id].intervalHours;
  const dueAt = (id) => (state[id]?.lastRun ?? 0) + hoursOf(id) * 3_600_000;
  const isDue = (id) => config.sources[id].enabled && Date.now() >= dueAt(id);

  async function runIds(ids) {
    await load();
    if (running) throw new HttpError(409, "이미 확인하는 중입니다.");
    running = ids.join(",");
    try {
      for (const id of ids) await runSource(id);
    } finally {
      running = null;
    }
  }

  return {
    async status() {
      await load();
      return {
        config: { enabled: config.enabled, browserAuto: config.browserAuto },
        running,
        loginOpen: loginOpen(),
        sources: SYNC_SOURCES.map((source) => ({
          id: source.id,
          label: source.label,
          mode: source.mode,
          ...config.sources[source.id],
          saves: source.shelves.map((shelf) => ({ id: shelf, label: SHELF_LABELS[shelf], path: roots[shelf] })),
          state: state[source.id] ?? null,
          dueAt: dueAt(source.id),
        })),
      };
    },
    async configure(patch) {
      await load();
      if (typeof patch.enabled === "boolean") config.enabled = patch.enabled;
      if (typeof patch.browserAuto === "boolean") config.browserAuto = patch.browserAuto;
      for (const [id, values] of Object.entries(patch.sources ?? {})) {
        if (!config.sources[id]) throw new HttpError(400, `알 수 없는 사이트입니다: ${id}`);
        if (typeof values.enabled === "boolean") config.sources[id].enabled = values.enabled;
        if (typeof values.adult === "boolean" && id === "civitai") config.sources[id].adult = values.adult;
        if (values.intervalHours !== undefined) {
          const hours = Number(values.intervalHours);
          if (!(hours >= 1 && hours <= 720)) throw new HttpError(400, "확인 간격은 1~720시간이어야 합니다.");
          config.sources[id].intervalHours = hours;
        }
        if (typeof values.url === "string") {
          const url = values.url.trim();
          if (url && !/^https?:\/\/[^\s/]+(\/\S*)?$/.test(url)) throw new HttpError(400, "주소는 http:// 또는 https://로 시작해야 합니다.");
          if (!url && id !== "gallery") throw new HttpError(400, "사이트 주소는 비울 수 없습니다.");
          config.sources[id].url = url;
        }
      }
      await saveConfig();
    },
    /** Checks one source (or every enabled auto source) now. */
    run: (id) =>
      mutex("run", async () => {
        await load();
        if (id && !SITE[id]) throw new HttpError(400, `알 수 없는 사이트입니다: ${id}`);
        await runIds(id ? [id] : SYNC_SOURCES.filter((source) => source.mode === "auto" && config.sources[source.id].enabled).map((source) => source.id));
      }),
    /** Opens a Chrome window of the own profile on the site, so the user can log in there (once). */
    async login(id) {
      await load();
      if (SITE[id]?.mode !== "browser") throw new HttpError(400, "로그인이 필요한 사이트가 아닙니다.");
      if (running) throw new HttpError(409, "수집하는 중에는 로그인 창을 열 수 없습니다.");
      await openLogin({ profileDir: path.join(dir, "browser-profile"), url: config.sources[id].url }).catch((error) => {
        throw new HttpError(409, error.message);
      });
    },
    /** Begins the periodic checks (not used by the tests). */
    start() {
      if (timer) return;
      const tick = () =>
        mutex("run", async () => {
          await load();
          if (!config.enabled || running) return;
          // The sites that need the browser run by themselves only when that is switched on (a Chrome window opens for a minute).
          const due = SYNC_SOURCES.filter((source) => (source.mode === "auto" || config.browserAuto) && isDue(source.id)).map((source) => source.id);
          if (due.length > 0) await runIds(due);
        }).catch((error) => console.error(`자동 확인 실패: ${error.message}`));
      setTimeout(tick, 45_000).unref();
      timer = setInterval(tick, 30 * 60_000);
      timer.unref();
    },
  };
}
