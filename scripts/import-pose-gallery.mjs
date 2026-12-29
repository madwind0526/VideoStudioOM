// Copies the reference pictures of a clone of github.com/anhao/ai-pose-gallery-zh into <INPUT>/Reference and writes catalog.json
// with Korean names. The folder keeps the layout of the clone (img/...), so another tool can use the same files through a link.
// Adult material is left out: the two-person poses (except the few reviewed as ordinary couple poses, couplePose in the Korean
// list; ids "duo_...", category "2인"), the two costume categories the gallery's safe mode hides, the chest and
// "explicit" upper body pose categories, costumes marked sensitive, and every character card with an age under 20. From the
// "sexy" full body poses only the ones reviewed as ordinary photo-shoot poses are taken (glamourPose in the Korean list);
// their ids start with "glam_", which the board uses to keep them away from school style character cards.
//   node scripts/import-pose-gallery.mjs <clone folder>
import fs from "node:fs/promises";
import path from "node:path";

import { INPUT } from "../server/database.mjs";

const source = process.argv[2];
if (!source) throw new Error("usage: node scripts/import-pose-gallery.mjs <clone folder>");
const root = path.join(INPUT, "Reference");
const ko = JSON.parse(await fs.readFile(new URL("./import-pose-gallery-ko.json", import.meta.url), "utf8"));
const read = async (name) => JSON.parse(await fs.readFile(path.join(source, "data", name), "utf8"));
// English descriptions of the items; the board puts those of the chosen items into its prompt.
const english = (name) => read(path.join("i18n", "en", name));
const [poseEn, termEn, characterEn] = [await english("poses.json"), await english("terms.json"), await english("characters.json")];
const portraitZh = new Map((await read("portrait-zh.json")).map((item) => [item.id, item]));
function hairOf(id) {
  const item = portraitZh.get(id);
  if (!item) return undefined;
  const style = termEn[item["发型名称"]];
  return [termEn[item["发长"]], style === "Standard basic" ? "" : style].filter(Boolean).join(", ").toLowerCase();
}
const exists = (file) => fs.stat(file).then(() => true, () => false);
// Where a picture of the source is kept here: pose pictures and depth maps in a folder per group, costumes in
// costume/modern, costume/period (Chinese historical) and costume/anime.
const GROUP = { full_single: "full", full_sexy: "glam", upper80v2: "upper", pair60: "duo" };
const placed = (rel) => rel
  .replace(/^(img|thumbs)\/costume\/(?=[^/]+$)/, "$1/costume/modern/")
  .replace(/^(img|thumbs)\/costumes\/shisei\//, "$1/costume/period/")
  .replace(/^(img|thumbs)\/costumes\/charadb\//, "$1/costume/anime/")
  .replace(/^(img|thumbs)\/(depth\/)?(full_single|full_sexy|upper80v2|pair60)_/, (_, top, depth, kind) => `${top}/${depth ? "depth" : "pose"}/${GROUP[kind]}/${kind}_`);
let copied = 0;
async function copy(rel) {
  const from = path.join(source, rel);
  if (!(await exists(from))) return null;
  const to = path.join(root, placed(rel));
  if (!(await exists(to))) {
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.copyFile(from, to);
    copied += 1;
  }
  return placed(rel);
}

const ANGLE = { 正面: "front", 斜め: "diag", 横: "side", 上から: "high", 下から: "low" };
const POSE_SYSTEMS = { "全身1人・標準系": ["full", "전신"], 上半身1人: ["upper", "상반신"] };
// The body position, said in words: without it a drawing of a sitting pose is often made standing.
const POSTURE = { 立ち: "standing", 座り: "sitting", "横座り・女の子座り": "sitting with both legs folded to one side", 寝そべり: "lying down", 膝立ち: "kneeling", "膝立ち・四つん這い": "kneeling", しゃがみ: "squatting", 前かがみ: "leaning forward", "のけぞり・反り": "arching the back", ひねり: "twisting the body" };
const ADULT_POSE_CATEGORIES = new Set(["胸寄せ・谷間強調系", "セクシー・露骨寄り系"]);
const poses = new Map();
for (const item of await read("pose.json")) {
  const glamour = item["系統"] === "全身1人・セクシー系" ? ko.glamourPose[item["ポーズ番号"]] : undefined;
  const couple = item["系統"] === "2人絡み" ? ko.couplePose[item["ポーズ番号"]] : undefined;
  const system = couple ? ["duo", "2인"] : glamour ? ["glam", "전신"] : POSE_SYSTEMS[item["系統"]];
  if (!system || ADULT_POSE_CATEGORIES.has(item["分類"])) continue;
  const key = `${system[0]}_${item["ポーズ番号"]}`;
  if (!poses.has(key)) poses.set(key, { id: key, name: couple ?? glamour ?? ko.pose[key] ?? key, category: `${system[1]} · ${couple ? "커플" : glamour ? "화보" : (ko.poseCategory[item["分類"]] ?? item["分類"])}`, angles: {} });
  if (!couple) poses.get(key).en ??= poseEn[item.id.replace(/_[a-z]+$/, "")];
  if (!couple) poses.get(key).posture ??= POSTURE[item["分類"]];
  const file = await copy(item["原寸"]);
  if (file) poses.get(key).angles[ANGLE[item["アングル"]]] = { file, depth: await copy(`img/depth/${item.id}.webp`) };
}

const costumes = [];
for (const item of await read("costume.json")) {
  const category = ko.costumeCategory[item["カテゴリ"]];
  if (!category || item["敏感"]) continue;
  const file = await copy(`img/costume/${item.id}.webp`);
  if (file) costumes.push({ id: item.id, name: `${category} ${item.id.split("-").pop()}`, category, keywords: item["キーワード"], file });
}
const GENDER = { F: "여성", M: "남성", U: "공용" };
for (const item of (await read("shisei/costumes.json")).items) {
  if (item.rating !== "general") continue;
  const file = await copy(`img/costumes/shisei/${item.views.front}`);
  for (const view of Object.values(item.views)) await copy(`img/costumes/shisei/${view}`);
  if (file) costumes.push({ id: item.id, name: item.name_ko, category: `중국 시대 의상 · ${GENDER[item.gender] ?? item.gender}`, keywords: item.name_en, file });
}

// The drawn (anime) costumes of CharaDB. Only the reviewed pictures that were downloaded from the official zip into
// img/costume/anime are listed (see LICENSE.txt there: no redistribution, not for real people or minors).
// School style ones are named so; the board keeps them away from photo shoot and couple poses.
const SCHOOL = /school|serafuku|gym uniform|gakuran/i;
for (const item of await read("costume-anime-zh.json")) {
  const file = `img/costume/anime/${item.id.replace("charadb-", "")}.jpg`;
  if (!(await exists(path.join(root, file)))) continue;
  const school = item["分类"] === "制服与校园风" || SCHOOL.test(item["关键词"]);
  const name = ko.charadb[item.id] ?? item.id;
  costumes.push({ id: item.id, name: school ? `교복풍 ${name}` : name, category: `애니 · ${ko.charadbCategory[item["分类"]] ?? "기타"}`, keywords: item["关键词"], file });
}

const portraits = [];
const skipped = new Set(await fs.readFile(path.join(root, "portrait-skip.json"), "utf8").then(JSON.parse, () => []));
for (const [index, item] of (await read("portrait.json")).entries()) {
  if (skipped.has(item.id)) continue;
  const file = await copy(`img/portrait/${item.id}.webp`);
  const style = ko.hairStyle[item.style] ?? "";
  const hair = ko.hair[item.hair] ?? item.hair;
  if (file) portraits.push({ id: item.id, name: `${style || hair} ${String(index + 1).padStart(4, "0")}`, category: `${item.section === "face" ? "정면 얼굴" : "분위기"} · ${hair}`, keywords: style, en: hairOf(item.id), file });
}

const characters = [];
for (const item of await read("character-roster.json")) {
  if (Number(item["年龄"]) < 20) continue;
  const file = await copy(`img/character/${item.id}.webp`);
  const category = ko.characterCategory[item["分类"]] ?? "기타";
  const gender = item["性别"] === "男" ? "남성" : "여성";
  if (file) characters.push({ id: item.id, name: `${category} ${item.id.split("_")[1]}`, category, keywords: `${gender} · ${item["画风"] === "写实" ? "실사" : "2.5D"}`, hair: characterEn[item.id]?.hair, outfit: characterEn[item.id]?.summary, file });
}

const catalog = { pose: [...poses.values()], costume: costumes, portrait: portraits, character: characters };
await fs.writeFile(path.join(root, "catalog.json"), `${JSON.stringify(catalog)}\n`);
console.log(Object.entries(catalog).map(([kind, list]) => `${kind} ${list.length}`).join(", "), `| copied ${copied} files to ${root}`);
