import { copyFile, mkdir, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";

import { deepMerge, sanitizeSettings, validateSettings } from "../shared/settings.mjs";
import { createMutex, writeFileAtomic } from "./fs-util.mjs";
import { HttpError } from "./http.mjs";
import { createVersionStore, readVersions } from "./versions.mjs";
import { isValidProjectId, resolveInside } from "./paths.mjs";

// Only these folders are written by the GUI; project.json, checkpoints and renders stay untouched.
const WRITABLE_DIRS = new Set(["studio", "artifacts", "assets"]);
const WRITE_EXTENSIONS = new Set([".json", ".md", ".txt"]);
const READ_EXTENSIONS = new Set([".json", ".md", ".txt", ".jsonl", ".log", ".srt"]);
const IMAGE_PATTERN = /\.(png|jpe?g|webp|gif)$/i;
const MEDIA_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
};
const MAX_TEXT_BYTES = 5 * 1024 * 1024;
const ASSETS_FILE = "studio/assets.json";
const PROJECT_SETTINGS_FILE = "studio/settings.json";

const exists = (target) => stat(target).then(() => true, () => false);

function slugify(title) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/, "");
  return slug || `project-${Date.now().toString(36)}`;
}

function unsetPath(object, dotted) {
  const keys = dotted.split(".");
  const trail = [];
  let node = object;
  for (const key of keys.slice(0, -1)) {
    if (node === null || typeof node !== "object" || !Object.hasOwn(node, key)) return;
    trail.push([node, key]);
    node = node[key];
  }
  delete node[keys.at(-1)];
  // Drop objects emptied by the removal so the file only holds real overrides.
  for (const [parent, key] of trail.reverse()) {
    if (Object.keys(parent[key]).length === 0) delete parent[key];
  }
}

