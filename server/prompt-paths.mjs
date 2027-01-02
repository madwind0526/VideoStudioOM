// Every prompt related file lives under <data>/prompts: the collected prompts, the random pool, the wildcards, the saved prompts,
// the styles and the backups of all of them. One folder to look at, back up, or link into ComfyUI.
import { copyFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";

export function promptPaths(dataDir) {
  const root = path.join(dataDir, "prompts");
  return {
    root,
    collected: path.join(root, "collected"),
    promptsFile: path.join(root, "collected", "prompts.txt"),
    pool: path.join(root, "image-pools.json"),
    styles: path.join(root, "image-styles.json"),
    stylePresets: path.join(root, "style-presets.json"),
    styleThumbs: path.join(root, "style-thumbs"),
    editPresets: path.join(root, "edit-presets.json"),
    editThumbs: path.join(root, "edit-thumbs"),
    lightPresets: path.join(root, "light-presets.json"),
    lightThumbs: path.join(root, "light-thumbs"),
    cameraPresets: path.join(root, "camera-presets.json"),
    cameraThumbs: path.join(root, "camera-thumbs"),
    library: path.join(root, "prompt-library.json"),
    favorites: path.join(root, "favorites.json"),
    wildcards: path.join(root, "wildcards"),
    backups: path.join(root, "backups"),
  };
}

const exists = (file) => stat(file).then(() => true, () => false);

async function move(from, to) {
  await mkdir(path.dirname(to), { recursive: true });
  try {
    await rename(from, to);
  } catch (error) {
    if (error.code !== "EXDEV") throw error;
    // Another drive: copy, check the size, then remove the original.
    await copyFile(from, to);
    if ((await stat(from)).size !== (await stat(to)).size) throw new Error(`복사한 파일의 크기가 다릅니다: ${from}`);
    await rm(from);
  }
}

/**
 * Moves the files of the older layout into the prompts folder (once; a file whose new place is taken is left where it is).
 * Old places: <data>/image-pools.json, image-styles.json, prompt-library.json, wildcards/, *.bak-* files; and, in the Krea2-Photo shelf,
 * prompts.txt, prompt-categories.json, prompt-pool.json, prompts-skipped-minor*.txt. Returns what was moved.
 */
export async function migratePromptFolder(dataDir, shelfDir) {
  const to = promptPaths(dataDir);
  const moved = [];
  const take = async (from, target) => {
    if (!(await exists(from)) || (await exists(target))) return;
    await move(from, target);
    moved.push(path.basename(from));
  };
  for (const [name, target] of [["image-pools.json", to.pool], ["image-styles.json", to.styles], ["prompt-library.json", to.library], ["wildcards", to.wildcards]]) await take(path.join(dataDir, name), target);
  const sweep = async (dir, keep) => {
    for (const name of await readdir(dir).catch(() => [])) if (/\.bak-/.test(name) && keep(name)) await take(path.join(dir, name), path.join(to.backups, name));
  };
  await sweep(dataDir, (name) => /^(image-pools|prompt-library|prompts)\./.test(name));
  if (shelfDir) {
    for (const name of ["prompts.txt", "prompt-categories.json", "prompt-pool.json"]) await take(path.join(shelfDir, name), path.join(to.collected, name));
    for (const name of await readdir(shelfDir).catch(() => [])) if (/^prompts-skipped-minor.*\.txt$/.test(name)) await take(path.join(shelfDir, name), path.join(to.collected, name));
    await sweep(shelfDir, (name) => /^prompts\./.test(name));
  }
  return moved;
}
