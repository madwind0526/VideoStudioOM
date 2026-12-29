// Read-only views of the downloaded picture folders: Krea2-Photo (prompt kept inside the PNG by ComfyUI) and RunningHub
// (prompts.json next to the pictures, one folder per day).
import fs from "node:fs/promises";
import { readFileSync, openSync, readSync, closeSync, fstatSync } from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

import { fixMojibake } from "../scripts/extract-prompts/classify.mjs";
import { HttpError } from "./http.mjs";
import { resolveInside } from "./paths.mjs";
import { ffmpegFor } from "./concat.mjs";
import { runCapture } from "./post.mjs";

export const INPUT = process.env.VSOM_INPUT_DIR ?? "G:\\input";
// df: the picture gallery (prompt inside the PNG); the others keep a prompts.json in every day folder (prompt and everything that came with it).
export const SOURCES = {
  df: { root: path.join(INPUT, "Image", "Krea2-Photo"), kind: "image" },
  "rh-image": { root: path.join(INPUT, "Image", "Runninghub"), kind: "image" },
  "rh-video": { root: path.join(INPUT, "Movie", "Runninghub"), kind: "video" },
  "hf-image": { root: path.join(INPUT, "Image", "Higgsfield"), kind: "image" },
  "cv-image": { root: path.join(INPUT, "Image", "CivitAI"), kind: "image" },
  "cv-video": { root: path.join(INPUT, "Movie", "CivitAI"), kind: "video" },
  // The reference pictures of the library (server/reference.mjs); the /file, /thumb and /import routes serve them like a shelf.
  ref: { root: path.join(INPUT, "Reference"), kind: "image" },
  "muse-image": { root: path.join(INPUT, "Image", "Muse"), kind: "image" },
  "muse-video": { root: path.join(INPUT, "Movie", "Muse"), kind: "video" },
  "mr-video": { root: path.join(INPUT, "Movie", "MemoReader"), kind: "video" },
  "etc-image": { root: path.join(INPUT, "Image", "ETC"), kind: "image" },
};
const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime" };

const MAX_CHUNK = 16 * 1024 * 1024;

/** The "prompt" text chunk (ComfyUI graph) of a PNG, or null. */
function promptChunk(file) {
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size;
    let at = 8;
    while (at + 12 <= size) {
      const head = Buffer.alloc(8);
      if (readSync(fd, head, 0, 8, at) !== 8) return null;
      const length = head.readUInt32BE(0);
      const type = head.toString("latin1", 4, 8);
      // A broken file can claim any length; nothing is allocated for more than the file holds.
      if (type === "IDAT" || type === "IEND" || at + 12 + length > size || length > MAX_CHUNK) return null;
      if (type === "tEXt") {
        const data = Buffer.alloc(length);
        readSync(fd, data, 0, length, at + 8);
        const zero = data.indexOf(0);
        if (data.toString("latin1", 0, zero) === "prompt") return data.toString("utf8", zero + 1);
      } else if (type === "zTXt") {
        const data = Buffer.alloc(length);
        readSync(fd, data, 0, length, at + 8);
        const zero = data.indexOf(0);
        if (data.toString("latin1", 0, zero) === "prompt") return zlib.inflateSync(data.subarray(zero + 2), { maxOutputLength: MAX_CHUNK }).toString("utf8");
      }
      at += 12 + length;
    }
  } finally {
    closeSync(fd);
  }
  return null;
}

function promptOfPng(file) {
  try {
    const raw = promptChunk(file);
    const nodes = Object.values(raw ? JSON.parse(raw) : {});
    // The wildcard node holds the text that was really sent to the model; plain text encoders are the fallback.
    const text = nodes.find((node) => node.class_type === "ImpactWildcardProcessor" && typeof node.inputs?.populated_text === "string")?.inputs.populated_text
      ?? nodes.find((node) => node.class_type === "CLIPTextEncode" && typeof node.inputs?.text === "string")?.inputs.text
      ?? "";
    return fixMojibake(text).replace(/\r\n/g, "\n").trim();
  } catch {
    return "";
  }
}

