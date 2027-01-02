// Styles of the image menu: the settings used to make a picture (model, advanced values with the seed, size, LoRAs, upscale, count and the
// wildcard template), kept under a name so they can be used again. Saved whole in data/image-styles.json.
import { readFile } from "node:fs/promises";

import { writeFileAtomic } from "./fs-util.mjs";
import { HttpError } from "./http.mjs";

const MAX_STYLES = 200;
const MAX_NAME = 40;
const KINDS = ["t2i", "i2i", "r2i"];

const text = (value, max) => (typeof value === "string" ? value.slice(0, max) : "");
const number = (value, fallback) => (Number.isFinite(Number(value)) && value !== "" && value !== null ? Number(value) : fallback);

/** Only the known settings are kept, each checked for its type; anything else in the input is dropped. */
export function checkSettings(input) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) throw new HttpError(400, "스타일의 설정이 올바르지 않습니다.");
  const values = {};
  for (const [key, value] of Object.entries(input.values && typeof input.values === "object" ? input.values : {}).slice(0, 30)) {
    if (/^[a-z_]{1,30}$/.test(key) && (typeof value === "number" ? Number.isFinite(value) : typeof value === "string" && value.length <= 100)) values[key] = value;
  }
  const loras = (Array.isArray(input.loras) ? input.loras : []).slice(0, 10).filter((lora) => typeof lora?.name === "string" && lora.name.trim()).map((lora) => ({ name: text(lora.name, 300), strength: number(lora.strength, 1) }));
  const out = { kind: KINDS.includes(input.kind) ? input.kind : "t2i", model: text(input.model, 60), values, loras };
  // The rest is only kept when the style has it (a style made from a picture knows no size, upscale, count or template).
  if (input.size && typeof input.size === "object") {
    const size = input.size;
    const generate = Array.isArray(size.custom?.generate) ? size.custom.generate.slice(0, 2).map((item) => number(item, 1024)) : [1024, 1024];
    out.size = { megapixels: number(size.megapixels, 1), aspect: text(size.aspect, 20), orientation: size.orientation === "portrait" ? "portrait" : "landscape", custom: { generate } };
  }
  if (input.upscale && typeof input.upscale === "object") {
    out.upscale = { scale: number(input.upscale.scale, 2), ...(typeof input.upscale.workflow === "string" ? { workflow: text(input.upscale.workflow, 40) } : {}), ...(typeof input.upscale.model === "string" ? { model: text(input.upscale.model, 200) } : {}) };
  } else if (input.upscale === null) out.upscale = null;
  if (input.count !== undefined) out.count = text(String(input.count), 3) || "4";
  if (typeof input.template === "string") out.template = text(input.template, 3000);
  // The art style phrase that is put in front of the description.
  if (typeof input.prompt === "string" && input.prompt.trim()) out.prompt = text(input.prompt.trim(), 1000);
  return out;
}

/** The list from the screen or a file: [{ id?, name, settings }]; an entry without an id gets one, ids and names must not repeat. */
export function checkStyles(input) {
  if (!Array.isArray(input)) throw new HttpError(400, "스타일은 목록이어야 합니다.");
  if (input.length > MAX_STYLES) throw new HttpError(400, `스타일은 ${MAX_STYLES}개 이하여야 합니다.`);
  const ids = new Set();
  const names = new Set();
  return input.map((item, index) => {
    const name = typeof item?.name === "string" ? item.name.trim() : "";
    if (!name || name.length > MAX_NAME) throw new HttpError(400, `${index + 1}번째 스타일의 이름은 1~${MAX_NAME}자여야 합니다.`);
    if (names.has(name)) throw new HttpError(400, `스타일 이름이 겹칩니다: ${name}`);
    names.add(name);
    let id = typeof item.id === "string" && /^[a-z0-9_-]{1,40}$/.test(item.id) ? item.id : "";
    if (!id) id = `s${Date.now().toString(36)}${index}`;
    if (ids.has(id)) throw new HttpError(400, `스타일 id가 겹칩니다: ${id}`);
    ids.add(id);
    return { id, name, savedAt: Number.isFinite(item.savedAt) ? item.savedAt : Date.now(), settings: checkSettings(item.settings) };
  });
}

export async function readStyles(file) {
  try {
    return checkStyles(JSON.parse((await readFile(file, "utf8")).replace(/^﻿/, "")));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw new HttpError(500, `스타일 파일을 읽지 못했습니다: ${error.message}`);
  }
}

export async function writeStyles(file, input) {
  const styles = checkStyles(input);
  await writeFileAtomic(file, `${JSON.stringify(styles, null, 2)}\n`);
  return styles;
}
