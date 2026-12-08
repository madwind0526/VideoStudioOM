// The trash: whatever the screens "delete" (pictures, clips and sounds of a project, files of the DataBase shelves, whole projects) is moved
// here first, listed on the screen, and only erased for good when the trash is emptied. Every entry remembers where the file came from,
// so it goes back to its own place. New entries are kept in <data>/trash.json; folders that older versions already set aside
// (projects/.trash/<project>-<time>, <shelf>/_deleted/<day>/<file>) are found by looking at those folders and listed too.
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { createMutex, writeFileAtomic } from "./fs-util.mjs";
import { HttpError } from "./http.mjs";

const KINDS = [
  ["image", /\.(png|jpe?g|webp|gif)$/i],
  ["video", /\.(mp4|webm|mov|mkv|avi|m4v)$/i],
  ["audio", /\.(wav|mp3|flac|ogg)$/i],
];
export const kindOfFile = (file) => KINDS.find(([, pattern]) => pattern.test(file))?.[0] ?? "file";

const exists = (target) => fs.stat(target).then(() => true, () => false);

/** Moves a file or folder; across drives (rename is refused there) it is copied and the original removed. */
export async function moveEntry(from, to) {
  await fs.mkdir(path.dirname(to), { recursive: true });
  try {
    await fs.rename(from, to);
  } catch (error) {
    if (error.code !== "EXDEV") throw error;
    await fs.cp(from, to, { recursive: true, errorOnExist: true });
    await fs.rm(from, { recursive: true, force: true });
  }
}

/** The name a restored file gets when its place is taken: "a.png" -> "a (복원).png", "a (복원 2).png" ... */
async function freeName(target) {
  if (!(await exists(target))) return target;
  const { dir, name, ext } = path.parse(target);
  for (let n = 1; ; n += 1) {
    const candidate = path.join(dir, `${name} (복원${n > 1 ? ` ${n}` : ""})${ext}`);
    if (!(await exists(candidate))) return candidate;
  }
}

const idOf = (trashPath) => createHash("sha1").update(trashPath.toLowerCase()).digest("hex").slice(0, 12);
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/**
 * `file` is the index (trash.json); `getProjectsRoot()` the projects folder; `shelfRoots()` the folders of the DataBase shelves
 * (each may hold a `_deleted` folder).
 */
