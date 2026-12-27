// Favorite phrases: the text of a phrase is its key, so a favorite shows in the pool, in the wildcard copy of it and in the collected prompts alike.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

export const favoriteKey = (text) => String(text).replace(/\s+/g, " ").trim();

/** The favorite texts as a Set (empty when the file does not exist yet). */
export async function readFavorites(file) {
  try {
    const data = JSON.parse(await readFile(file, "utf8"));
    return new Set((Array.isArray(data.texts) ? data.texts : []).filter((item) => typeof item === "string").map(favoriteKey));
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return new Set();
    throw error;
  }
}

/** Marks or unmarks one text; returns the whole list. */
export async function setFavorite(file, text, on) {
  const key = favoriteKey(text);
  if (!key) return [...(await readFavorites(file))];
  const set = await readFavorites(file);
  if (on) set.add(key);
  else set.delete(key);
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await writeFile(temp, JSON.stringify({ texts: [...set] }, null, 1));
  await rename(temp, file);
  return [...set];
}
