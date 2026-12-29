// The reference pictures (pose, costume, portrait, character card): those listed in <INPUT>/Reference/catalog.json by
// scripts/import-pose-gallery.mjs plus the user's own, found in <INPUT>/Reference/my/<kind>/ on every read; and what the board screen needs from them: a copy inside the image library project (job inputs must lie in the project).
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { SOURCES, sourceFile } from "./database.mjs";
import { HttpError } from "./http.mjs";
import { resolveInside } from "./paths.mjs";

const KINDS = ["pose", "costume", "portrait", "character"];
const PICTURE = /\.(png|jpe?g|webp)$/i;
// Named as school style, so the board keeps these away from photo shoot and couple poses.
const SCHOOL = /교복|school|serafuku|gym uniform|gakuran/i;
// A picture under a folder of this name is a drawing: the board asks whether to make its clothes real or keep them drawn.
const DRAWN = /(^|\/)(애니|anime)[^/]*\//i;

/** The user's own pictures of one kind. The first sub-folder is the category, a .txt beside a picture is its English description. */
async function ownItems(root, kind) {
  const base = `my/${kind}`;
  await fs.mkdir(path.join(root, base), { recursive: true }).catch(() => {});
  const entries = await fs.readdir(path.join(root, base), { recursive: true, withFileTypes: true }).catch(() => []);
  const rels = entries.filter((entry) => entry.isFile() && PICTURE.test(entry.name)).map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/"));
  return Promise.all(
    rels.sort((a, b) => a.localeCompare(b, "ko")).map(async (rel) => {
      const inside = rel.slice(base.length + 1);
      const sub = inside.includes("/") ? inside.split("/")[0] : "";
      const plain = path.basename(rel).replace(PICTURE, "");
      const words = (await fs.readFile(path.join(root, rel.replace(PICTURE, ".txt")), "utf8").catch(() => "")).trim().slice(0, 1000);
      const school = kind !== "pose" && SCHOOL.test(`${inside} ${words}`);
      const item = { id: `my_${createHash("sha1").update(rel).digest("hex").slice(0, 12)}`, name: school ? `교복풍 ${plain}` : plain, category: sub ? `내 자료 · ${sub}` : "내 자료", keywords: words };
      if (kind === "pose") return { ...item, en: words, angles: { front: { file: rel, depth: null } } };
      return { ...item, file: rel, ...(kind === "portrait" ? { en: words } : {}), ...(kind === "character" ? { outfit: words } : {}), ...(DRAWN.test(inside) ? { drawn: true } : {}) };
    }),
  );
}

export async function catalog(root = SOURCES.ref.root) {
  const text = await fs.readFile(path.join(root, "catalog.json"), "utf8").catch(() => null);
  const listed = text ? JSON.parse(text) : {};
  // Listed pictures that were deleted since are left out. Each folder is read once, not every file asked for.
  const folders = new Map();
  const present = async (rel) => {
    const dir = path.dirname(rel);
    if (!folders.has(dir)) folders.set(dir, fs.readdir(path.join(root, dir)).then((names) => new Set(names), () => new Set()));
    return (await folders.get(dir)).has(path.basename(rel));
  };
  const result = { myFolder: path.join(root, "my") };
  for (const kind of KINDS) {
    const kept = [];
    for (const item of listed[kind] ?? []) {
      if (item.angles) {
        const angles = {};
        for (const [angle, view] of Object.entries(item.angles)) {
          if (await present(view.file)) angles[angle] = { file: view.file, depth: view.depth && (await present(view.depth)) ? view.depth : null };
        }
        if (Object.keys(angles).length) kept.push({ ...item, angles });
      } else if (await present(item.file)) kept.push(item.id.startsWith("charadb-") ? { ...item, drawn: true } : item);
    }
    result[kind] = [...(await ownItems(root, kind)), ...kept];
  }
  return result;
}

/** Copies a reference picture to assets/refs of the project (again only if it was replaced since) and returns the project path. */
export async function useReference(projectDir, rel) {
  if (typeof rel !== "string") throw new HttpError(400, "참조 그림의 경로가 필요합니다.");
  const { target } = await sourceFile("ref", rel);
  const made = `assets/refs/${rel.replace(/[\\/]+/g, "-")}`;
  const to = await resolveInside(projectDir, made);
  const had = await fs.stat(to).catch(() => null);
  if (!had || had.mtimeMs < (await fs.stat(target)).mtimeMs) {
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.copyFile(target, to);
  }
  return made;
}

/** Which of the board pictures exist already: the names among `names` that are files in assets/images. */
export async function madeBoards(projectDir, names) {
  if (!Array.isArray(names) || names.length > 200 || names.some((name) => typeof name !== "string" || !/^board-[a-z0-9]+\.png$/.test(name))) throw new HttpError(400, "이름 목록이 올바르지 않습니다.");
  const found = await Promise.all(names.map((name) => fs.stat(path.join(projectDir, "assets", "images", name)).then(() => name, () => null)));
  return found.filter(Boolean);
}