export function createTrash({ file, getProjectsRoot, shelfRoots = () => [] }) {
  const mutex = createMutex();
  let entries = null;

  async function load() {
    if (entries) return entries;
    try {
      const saved = JSON.parse(await fs.readFile(file, "utf8"));
      entries = Array.isArray(saved) ? saved : [];
    } catch {
      entries = [];
    }
    return entries;
  }
  const save = async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await writeFileAtomic(file, `${JSON.stringify(entries, null, 2)}\n`);
  };

  /** Entries whose file is gone are dropped; folders set aside by older versions are added. */
  async function reconcile() {
    await load();
    const before = entries.length;
    const present = [];
    for (const entry of entries) if (await exists(entry.trashPath)) present.push(entry);
    entries = present;
    const known = (trashPath) => entries.some((entry) => samePath(entry.trashPath, trashPath));
    let added = false;

    const root = await getProjectsRoot().catch(() => null);
    if (root) {
      const names = await fs.readdir(path.join(root, ".trash"), { withFileTypes: true }).catch(() => []);
      for (const dirent of names) {
        if (!dirent.isDirectory() || dirent.name === "_media") continue;
        const trashPath = path.join(root, ".trash", dirent.name);
        if (known(trashPath)) continue;
        const id = dirent.name.replace(/-[0-9a-z]{5,9}$/, "");
        const info = await fs.stat(trashPath);
        entries.push({ id: idOf(trashPath), kind: "project", label: id, originalPath: path.join(root, id), trashPath, deletedAt: info.mtimeMs, size: null, restore: { type: "project", project: id } });
        added = true;
      }
    }
    for (const shelf of shelfRoots()) {
      const days = await fs.readdir(path.join(shelf, "_deleted"), { withFileTypes: true }).catch(() => []);
      for (const day of days) {
        if (!day.isDirectory()) continue;
        for (const name of await fs.readdir(path.join(shelf, "_deleted", day.name)).catch(() => [])) {
          const trashPath = path.join(shelf, "_deleted", day.name, name);
          const info = await fs.stat(trashPath);
          if (!info.isFile() || known(trashPath)) continue;
          entries.push({ id: idOf(trashPath), kind: kindOfFile(name), label: `${path.basename(shelf)} · ${day.name}/${name}`, originalPath: path.join(shelf, day.name, name), trashPath, deletedAt: info.mtimeMs, size: info.size, restore: null });
          added = true;
        }
      }
    }
    if (added || entries.length !== before) await save();
    return entries;
  }

  const publicEntry = (entry) => ({ id: entry.id, kind: entry.kind, label: entry.label, name: path.basename(entry.originalPath), originalPath: entry.originalPath, deletedAt: entry.deletedAt, size: entry.size });
  const find = (id) => {
    const entry = entries.find((item) => item.id === id);
    if (!entry) throw new HttpError(404, "휴지통에 없는 항목입니다.");
    return entry;
  };

  return {
    /**
     * Moves `originalPath` into the trash: to `trashPath`, or into `<trashDir>/<new id>/`. `restore` is kept for the one who puts it back
     * ({ type: "project-media", project, rel, record }). Returns the entry.
     */
    moveIn: ({ originalPath, trashPath, trashDir, label, restore = null }) =>
      mutex("trash", async () => {
        await reconcile();
        const info = await fs.stat(originalPath);
        const id = randomBytes(6).toString("hex");
        let target = trashPath ?? path.join(trashDir, id, path.basename(originalPath));
        if (await exists(target)) target = path.join(path.dirname(target), `${path.parse(target).name}.${id}${path.extname(target)}`);
        await moveEntry(originalPath, target);
        const entry = { id, kind: info.isDirectory() ? "project" : kindOfFile(originalPath), label, originalPath, trashPath: target, deletedAt: Date.now(), size: info.isFile() ? info.size : null, restore };
        entries.push(entry);
        await save();
        return entry;
      }),

    list: () =>
      mutex("trash", async () => {
        await reconcile();
        return [...entries].sort((a, b) => b.deletedAt - a.deletedAt).map(publicEntry);
      }),

    /**
     * Puts entries back where they came from (a taken place gives "name (복원).ext"; a project must not exist already).
     * `afterRestore(entry, restoredPath)` runs for each file that is back (the project store gets its record back there).
     * Projects come first, so their files can follow. Returns { restored, failed: [{ id, error }] }.
     */
    restore: (ids, { afterRestore, projectExists } = {}) =>
      mutex("trash", async () => {
        await reconcile();
        const chosen = (ids === "all" ? entries : ids.map(find)).slice().sort((a, b) => (b.kind === "project") - (a.kind === "project"));
        const restored = [];
        const failed = [];
        for (const entry of chosen) {
          try {
            if (entry.kind === "project") {
              if (await exists(entry.originalPath)) throw new HttpError(409, `같은 이름의 프로젝트(${path.basename(entry.originalPath)})가 이미 있습니다.`);
              await moveEntry(entry.trashPath, entry.originalPath);
            } else {
              if (entry.restore?.type === "project-media" && projectExists && !(await projectExists(entry.restore.project))) throw new HttpError(409, `프로젝트(${entry.restore.project})가 없습니다. 프로젝트를 먼저 복원하세요.`);
              const target = await freeName(entry.originalPath);
              await moveEntry(entry.trashPath, target);
              await afterRestore?.(entry, target);
              await fs.rmdir(path.dirname(entry.trashPath)).catch(() => undefined);
            }
            entries = entries.filter((item) => item !== entry);
            restored.push(entry.id);
          } catch (error) {
            failed.push({ id: entry.id, error: error instanceof Error ? error.message : String(error) });
          }
        }
        await save();
        return { restored, failed };
      }),

    /** Erases entries for good (`"all"` empties the trash). */
    purge: (ids) =>
      mutex("trash", async () => {
        await reconcile();
        const chosen = ids === "all" ? [...entries] : ids.map(find);
        for (const entry of chosen) {
          await fs.rm(entry.trashPath, { recursive: true, force: true });
          // The folder of a project file's own id (".trash/_media/<id>") goes with it.
          if (entry.restore?.type === "project-media") await fs.rmdir(path.dirname(entry.trashPath)).catch(() => undefined);
          entries = entries.filter((item) => item !== entry);
        }
        await save();
        return { purged: chosen.length };
      }),

    /** The file of an entry (for the thumbnail and the preview), or null when it is a project. */
    fileOf: (id) =>
      mutex("trash", async () => {
        await load();
        const entry = find(id);
        if (entry.kind === "project") return null;
        const info = await fs.stat(entry.trashPath).catch(() => null);
        if (!info?.isFile()) throw new HttpError(404, "파일을 찾을 수 없습니다.");
        return { entry, target: entry.trashPath, size: info.size, mtimeMs: info.mtimeMs };
      }),
  };
}
