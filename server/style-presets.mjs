// Presets of the image menu: <data>/prompts/<set>-presets.json for the sets "style" (art styles), "light", "camera" and "edit"
// (expressions, hairstyles, hair colours, told apart by "kind"), each [{ id, category, name, prompt }], with thumbnails
// <set>-thumbs/<id>.jpg made by scripts/preset-thumbs.mjs. All local data, not part of the repository.
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const ID = /^[a-z0-9-]{1,40}$/;

export const thumbPath = (dir, id) => (ID.test(id) ? path.join(dir, `${id}.jpg`) : null);

export async function readStylePresets(file, thumbDir) {
  let list;
  try {
    list = JSON.parse((await readFile(file, "utf8")).replace(/^﻿/, ""));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const items = (Array.isArray(list) ? list : []).filter((item) => ID.test(item?.id ?? "") && item.name && item.prompt);
  return Promise.all(
    items.map(async ({ id, kind, category, name, prompt }) => ({ id, ...(kind ? { kind } : {}), category: category || "기타", name, prompt, thumb: await stat(thumbPath(thumbDir, id)).then((info) => Math.round(info.mtimeMs), () => 0) })),
  );
}
