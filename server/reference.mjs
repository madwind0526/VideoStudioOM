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
// Own pictures have no catalog flags, so folder names carry them: "성인" (adult pose or costume) and the two-person folders.
const ADULT = /(^|\/)(성인|adult)\//i;
const DUO = /(^|\/)(couple|two-people|커플|2인)\//i;
// Listed costumes of these categories count as adult as well.
const ADULT_COSTUME = /^(란제리|섹시)$/;

// A pose picture may name its camera angle at the end ("wave_front", "wave_34", "wave_side"); "..._depth" is the depth map of that view
// and "..._line" its line drawing.
const VIEWS = { front: "front", diag: "diag", "34": "diag", "3-4": "diag", side: "side", high: "high", low: "low" };

/** The user's own pose pictures grouped by name: one item with all its angles and their depth maps. */
export function groupPoses(rels) {
  const groups = new Map();
  for (const rel of rels) {
    let stem = rel.replace(PICTURE, "");
    const extra = /[ _-](depth|line)$/i.exec(stem);
    if (extra) stem = stem.slice(0, extra.index);
    const angle = /[ _-](front|diag|34|3-4|side|high|low)$/i.exec(stem);
    const view = angle ? VIEWS[angle[1].toLowerCase()] : "front";
    const key = angle ? stem.slice(0, angle.index) : stem;
    const views = groups.get(key) ?? {};
    views[view] = { ...views[view], [extra ? extra[1].toLowerCase() : "file"]: rel };
    groups.set(key, views);
  }
  // A line drawing or depth map without its picture stands as the picture itself.
  return [...groups].map(([key, views]) => ({ key, angles: Object.fromEntries(Object.entries(views).map(([view, { file, line, depth }]) => [view, { file: file ?? line ?? depth, depth: depth ?? null, ...(line ? { line } : {}) }])) }));
}

/** The user's own pictures of one kind. The first two sub-folders are the category, a .txt beside a picture is its English description. */
async function ownItems(root, kind) {
  const base = `my/${kind}`;
  await fs.mkdir(path.join(root, base), { recursive: true }).catch(() => {});
  const entries = await fs.readdir(path.join(root, base), { recursive: true, withFileTypes: true }).catch(() => []);
  const rels = entries.filter((entry) => entry.isFile() && PICTURE.test(entry.name)).map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/"));
  rels.sort((x, y) => x.localeCompare(y, "ko"));
  // A costume's back view ("name_back") stays in the folder but is not listed beside its front.
  const stems = new Set(rels.map((rel) => rel.replace(PICTURE, "")));
  const listed = kind === "costume" ? rels.filter((rel) => !/_back$/i.test(rel.replace(PICTURE, "")) || !stems.has(rel.replace(PICTURE, "").slice(0, -5))) : rels;
  const groups = kind === "pose" ? groupPoses(rels) : listed.map((rel) => ({ key: rel.replace(PICTURE, ""), file: rel }));
  return Promise.all(
    groups.map(async ({ key, file, angles }) => {
      // The id follows the front (or first) picture, so a single picture keeps the id it always had.
      const rel = file ?? (angles.front ?? Object.values(angles)[0]).file;
      const inside = rel.slice(base.length + 1);
      const sub = inside.split("/").slice(0, -1).slice(0, 2).join(" · ");
      const plain = path.basename(angles ? key : rel.replace(PICTURE, ""));
      const read = (stem) => fs.readFile(path.join(root, `${stem}.txt`), "utf8").catch(() => "");
      const words = ((await read(key)) || (await read(rel.replace(PICTURE, "")))).trim().slice(0, 1000);
      const school = kind !== "pose" && SCHOOL.test(`${inside} ${words}`);
      const flags = { ...(ADULT.test(inside) ? { adult: true } : {}), ...(angles && DUO.test(inside) ? { duo: true } : {}) };
      const item = { ...flags, id: `my_${createHash("sha1").update(rel).digest("hex").slice(0, 12)}`, name: school && !plain.startsWith("교복풍") ? `교복풍 ${plain}` : plain, category: sub ? `내 자료 · ${sub}` : "내 자료", keywords: words };
      if (angles) return { ...item, en: words, angles };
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
      } else if (await present(item.file)) kept.push({ ...item, ...(item.id.startsWith("charadb-") ? { drawn: true } : {}), ...(kind === "costume" && ADULT_COSTUME.test(item.category) ? { adult: true } : {}) });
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
