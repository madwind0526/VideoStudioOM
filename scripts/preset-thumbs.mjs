// Makes the thumbnails of the presets of one set; existing thumbnails are kept. Art styles and camera shots are drawn with Krea 2
// Turbo (one subject and seed, so that only the preset differs); lighting, expressions and hair are edits of one base portrait with
// Qwen Image Edit, so that the face stays the same.
//   node scripts/preset-thumbs.mjs style|camera|light|edit [id ...]
import { execFile } from "node:child_process";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { IMAGE_MODELS } from "../shared/imageModels.mjs";
import { ffmpegFor } from "../server/concat.mjs";
import { runTool } from "../server/engine/tools.mjs";
import { promptPaths } from "../server/prompt-paths.mjs";
import { createSettingsStore } from "../server/settings-store.mjs";
import { readStylePresets, thumbPath } from "../server/style-presets.mjs";

const SEED = 20270102;
const WOMAN = "a young Korean woman with shoulder-length black hair in a mustard knit cardigan";
const SUBJECTS = {
  style: `Upper body portrait of ${WOMAN}, looking at the camera, an old town street with a tree behind her`,
  camera: `${WOMAN}, on an old town street`,
};
const BASES = {
  woman: `photograph, upper body portrait of ${WOMAN}, neutral face, facing the camera, plain light grey wall, even soft light`,
  man: "photograph, upper body portrait of a young Korean man with short black hair in a white t-shirt, neutral face, facing the camera, plain light grey wall, even soft light",
};
const KEEP = "Keep the face identity, clothes, pose and framing the same.";
const edits = {
  light: (preset) => `Change the lighting of <image1> to ${preset.prompt}. ${KEEP}`,
  expression: (preset) => `Change the facial expression of the person in <image1> to ${preset.prompt}. ${KEEP}`,
  hair: (preset) => `Change the hairstyle of the person in <image1> to ${preset.prompt}. ${KEEP}`,
  color: (preset) => `Change the hair colour of the person in <image1> to ${preset.prompt}. ${KEEP}`,
};

const [set, ...only] = process.argv.slice(2);
if (!["style", "camera", "light", "edit"].includes(set)) throw new Error("usage: node scripts/preset-thumbs.mjs style|camera|light|edit [id ...]");
const dataDir = path.resolve(process.env.VSOM_DATA_DIR ?? "data");
const paths = promptPaths(dataDir);
const { connections } = await createSettingsStore({ dir: dataDir }).get();
const thumbs = paths[`${set}Thumbs`];
const presets = (await readStylePresets(paths[`${set}Presets`], thumbs)).filter((item) => (only.length ? only.includes(item.id) : !item.thumb));
const raw = JSON.parse(await readFile(paths[`${set}Presets`], "utf8"));
const subjectOf = (id) => raw.find((item) => item.id === id)?.subject;
await mkdir(thumbs, { recursive: true });

const draw = (prompt, output_path, seed = SEED) => runTool({ tool: "comfyui_krea_image", inputs: { prompt, width: 768, height: 1024, seed, output_path }, connections });

async function base(kind) {
  const file = path.join(paths.root, `thumb-base-${kind}.png`);
  if (!(await stat(file).then(() => true, () => false))) {
    const result = await draw(BASES[kind], file, 11);
    if (!result.ok) throw new Error(result.error);
  }
  // The edit uploads a small JPEG copy: ComfyUI was seen to stall on uploads over about 1 MB.
  const small = file.replace(/\.png$/, ".jpg");
  await promisify(execFile)(ffmpegFor(connections.ffmpegPath), ["-y", "-loglevel", "error", "-i", file, "-q:v", "3", small]);
  return small;
}

async function make(preset, full) {
  if (set === "style") return draw(`${preset.prompt}. ${SUBJECTS.style}`, full);
  if (set === "camera") return draw(`${preset.prompt}. ${subjectOf(preset.id) ?? SUBJECTS.camera}`, full);
  const kind = set === "light" ? "light" : preset.kind;
  const source = await base(preset.category.startsWith("남성") ? "man" : "woman");
  const tool = IMAGE_MODELS.find((item) => item.id === "qwen-edit-2.1").tool;
  return runTool({ tool, inputs: { prompt: edits[kind](preset), reference_image_path: source, reference_image_paths: [], seed: SEED, output_path: full }, connections });
}

let failed = 0;
for (const [index, preset] of presets.entries()) {
  const full = path.join(thumbs, `${preset.id}.full.png`);
  const result = await make(preset, full);
  if (!result.ok) {
    console.log(`${preset.id}: ${result.error}`);
    process.exitCode = 1;
    // Three failures in a row: something is wrong with ComfyUI, not with one preset.
    if ((failed += 1) >= 3) break;
    continue;
  }
  failed = 0;
  await promisify(execFile)(ffmpegFor(connections.ffmpegPath), ["-y", "-loglevel", "error", "-i", full, "-vf", "scale=384:-2", "-q:v", "4", thumbPath(thumbs, preset.id)]);
  await rm(full);
  console.log(`${set} ${index + 1}/${presets.length} ${preset.id} ${result.durationSeconds}s`);
}