// Folders starting with "_" (the trash) are not shelves.
const dayFolders = async (root) => (await fs.readdir(root, { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory() && !entry.name.startsWith("_")).map((entry) => entry.name);

// Prompts of the Krea pictures, kept by file and modified time (reading 1900 PNG headers once is enough).
const pngCache = new Map();

async function listDf(root) {
  const items = [];
  for (const day of await dayFolders(root)) {
    for (const name of await fs.readdir(path.join(root, day))) {
      if (!/\.png$/i.test(name)) continue;
      const file = path.join(root, day, name);
      const { mtimeMs } = await fs.stat(file);
      const key = `${file}|${mtimeMs}`;
      if (!pngCache.has(key)) pngCache.set(key, promptOfPng(file));
      items.push({ rel: `${day}/${name}`, name, title: name, date: day, mtimeMs, prompt: pngCache.get(key) });
    }
  }
  return items;
}

async function listRh(root) {
  const items = [];
  for (const day of await dayFolders(root)) {
    let entries = [];
    try {
      entries = JSON.parse(readFileSync(path.join(root, day, "prompts.json"), "utf8"));
    } catch {
      continue;
    }
    for (const entry of entries) {
      const stat = await fs.stat(path.join(root, day, entry.file)).catch(() => null);
      if (!stat) continue;
      // `info` is everything that came with the prompt (model, size, settings, resources, author, counts ...), shown in the detail window.
      const { file, prompt, promptCn, params, ...info } = entry;
      items.push({ rel: `${day}/${entry.file}`, name: entry.file, title: entry.name || entry.file, date: day, mtimeMs: stat.mtimeMs, prompt: prompt ?? "", promptCn: promptCn ?? "", model: entry.model ?? "", videoUrl: entry.videoUrl ?? null, info: { ...info, ...(params ? { params } : {}) } });
    }
  }
  return items;
}

export async function listSource(id) {
  const source = SOURCES[id];
  if (!source) throw new HttpError(404, "알 수 없는 데이터베이스입니다.");
  return id === "df" ? listDf(source.root) : listRh(source.root);
}

const APP_MODELS = [
  [/krea[-_ ]?2/i, "krea2-turbo"],
  [/z[-_ ]?image/i, "zimage-turbo"],
  [/flux[-_ ]?2|klein/i, "flux2-klein"],
  [/qwen/i, "qwen-image-2512"],
  [/minimax|h3/i, "minimax-h3-t2i"],
];
const modelIdOf = (name) => APP_MODELS.find(([pattern]) => pattern.test(String(name ?? "")))?.[1] ?? "";

/** The value of a graph input; one link to a plain value node is followed (a seed node feeding the sampler). */
function graphValue(nodes, value) {
  if (!Array.isArray(value)) return value;
  const inputs = nodes[String(value[0])]?.inputs ?? {};
  return inputs.seed ?? inputs.noise_seed ?? inputs.value ?? inputs.int ?? inputs.float;
}

/** What a ComfyUI graph says about how the picture was made: model, sampling values with the seed, LoRAs and size (anything it lacks is left out). */
export function settingsOfGraph(raw) {
  const graph = JSON.parse(raw);
  const nodes = graph.nodes ? {} : graph;
  const list = Object.values(nodes).filter((node) => node && typeof node === "object");
  const sampler = list.find((node) => /KSampler|SamplerCustom/i.test(node.class_type ?? ""));
  const unet = list.find((node) => /UNETLoader|CheckpointLoader|DiffusionModelLoader/i.test(node.class_type ?? ""));
  const latent = list.find((node) => /Empty.*Latent/i.test(node.class_type ?? ""));
  const pick = (value) => { const found = graphValue(nodes, value); return found === undefined || found === "" || typeof found === "object" ? undefined : found; };
  const values = {};
  const put = (key, value) => { if (value !== undefined) values[key] = value; };
  if (sampler) {
    put("steps", pick(sampler.inputs?.steps));
    put("cfg", pick(sampler.inputs?.cfg));
    put("sampler_name", pick(sampler.inputs?.sampler_name));
    put("scheduler", pick(sampler.inputs?.scheduler));
    put("seed", pick(sampler.inputs?.seed ?? sampler.inputs?.noise_seed));
  }
  const loras = list.filter((node) => /LoraLoader/i.test(node.class_type ?? "") && typeof node.inputs?.lora_name === "string").map((node) => ({ name: node.inputs.lora_name, strength: Number(node.inputs.strength_model ?? 1) || 1 }));
  const modelName = pick(unet?.inputs?.unet_name ?? unet?.inputs?.ckpt_name ?? unet?.inputs?.model_name);
  return { model: modelIdOf(modelName), modelName: modelName ?? "", values, loras, width: pick(latent?.inputs?.width), height: pick(latent?.inputs?.height) };
}

/** The same from the text a shelf's prompts.json keeps (Python-style dicts as text): the numbers and names that can be found there. */
export function settingsOfText(text) {
  const find = (pattern) => text.match(pattern)?.[1];
  const number = (value) => (value === undefined || !Number.isFinite(Number(value)) ? undefined : Number(value));
  const values = {};
  const put = (key, value) => { if (value !== undefined) values[key] = value; };
  put("steps", number(find(/['"]steps['"]\s*:\s*(\d+)/)));
  put("cfg", number(find(/['"](?:cfgScale|cfg_scale|cfg)['"]\s*:\s*([\d.]+)/)));
  put("sampler_name", find(/['"](?:sampler|sampler_name)['"]\s*:\s*['"]([^'"]+)['"]/));
  put("scheduler", find(/['"]scheduler['"]\s*:\s*['"]([^'"]+)['"]/));
  put("seed", number(find(/['"]seed['"]\s*:\s*(\d+)/)));
  const modelName = find(/['"]baseModel['"]\s*:\s*['"]([^'"]+)['"]/) ?? find(/['"]model['"]\s*:\s*['"]([^'"]+)['"]/) ?? "";
  return { model: modelIdOf(modelName), modelName, values, loras: [], width: number(find(/['"]width['"]\s*:\s*(\d+)/)), height: number(find(/['"]height['"]\s*:\s*(\d+)/)) };
}

/** The picture's settings for "스타일 추가하기": read from the PNG of the Krea shelf, from the text kept with a picture of the other shelves. */
export async function styleOf(id, rel) {
  const source = SOURCES[id];
  if (!source) throw new HttpError(404, "알 수 없는 데이터베이스입니다.");
  if (id === "df") {
    const raw = promptChunk((await sourceFile(id, rel)).target);
    const found = raw ? settingsOfGraph(raw) : { model: "", modelName: "", values: {}, loras: [] };
    // Every picture of this shelf is made with Krea 2, whatever name the loader node carries.
    return { from: "png", ...found, model: "krea2-turbo" };
  }
  const entry = (await listSource(id)).find((item) => item.rel === rel);
  if (!entry) throw new HttpError(404, "항목이 없습니다.");
  return { from: "info", ...settingsOfText(JSON.stringify(entry.info ?? {}) + " " + (entry.model ?? "")) };
}

/** The picture file of an item; `rel` must stay inside the source folder. */
export async function sourceFile(id, rel) {
  const source = SOURCES[id];
  if (!source) throw new HttpError(404, "알 수 없는 데이터베이스입니다.");
  // Only a plain relative path, also through links inside the folder (resolveInside); a missing folder is a missing file.
  const target = await resolveInside(source.root, rel).catch((error) => {
    if (error.code === "ENOENT") throw new HttpError(404, "파일이 없습니다.");
    throw error;
  });
  const stat = await fs.stat(target).catch(() => null);
  if (!stat?.isFile()) throw new HttpError(404, "파일이 없습니다.");
  return { target, size: stat.size, mime: MIME[path.extname(target).toLowerCase()] ?? "application/octet-stream" };
}

/** The folders of the shelves (the trash looks for what was set aside in their `_deleted` folders). */
export const shelfRoots = () => Object.values(SOURCES).map((source) => source.root);

/** Moves a picture of a shelf into the trash (kept in <shelf>/_deleted/<day>/, on the same drive, so it is quick and can go back). */
export async function trashFile(id, rel, trash) {
  const { target } = await sourceFile(id, rel);
  const [day, ...rest] = rel.split("/");
  await trash.moveIn({ originalPath: target, trashPath: path.join(SOURCES[id].root, "_deleted", day, rest.join("/")), label: `${path.basename(SOURCES[id].root)} · ${rel}` });
}

const thumbMaking = new Map();
let thumbWorkers = 0;
const thumbWaiting = [];
const THUMB_WIDTH = 480;

async function makeThumb(original, target, ffmpegPath) {
  if (thumbWorkers >= 4) await new Promise((resolve) => thumbWaiting.push(resolve));
  thumbWorkers += 1;
  try {
    await fs.mkdir(path.dirname(target), { recursive: true });
    const part = `${target}.part.jpg`;
    await runCapture(ffmpegFor(ffmpegPath), ["-v", "error", "-y", "-i", original, "-frames:v", "1", "-vf", `scale='min(${THUMB_WIDTH},iw)':-2`, "-q:v", "4", part], { timeoutMs: 30_000 });
    await fs.rename(part, target);
  } finally {
    thumbWorkers -= 1;
    thumbWaiting.shift()?.();
  }
}

/**
 * A small JPEG of a picture for the cards, made once with ffmpeg and kept in <dataDir>/db-thumbs/<source>/ (made again when the
 * original is newer). Returns the thumbnail's file info like sourceFile; four are made at a time.
 */
export async function thumbFile(id, rel, { ffmpegPath, dataDir }) {
  const original = await sourceFile(id, rel);
  const target = path.join(dataDir, "db-thumbs", id, `${rel}.jpg`);
  const [from, made] = await Promise.all([fs.stat(original.target), fs.stat(target).catch(() => null)]);
  if (!made || made.mtimeMs < from.mtimeMs || made.size === 0) {
    // Two requests for one missing thumbnail wait for the same ffmpeg run (they would write the same part file).
    if (!thumbMaking.has(target)) thumbMaking.set(target, makeThumb(original.target, target, ffmpegPath).finally(() => thumbMaking.delete(target)));
    await thumbMaking.get(target);
  }
  const info = await fs.stat(target);
  return { target, size: info.size, mime: "image/jpeg" };
}

/** Reads the Krea prompts once in the background so the first visit to the screen is not slow (a cold read of ~1900 PNGs takes ~30 s). Called by the real server only. */
export const warmUp = () => listSource("df").catch(() => {});