/** Projects live as folders under the projects directory (`getRoot()`, `projects/` in the app folder by default). */
export function createProjectStore({ getRoot, probeDuration = async () => null }) {
  const mutex = createMutex();

  async function projectDir(id) {
    if (!isValidProjectId(id)) throw new HttpError(400, "프로젝트 이름이 올바르지 않습니다.");
    const root = await getRoot();
    const dir = await resolveInside(root, id).catch((error) => {
      if (error.code === "ENOENT") throw new HttpError(404, "프로젝트를 찾을 수 없습니다.");
      throw error;
    });
    const info = await stat(dir).catch(() => null);
    if (!info?.isDirectory()) throw new HttpError(404, "프로젝트를 찾을 수 없습니다.");
    return dir;
  }

  async function summarize(dir, id) {
    let title = id;
    try {
      const marker = JSON.parse(await readFile(path.join(dir, "project.json"), "utf8"));
      if (typeof marker.title === "string" && marker.title) title = marker.title;
    } catch {
      // Older projects have no project.json; the folder name is the title.
    }
    // A title set in the app (studio/meta.json) wins over the one in OpenMontage's project.json.
    const metaTitle = (await readMeta(dir)).title;
    if (typeof metaTitle === "string" && metaTitle) title = metaTitle;
    const info = await stat(dir);
    const imagesDir = path.join(dir, "assets", "images");
    const images = await readdir(imagesDir).catch(() => []);
    const video = await bestVideo(dir);
    // The card picture: the one the user chose (a picture, or the first scene of a chosen video), else the first scene of the video (the
    // result), else the first picture of the project (an input picture must not stand in for a project that has a video).
    const cover = (await readMeta(dir)).cover;
    const chosen = typeof cover === "string" && (await exists(path.join(dir, cover))) ? cover : null;
    const first = images.filter((name) => IMAGE_PATTERN.test(name)).sort()[0];
    const poster = chosen ? (IMAGE_PATTERN.test(chosen) ? chosen : null) : video ? null : first ? `assets/images/${first}` : null;
    return {
      id,
      title,
      updatedAt: info.mtimeMs,
      hasFinal: await exists(path.join(dir, "renders", "final.mp4")),
      video,
      poster,
      cover: chosen,
      posterVideo: chosen && !IMAGE_PATTERN.test(chosen) ? chosen : null,
      stages: await stagesOf(dir, images.some((name) => IMAGE_PATTERN.test(name))),
      description: await describe(dir),
      favorite: (await readMeta(dir)).favorite === true,
      durationSeconds: (await exists(path.join(dir, "renders", "final.mp4"))) ? await probeDuration(path.join(dir, "renders", "final.mp4")) : null,
    };
  }

  /** One line for the card: the first line of the topic, else of the synopsis. */
  async function describe(dir) {
    for (const rel of ["studio/topic.md", "studio/synopsis.md"]) {
      const text = await readFile(path.join(dir, rel), "utf8").catch(() => "");
      const line = text.split(/\r?\n/).map((item) => item.replace(/^#+\s*/, "").trim()).find(Boolean);
      if (line) return line.length > 120 ? `${line.slice(0, 117)}...` : line;
    }
    return "";
  }

  /** The video a card plays: the finished one, else the newest render, else the newest clip. */
  async function bestVideo(dir) {
    if (await exists(path.join(dir, "renders", "final.mp4"))) return "renders/final.mp4";
    for (const sub of ["renders", "assets/video"]) {
      let newest = null;
      for (const name of await readdir(path.join(dir, sub)).catch(() => [])) {
        if (!/\.(mp4|webm)$/i.test(name)) continue;
        const info = await stat(path.join(dir, sub, name)).catch(() => null);
        if (info?.isFile() && (!newest || info.mtimeMs > newest.mtimeMs)) newest = { path: `${sub}/${name}`, mtimeMs: info.mtimeMs };
      }
      if (newest) return newest.path;
    }
    return null;
  }

  async function readMeta(dir) {
    try {
      const meta = JSON.parse(await readFile(path.join(dir, "studio", "meta.json"), "utf8"));
      return meta !== null && typeof meta === "object" ? meta : {};
    } catch {
      return {};
    }
  }

  async function readAssets(dir) {
    try {
      const data = JSON.parse(await readFile(path.join(dir, ASSETS_FILE), "utf8"));
      return data !== null && typeof data === "object" && !Array.isArray(data) ? data : {};
    } catch {
      return {};
    }
  }

  /** Changes studio/assets.json in one locked step: `change` edits the records in place. */
  async function updateAssets(dir, change) {
    const target = await resolveInside(dir, ASSETS_FILE);
    return mutex(target, async () => {
      const records = await readAssets(dir);
      change(records);
      await writeFileAtomic(target, `${JSON.stringify(records, null, 2)}
`);
    });
  }

  /** A path the app may create, replace or delete: a media file under assets/. */
  function checkAssetPath(rel) {
    const segments = String(rel).split(/[\\/]/);
    if (segments.length < 3 || segments[0].toLowerCase() !== "assets" || !MEDIA_TYPES[path.extname(rel).toLowerCase()]) {
      throw new HttpError(400, "assets 아래의 이미지, 오디오, 영상 파일만 다룰 수 있습니다.");
    }
  }

  const versionStore = createVersionStore({ projectDir, mutex, readAssets, updateAssets, checkAssetPath });

  /** Copies a file picked anywhere on this PC into the project, under a unique name. */
  async function importFile(id, from, { exts, dir: sub, prefix, fallback, maxBytes, what, allowed }) {
    if (typeof from !== "string" || !path.isAbsolute(from)) throw new HttpError(400, "가져올 파일의 전체 경로가 필요합니다.");
    const ext = path.extname(from).toLowerCase();
    if (!exts.includes(ext)) throw new HttpError(400, `${allowed} ${what}만 가져올 수 있습니다.`);
    const info = await stat(from).catch(() => null);
    if (!info?.isFile()) throw new HttpError(404, "파일을 찾을 수 없습니다.");
    if (info.size > maxBytes) throw new HttpError(413, `${what} 파일이 너무 큽니다(${Math.round(maxBytes / 1_000_000)}MB 이하).`);
    const dir = await projectDir(id);
    const base = path.basename(from, path.extname(from)).replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 40) || fallback;
    const rel = `${sub}/${prefix}-${Date.now().toString(36)}-${base}${ext}`;
    const target = await resolveInside(dir, rel);
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(from, target);
    return rel;
  }

  /** Media files of a project for the detail window (relative paths, at most 200 per kind). */
  async function mediaOf(dir) {
    // studio/assets.json remembers how each generated file was made (prompt, scene, ...), so it can be made again.
    const records = await readAssets(dir);
    const versions = await readVersions(dir);
    const list = async (sub, pattern) => {
      const names = await readdir(path.join(dir, sub)).catch(() => []);
      const picked = [];
      // Natural order: scene-2 comes before scene-10.
      const sorted = names.filter((item) => pattern.test(item)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      for (const name of sorted.slice(0, 200)) {
        const info = await stat(path.join(dir, sub, name)).catch(() => null);
        if (info?.isFile()) picked.push({ path: `${sub}/${name}`, size: info.size, mtimeMs: info.mtimeMs, record: records[`${sub}/${name}`] ?? null, versions: versions[`${sub}/${name}`]?.versions.length ?? 0 });
      }
      return picked;
    };
    return {
      images: await list("assets/images", IMAGE_PATTERN),
      videos: [...(await list("renders", /\.(mp4|webm)$/i)), ...(await list("assets/video", /\.(mp4|webm|mov)$/i))],
      audio: [...(await list("assets/audio", /\.(wav|mp3|flac|ogg)$/i)), ...(await list("assets/music", /\.(wav|mp3|flac|ogg)$/i))],
    };
  }

  /** Which of the six work steps already have their output file, read straight from the project folder. */
  async function stagesOf(dir, hasImages) {
    const filled = async (rel) => {
      const info = await stat(path.join(dir, rel)).catch(() => null);
      return Boolean(info?.isFile() && info.size > 0);
    };
    const videos = await readdir(path.join(dir, "assets", "video")).catch(() => []);
    return [
      { id: "synopsis", done: await filled("studio/synopsis.md") },
      { id: "scenario", done: await filled("artifacts/scene_plan.json") },
      { id: "script", done: await filled("artifacts/script.json") },
      { id: "images", done: hasImages },
      { id: "video", done: videos.some((name) => /\.(mp4|webm)$/i.test(name)) },
      { id: "final", done: await filled("renders/final.mp4") },
    ];
  }

  async function listFiles(dir, sub) {
    const names = await readdir(path.join(dir, sub), { withFileTypes: true }).catch(() => []);
    const files = [];
    for (const entry of names) {
      if (!entry.isFile()) continue;
      const info = await stat(path.join(dir, sub, entry.name));
      files.push({ path: `${sub}/${entry.name}`, size: info.size, mtimeMs: info.mtimeMs });
    }
    return files;
  }

  async function writeChecked(dir, rel, content, expectedMtimeMs) {
    if (typeof content !== "string" || Buffer.byteLength(content) > MAX_TEXT_BYTES) {
      throw new HttpError(400, "내용이 올바르지 않거나 너무 큽니다.");
    }
    const segments = rel.split(/[\\/]/);
    if (segments.length < 2 || !WRITE_EXTENSIONS.has(path.extname(rel).toLowerCase()) || !WRITABLE_DIRS.has(segments[0].toLowerCase())) {
      throw new HttpError(400, "이 위치에는 저장할 수 없습니다.");
    }
    const target = await resolveInside(dir, rel);
    return mutex(target, async () => {
      const current = await stat(target).catch(() => null);
      // Compare with what the caller loaded: if the file changed (or appeared/vanished) since, refuse.
      if (current ? current.mtimeMs !== expectedMtimeMs : expectedMtimeMs !== null && expectedMtimeMs !== undefined) {
        throw new HttpError(409, "파일이 다른 곳에서 바뀌었습니다. 다시 불러오세요.", { mtimeMs: current?.mtimeMs ?? null });
      }
      await mkdir(path.dirname(target), { recursive: true });
      await writeFileAtomic(target, content);
      return { mtimeMs: (await stat(target)).mtimeMs };
    });
  }

  async function readSettingsFile(dir) {
    const target = await resolveInside(dir, PROJECT_SETTINGS_FILE);
    try {
      const raw = JSON.parse(await readFile(target, "utf8"));
      // Keys from an older version are ignored instead of hiding the whole project's settings.
      return { target, stored: sanitizeSettings(raw).value };
    } catch (error) {
      if (error.code === "ENOENT") return { target, stored: {} };
      if (error instanceof HttpError) throw error;
      throw new HttpError(500, "studio/settings.json을 읽을 수 없습니다.");
    }
  }

  return {
    root: getRoot,
    dir: projectDir,

    async list() {
      const root = await getRoot();
      const entries = await readdir(root, { withFileTypes: true }).catch((error) => {
        if (error.code === "ENOENT") return [];
        throw error;
      });
      const items = [];
      // Dirent.isDirectory() is false for junctions and symlinks, so linked folders are never listed.
      for (const entry of entries) {
        // A name starting with "_" is a hidden project (the image library): it is a project for every tool but never listed.
        if (entry.isDirectory() && isValidProjectId(entry.name) && !entry.name.startsWith("_")) items.push(await summarize(path.join(root, entry.name), entry.name));
      }
      return items.sort((a, b) => b.updatedAt - a.updatedAt);
    },

    /** Moves a project into `.trash` inside the projects folder (not listed, nothing is erased). */
    async remove(id) {
      const dir = await projectDir(id);
      const trash = path.join(await getRoot(), ".trash");
      await mkdir(trash, { recursive: true });
      await rename(dir, path.join(trash, `${id}-${Date.now().toString(36)}`));
    },

    ...versionStore,

    async get(id) {
      const dir = await projectDir(id);
      return {
        ...(await summarize(dir, id)),
        files: [...(await listFiles(dir, "studio")), ...(await listFiles(dir, "artifacts"))],
        media: await mediaOf(dir),
      };
    },

    /** A hidden project (id starting with "_", see list) made on first use; an existing one is returned as it is. */
    async ensureHidden(id, title) {
      if (!/^_[a-z0-9-]{1,40}$/.test(id)) throw new HttpError(400, "숨은 프로젝트 이름이 올바르지 않습니다.");
      return mutex("create", async () => {
        const root = await getRoot();
        const dir = path.join(root, id);
        if (!(await stat(dir).catch(() => null))?.isDirectory()) {
          for (const sub of ["studio", "artifacts", "assets/images", "assets/video", "assets/audio", "assets/music", "renders"]) await mkdir(path.join(dir, sub), { recursive: true });
          const marker = { version: "1.0", created_at: new Date().toISOString(), project_id: id, title };
          await writeFileAtomic(path.join(dir, "project.json"), `${JSON.stringify(marker, null, 2)}\n`);
        }
        return summarize(dir, id);
      });
    },

    async create(title) {
      if (typeof title !== "string" || !title.trim() || title.length > 100) throw new HttpError(400, "제목을 입력하세요(100자 이하).");
      return mutex("create", async () => {
        const root = await getRoot();
        await mkdir(root, { recursive: true });
        const base = slugify(title.trim());
        for (let n = 1; n < 100; n += 1) {
          const id = n === 1 ? base : `${base}-${n}`.slice(0, 60);
          try {
            await mkdir(path.join(root, id));
          } catch (error) {
            if (error.code === "EEXIST") continue;
            throw error;
          }
          const dir = path.join(root, id);
          for (const sub of ["studio", "artifacts", "assets/images", "assets/video", "assets/audio", "assets/music", "renders"]) {
            await mkdir(path.join(dir, sub), { recursive: true });
          }
          const marker = { version: "1.0", created_at: new Date().toISOString(), project_id: id, title: title.trim() };
          await writeFileAtomic(path.join(dir, "project.json"), `${JSON.stringify(marker, null, 2)}\n`);
          return summarize(dir, id);
        }
        throw new HttpError(409, "같은 이름의 프로젝트가 너무 많습니다.");
      });
    },

    /** With `optional`, a missing file answers { content: null } instead of 404 (no error noise in the browser). */
    async readText(id, rel, { optional = false } = {}) {
      const dir = await projectDir(id);
      const target = await resolveInside(dir, rel);
      if (!READ_EXTENSIONS.has(path.extname(target).toLowerCase())) throw new HttpError(400, "텍스트 파일만 읽을 수 있습니다.");
      const info = await stat(target).catch(() => null);
      if (!info?.isFile()) {
        if (optional) return { content: null, mtimeMs: null };
        throw new HttpError(404, "파일을 찾을 수 없습니다.");
      }
      if (info.size > MAX_TEXT_BYTES) throw new HttpError(413, "파일이 너무 큽니다.");
      return { content: await readFile(target, "utf8"), mtimeMs: info.mtimeMs };
    },

    /** How each generated file was made, by project path (empty when nothing was recorded). */
    async assetRecords(id) {
      return readAssets(await projectDir(id));
    },

    /** Remembers how a generated file was made. Called when a job finishes, so the file can be made again. */
    async setAssetRecord(id, rel, record) {
      checkAssetPath(rel);
      if (record === null || typeof record !== "object" || Array.isArray(record) || JSON.stringify(record).length > 60000) {
        throw new HttpError(400, "기록이 올바르지 않습니다.");
      }
      const dir = await projectDir(id);
      const target = await resolveInside(dir, ASSETS_FILE);
      return mutex(target, async () => {
        const records = { ...(await readAssets(dir)), [String(rel).replace(/\\/g, "/")]: { ...record, createdAt: Date.now() } };
        await mkdir(path.dirname(target), { recursive: true });
        await writeFileAtomic(target, `${JSON.stringify(records, null, 2)}\n`);
      });
    },

    /** Copies a picture from anywhere on this PC (picked in the file browser) into assets/images. Returns its project path. */
    importImage(id, from) {
      return importFile(id, from, { exts: [".png", ".jpg", ".jpeg", ".webp"], dir: "assets/images", prefix: "photo", fallback: "image", maxBytes: 30_000_000, what: "이미지", allowed: "png, jpg, webp" });
    },

    /** Copies a song or voice file into assets/audio. Returns its project path. */
    importAudio(id, from) {
      return importFile(id, from, { exts: [".wav", ".mp3", ".flac", ".ogg", ".m4a"], dir: "assets/audio", prefix: "song", fallback: "audio", maxBytes: 200_000_000, what: "오디오", allowed: "wav, mp3, flac, ogg, m4a" });
    },

    /** Copies a video from anywhere on this PC into assets/video (a source clip for the short-clip menu). Returns its project path. */
    importVideo(id, from) {
      return importFile(id, from, { exts: [".mp4", ".mov", ".webm", ".mkv"], dir: "assets/video", prefix: "source", fallback: "video", maxBytes: 2_000_000_000, what: "영상", allowed: "mp4, mov, webm, mkv" });
    },

    /**
     * Takes one media file under assets/ away together with its record. With `trash` the file goes to the trash (and can be put back with
     * its record); without one (tests) it is erased.
     */
    async deleteMedia(id, rel, { trash } = {}) {
      // A media file under assets/, or a finished video (renders/<name>.mp4: the joined, the exported and the enlarged ones).
      if (!/^renders[\\/][^\\/]+\.mp4$/i.test(String(rel))) checkAssetPath(rel);
      const dir = await projectDir(id);
      const file = await resolveInside(dir, rel);
      const info = await stat(file).catch(() => null);
      if (!info?.isFile()) throw new HttpError(404, "파일을 찾을 수 없습니다.");
      const manifest = await resolveInside(dir, ASSETS_FILE);
      await mutex(manifest, async () => {
        const records = await readAssets(dir);
        const key = String(rel).replace(/\\/g, "/");
        if (trash) await trash.moveIn({ originalPath: file, trashDir: path.join(await getRoot(), ".trash", "_media"), label: `${id} · ${key}`, restore: { type: "project-media", project: id, rel: key, record: records[key] ?? null } });
        else await rm(file);
        if (key in records) {
          delete records[key];
          await writeFileAtomic(manifest, `${JSON.stringify(records, null, 2)}\n`);
        }
      });
    },

    /** Locates a media file for streaming. Only image/video/audio types are served. */
    async statMedia(id, rel) {
      const dir = await projectDir(id);
      const target = await resolveInside(dir, rel);
      const mime = MEDIA_TYPES[path.extname(target).toLowerCase()];
      if (!mime) throw new HttpError(400, "지원하지 않는 파일 형식입니다.");
      const info = await stat(target).catch(() => null);
      if (!info?.isFile()) throw new HttpError(404, "파일을 찾을 수 없습니다.");
      return { target, size: info.size, mime, mtimeMs: info.mtimeMs };
    },

    async writeText(id, rel, content, expectedMtimeMs) {
      return writeChecked(await projectDir(id), rel, content, expectedMtimeMs);
    },

    /** Per-project values kept in studio/meta.json: `favorite`, `title` and `cover` (a picture or video of the project shown on its card; the folder name never changes). */
    async updateMeta(id, patch) {
      if (patch === null || typeof patch !== "object" || Array.isArray(patch)) throw new HttpError(400, "요청 본문이 올바르지 않습니다.");
      for (const [key, value] of Object.entries(patch)) {
        const cover = key === "cover" && (value === null || (typeof value === "string" && /^(assets|renders)\/[^\\]+\.(png|jpe?g|webp|gif|mp4|webm|mov)$/i.test(value) && !value.includes("..")));
        const ok = (key === "favorite" && typeof value === "boolean") || (key === "title" && typeof value === "string" && value.trim() !== "" && value.length <= 100) || cover;
        if (!ok) throw new HttpError(400, key === "title" ? "제목은 1~100자로 입력하세요." : key === "cover" ? "대표 그림은 프로젝트의 그림이나 영상 파일이어야 합니다." : "지원하지 않는 항목입니다.");
      }
      if (typeof patch.title === "string") patch = { ...patch, title: patch.title.trim() };
      const dir = await projectDir(id);
      const target = await resolveInside(dir, "studio/meta.json");
      return mutex(target, async () => {
        const meta = { ...(await readMeta(dir)), ...patch };
        if (meta.cover === null) delete meta.cover;
        await mkdir(path.dirname(target), { recursive: true });
        await writeFileAtomic(target, `${JSON.stringify(meta, null, 2)}\n`);
        return meta;
      });
    },

    /** Stored project overrides plus the effective view is assembled by the caller. */
    async getSettings(id) {
      return (await readSettingsFile(await projectDir(id))).stored;
    },

    /** `set` is merged in, `unset` lists dotted keys that go back to following the global value. */
    async updateSettings(id, { set = {}, unset = [] } = {}) {
      if (!Array.isArray(unset) || unset.some((key) => typeof key !== "string")) throw new HttpError(400, "unset은 키 목록이어야 합니다.");
      const dir = await projectDir(id);
      const target = await resolveInside(dir, PROJECT_SETTINGS_FILE);
      return mutex(target, async () => {
        const { stored } = await readSettingsFile(dir);
        const merged = deepMerge(stored, set);
        for (const key of unset) unsetPath(merged, key);
        const checked = validateSettings(merged);
        if (!checked.ok) throw new HttpError(400, "설정 값이 올바르지 않습니다.", { errors: checked.errors });
        await mkdir(path.dirname(target), { recursive: true });
        await writeFileAtomic(target, `${JSON.stringify(checked.value, null, 2)}\n`);
        return checked.value;
      });
    },
  };
}
