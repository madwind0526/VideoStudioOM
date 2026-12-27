import { copyFile, mkdir, readFile, rename, stat, utimes } from "node:fs/promises";
import path from "node:path";

import { writeFileAtomic } from "./fs-util.mjs";
import { HttpError } from "./http.mjs";
import { resolveInside } from "./paths.mjs";

export const VERSIONS_FILE = "studio/versions.json";
const LOG_LIMIT = 100;

const emptyEntry = () => ({ selected: null, versions: [], log: [], draft: null });
const keyOf = (rel) => String(rel).replace(/\\/g, "/");

/** Every file's versions, by project path of the file that is shown (the "main" file). */
export async function readVersions(dir) {
  try {
    const data = JSON.parse(await readFile(path.join(dir, VERSIONS_FILE), "utf8"));
    return data !== null && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

/**
 * Versions of generated files. The file at its normal path (assets/images/x.png) is always the chosen one; the others
 * live in assets/versions/ and are never deleted. Choosing a version swaps the two files, so a choice can be undone later.
 * `readAssets`/`updateAssets` give access to studio/assets.json (how each file was made); `mutex` serialises writes.
 */
/** Files that sit next to a clip and belong to it: the saved motion of a clip (see h3_reference_video). */
const SIDECARS = [".latent", ".latent-lo"];
const withoutExt = (file) => file.slice(0, file.length - path.extname(file).length);
const moveIfThere = (from, to) => rename(from, to).catch((error) => (error?.code === "ENOENT" ? undefined : Promise.reject(error)));

export function createVersionStore({ projectDir, mutex, readAssets, updateAssets, checkAssetPath }) {
  async function locked(id, work) {
    const dir = await projectDir(id);
    const manifest = await resolveInside(dir, VERSIONS_FILE);
    return mutex(manifest, () => work(dir, manifest));
  }

  const save = (manifest, all) => writeFileAtomic(manifest, `${JSON.stringify(all, null, 2)}\n`);

  /** The first time a file gets a second version, the file as it is now becomes version 1. */
  async function withBase(dir, all, main) {
    const entry = all[main] ?? emptyEntry();
    if (entry.versions.length === 0) {
      const info = await stat(path.join(dir, main)).catch(() => null);
      if (!info?.isFile()) throw new HttpError(404, "파일을 찾을 수 없습니다.");
      entry.versions.push({ id: "v1", file: main, record: (await readAssets(dir))[main] ?? null, createdAt: info.mtimeMs });
      entry.selected = "v1";
    }
    all[main] = entry;
    return entry;
  }

  const note = (entry, item) => {
    entry.log.push({ at: Date.now(), ...item });
    if (entry.log.length > LOG_LIMIT) entry.log.splice(0, entry.log.length - LOG_LIMIT);
  };

  /** Makes `chosen` the file at `main` (the shown one goes to assets/versions); `entry` is changed, the caller saves it. */
  async function swapIn(dir, entry, main, chosen) {
    const current = entry.versions.find((item) => item.id === entry.selected);
    if (current === chosen) return;
    const ext = path.extname(main);
    const archive = `assets/versions/${path.basename(main, ext)}-${current.id}-${Date.now().toString(36)}${ext}`;
    await mkdir(path.join(dir, "assets", "versions"), { recursive: true });
    const [mainPath, archivePath, chosenPath] = await Promise.all([main, archive, chosen.file].map((rel_) => resolveInside(dir, rel_)));
    await rename(mainPath, archivePath);
    await rename(chosenPath, mainPath);
    // The saved motion (<clip>.latent and .latent-lo, see h3_reference_video) belongs to the clip file: it moves with it, or the clip after this one
    // would find nothing next to the file it continues from and quietly fall back to the single last picture.
    for (const suffix of SIDECARS) {
      await moveIfThere(withoutExt(mainPath) + suffix, withoutExt(archivePath) + suffix);
      await moveIfThere(withoutExt(chosenPath) + suffix, withoutExt(mainPath) + suffix);
    }
    await updateAssets(dir, (records) => {
      delete records[chosen.file];
      if (current.record) records[archive] = current.record;
      if (chosen.record) records[main] = chosen.record;
      else delete records[main];
    });
    current.file = archive;
    chosen.file = main;
    entry.selected = chosen.id;
    // The prompt box shows the chosen version's own prompt again.
    entry.draft = null;
    note(entry, { type: "selected", version: chosen.id });
  }

  return {
    async versionsOf(id, rel) {
      checkAssetPath(rel);
      return (await readVersions(await projectDir(id)))[keyOf(rel)] ?? emptyEntry();
    },

    /** Keeps an edited prompt (and lyrics) of a file without making anything. */
    async saveDraft(id, rel, { prompt, lyrics }) {
      checkAssetPath(rel);
      if (typeof prompt !== "string" || prompt.length > 7000 || (lyrics !== undefined && (typeof lyrics !== "string" || lyrics.length > 4000))) {
        throw new HttpError(400, "프롬프트는 7000자 이하의 글이어야 합니다.");
      }
      const main = keyOf(rel);
      return locked(id, async (dir, manifest) => {
        const all = await readVersions(dir);
        const entry = all[main] ?? emptyEntry();
        entry.draft = { prompt, ...(lyrics === undefined ? {} : { lyrics }) };
        note(entry, { type: "saved", prompt, ...(lyrics === undefined ? {} : { lyrics }) });
        all[main] = entry;
        await save(manifest, all);
        return entry;
      });
    },

    /** Called when a job made a new file for `rel`: it becomes another version and is the shown one (the file before it is kept as a version). */
    async addVersion(id, rel, { file, record }) {
      checkAssetPath(rel);
      checkAssetPath(file);
      const main = keyOf(rel);
      return locked(id, async (dir, manifest) => {
        if (!(await stat(path.join(dir, file)).catch(() => null))?.isFile()) throw new HttpError(404, "새로 만든 파일을 찾을 수 없습니다.");
        const all = await readVersions(dir);
        const entry = await withBase(dir, all, main);
        const next = `v${Math.max(...entry.versions.map((item) => Number(item.id.slice(1)))) + 1}`;
        const made = { id: next, file: keyOf(file), record: record ?? null, createdAt: Date.now() };
        entry.versions.push(made);
        note(entry, { type: "remade", version: next, prompt: record?.prompt, ...(record?.lyrics ? { lyrics: record.lyrics } : {}) });
        // The newest one is the shown one; the older ones stay as versions to go back to.
        await swapIn(dir, entry, main, made);
        await save(manifest, all);
        return entry;
      });
    },

    /**
     * Puts the first/last pictures of the scenes where the scene list now wants them (the names follow the clip numbers).
     * `moves` are [{ from, to, copy? }]: `to` gets a copy of `from` (with `copy: true` the source is left alone) (same time stamp, so clips are not marked out of date); `from` null only
     * empties the spot, `to` null only puts `from` aside; from === to stays untouched. Whatever stood at a spot is put into
     * assets/versions first, so nothing is deleted. `clips` are [{ clip, first, last }]: the pictures the made clips are recorded with.
     * shortcut: the version history of a picture that is put aside is dropped (its files stay), when it matters keep the entry under the archive name.
     */
    async arrange(id, { moves, clips = [] }) {
      const picture = /^assets\/images\/[\p{L}\p{N}._-]+\.png$/u;
      const bad = (rel) => rel !== null && !(typeof rel === "string" && picture.test(rel));
      if (!Array.isArray(moves) || moves.length > 400 || moves.some((move) => bad(move?.from) || bad(move?.to))) throw new HttpError(400, "옮길 그림 목록이 올바르지 않습니다.");
      if (!Array.isArray(clips) || clips.length > 200 || clips.some((item) => !/^assets\/video\/[\p{L}\p{N}._-]+\.mp4$/u.test(item?.clip) || bad(item.first) || bad(item.last))) throw new HttpError(400, "영상 기록 목록이 올바르지 않습니다.");
      return locked(id, async (dir, manifest) => {
        const keep = new Set(moves.filter((move) => move.from && move.from === move.to).map((move) => move.to));
        // A move with `copy: true` only copies: its source stays where it is (a reference picture put on a slot must not disappear).
        const spots = [...new Set(moves.flatMap((move) => [move.copy === true ? null : move.from, move.to]).filter((rel) => rel && !keep.has(rel)))];
        const stamp = Date.now().toString(36);
        const aside = new Map();
        await mkdir(path.join(dir, "assets", "versions"), { recursive: true });
        for (const rel of spots) {
          const file = await resolveInside(dir, rel);
          if (!(await stat(file).catch(() => null))?.isFile()) continue;
          const archive = `assets/versions/${path.basename(rel, ".png")}-moved-${stamp}.png`;
          await rename(file, await resolveInside(dir, archive));
          aside.set(rel, archive);
        }
        const copied = [];
        for (const { from, to } of moves) {
          if (!from || !to || keep.has(to)) continue;
          const source = await resolveInside(dir, aside.get(from) ?? from);
          const info = await stat(source).catch(() => null);
          if (!info?.isFile()) continue;
          const target = await resolveInside(dir, to);
          await copyFile(source, target);
          await utimes(target, info.atime, info.mtime);
          copied.push({ from, to });
        }
        await updateAssets(dir, (records) => {
          const before = { ...records };
          for (const [rel, archive] of aside) {
            delete records[rel];
            if (before[rel]) records[archive] = before[rel];
          }
          for (const { from, to } of copied) if (before[from]) records[to] = before[from];
          for (const item of clips) if (records[item.clip]?.first !== undefined) records[item.clip] = { ...records[item.clip], first: item.first, last: item.last };
        });
        const all = await readVersions(dir);
        const entries = {};
        for (const rel of aside.keys()) {
          if (all[rel]) entries[rel] = all[rel];
          delete all[rel];
        }
        for (const { from, to } of copied) {
          const entry = entries[from];
          if (!entry || all[to]) continue;
          for (const version of entry.versions) if (version.file === from) version.file = to;
          all[to] = entry;
        }
        await save(manifest, all);
        return { copied: copied.length, aside: aside.size };
      });
    },

    /** Makes a version the shown one: the files of the two versions trade places (nothing is deleted). */
    async selectVersion(id, rel, versionId) {
      checkAssetPath(rel);
      const main = keyOf(rel);
      return locked(id, async (dir, manifest) => {
        const all = await readVersions(dir);
        const entry = all[main];
        const chosen = entry?.versions.find((item) => item.id === versionId);
        if (!chosen) throw new HttpError(404, "그 버전을 찾을 수 없습니다.");
        await swapIn(dir, entry, main, chosen);
        await save(manifest, all);
        return entry;
      });
    },
  };
}
