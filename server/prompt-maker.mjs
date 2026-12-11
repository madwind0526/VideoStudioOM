import { readFile } from "node:fs/promises";

import { snapFrames } from "../shared/settings.mjs";
import { HttpError } from "./http.mjs";
import { askLlm } from "./llm.mjs";

const read = (name) => readFile(new URL(`./prompts/${name}`, import.meta.url), "utf8");

/**
 * A system prompt followed by the user's prompt guides (server/prompts/guides, copied from the ComfyUI "Prompt Guide" folder), so
 * every prompt of that model is written with them. The guides are reference material: the rules and output format above them win.
 */
const withGuides = async (name, guides) => {
  const texts = await Promise.all(guides.map((guide) => read(`guides/${guide}`)));
  return `${await read(name)}\n\n---\nREFERENCE GUIDES (the user's own notes on this model; follow their advice, but the rules and the output format above win, and never copy their example text):\n\n${texts.join("\n\n---\n\n")}`;
};
const KREA_GUIDES = ["krea2-guide.md"];
const H3_GUIDES = ["h3-prompt-spec.md", "h3-no-chinese-speech.md"];

/** The bundled system prompt of the character-sheet maker (used while the setting `llm.sheetPrompt` is empty). */
export const defaultSheetPrompt = () => read("character-sheet.md");

/** The system prompt of an image prompt by the model that will draw it (ids of shared/imageModels.mjs); Krea 2 (with its guide) when unknown. */
const imageSystem = (model) => {
  const id = String(model ?? "");
  if (id.startsWith("zimage")) return read("image-zimage.md");
  if (id.startsWith("qwen")) return read("image-qwen.md");
  if (id.startsWith("flux2")) return read("image-flux2.md");
  return withGuides("krea-image.md", KREA_GUIDES);
};

export const TARGETS = ["image", "video", "sfx", "sheet"];
export const VIDEO_MODES = ["t2v", "i2v", "fl2v", "s2v", "r2v"];

// First lines the H3 guide prescribes when pictures are given. They are added here, not written by the LLM, so they stay exact.
const FIRST_FRAME = "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.";
// The official FL2VA example writes "Picture 1 (from Shot 1)" without angle brackets; every other way writes <Picture 1> (from [Shot N]),
// so this project writes FL2V the same way (the user's choice, 2026-12-08).
/** Added to the idea of a clip that goes on from the clip before: models keep a first picture better when the prompt says the shot goes on (the technique people report for H3). */
const CONTINUATION = "CONTINUATION: this clip continues the previous clip without a cut. Its first frame is the last frame of the previous clip. Start with the same framing, subject position, pose, camera angle, lighting and colour grade, and let the described action and any camera move develop gradually from there; never open on a different shot size, angle, place or light. This overrides any shot size, angle or place named in the idea: if the idea asks for a different shot size (a close-up after a wide shot), open on the previous framing and reach the new one only by a slow camera move or by the subject moving.";
// A stall at a join comes from two rules of the writing guides: "open by holding the opening arrangement for about a second" and "settle on
// a stable arrangement about two seconds before the end". In a chain both would be a pause at the cut, so these two notes override them.
const NO_HOLD = " The guide rule about holding the opening arrangement does NOT apply here: the action and the camera move that were in progress at the end of the previous clip go on at once, at the same speed and in the same direction, from the very first frame (no held pose, no pause).";
const CONTINUES_ON = "NEXT CLIP: another clip starts right after this one without a cut. The guide rule about settling on a stable arrangement before the end does NOT apply here: keep the action and the camera moving at the same pace until the last frame, ending in the middle of the motion (no final pose, no stop, no pause, no wrap-up).";
const firstAndLast = (seconds) =>
  `How the reference pictures align with the target video — <Picture 1> (from [Shot 1]) aligns with the 0.00-second mark of the target video; <Picture 2> (from [Shot 1]) aligns with the ${seconds.toFixed(2)}-second mark of the target video.`;

const MODE_TASKS = {
  t2v: "TASK: text to video. No reference picture; build the whole timeline from the idea.",
  i2v: "TASK: image to video. <Picture 1> is the real first frame at 0.00 seconds and belongs to [Shot 1]. Establish its style, subject, composition and scene anchors first, keep identity, clothing, colours and layout consistent, then develop forward: first-frame anchor, action onset, continuous development, result or reaction. Do not write the alignment line; it is added automatically.",
  fl2v: "TASK: first and last frame to video. <Picture 1> is the opening and <Picture 2> the ending. Write them with angle brackets, like every other mode (the alignment line that is added in front uses the same form). Describe the path between them: how the subject moves, how poses, objects, composition and light change, with the differences narrowing until the last frame is reached by the end of the final shot. Use a single shot. Do not write the alignment line; it is added automatically.",
  s2v: "TASK: sound to video (lip sync). <Picture 1> is the first frame (the speaker's face). A real recording is supplied separately and is placed into the clip as <Audio 1>: the speaker's lips stay synchronized with every syllable of it, and the mouth stays unobstructed. Do not invent dialogue, a song or sound events that are not in the idea; put no <d> lines unless the idea quotes the words. Use a single shot. Do not write the alignment line; it is added automatically.",
  r2v: "TASK: reference to video. Reference pictures are <Picture 1>, <Picture 2> ... and an optional reference clip is <Video 1>. Give every reference an explicit job in a full sentence (who or what it is, what it fixes). Keep identity, face, hair and outfit of the subject identical to the pictures, and follow the reference clip's motion and camera when one is given.",
};

let queue = Promise.resolve();

/** LLM calls one after another: a CLI call can take a minute and several at once only slow each other down. */
const serial = (job) => {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
};

/**
 * Writes the prompt for one image, video clip or sound effect from the user's short idea.
 * `ask(system, user)` returns the LLM text (the server passes askLlm bound to the settings; tests pass a fake).
 */
export async function makePrompt({ target, mode, imageModel, text, duration, title, firstPrompt, lastPrompt, refs = [], seen = {}, bible = "", sheetSystem = "", continues = false, continuedBy = false, hasVideo = false }, ask) {
  if (!TARGETS.includes(target)) throw new HttpError(400, "만들 대상이 올바르지 않습니다.");
  if (typeof text !== "string" || !text.trim() || text.length > 4000) throw new HttpError(400, "설명은 1~4000자로 입력하세요.");
  // `seen` is what a vision model sees in the real pictures; it beats the prompt a picture was made from (an imported picture has none).
  const looks = (label, value) => (value ? `${label} (a vision model looked at it; trust what it names, ignore small guesses): ${String(value).slice(0, 3000)}` : "");
  const context = [title ? `Project title: ${title}` : "", firstPrompt ? `Prompt of <Picture 1> (what the first frame shows): ${firstPrompt}` : "", lastPrompt ? `Prompt of <Picture 2> (what the last frame shows): ${lastPrompt}` : "", looks("What <Picture 1> shows", seen.first), looks("What <Picture 2> shows", seen.last), bible, continues ? CONTINUATION + NO_HOLD : "", continuedBy ? CONTINUES_ON : ""].filter(Boolean).join("\n");
  // Reference pictures of an R2V clip, in the order they are given to the model.
  const refLines = [
    ...refs.map((ref, index) => `<Picture ${index + 1}> = ${ref}${seen.refs?.[index] ? `\n  (a vision model looked at it; trust what it names, ignore small guesses): ${String(seen.refs[index]).slice(0, 3000)}` : ""}`),
    ...(seen.video ? [`<Video 1> = the reference clip (a vision model watched it; trust what it names, ignore small guesses): ${String(seen.video).slice(0, 3000)}`] : hasVideo ? ["<Video 1> = the reference clip (not described)"] : []),
    // The clip is the lead: without this sentence the model writes the scene from the idea alone and ignores the clip.
    ...(seen.video || hasVideo ? ["<Video 1> sets the movement, the action and its timing and the camera of the target video. Write that <Subject 1> performs the same actions as the person in <Video 1>, step by step as the clip shows them, with the same camera, and name <Video 1> in a full sentence. The pictures only say who appears. If the IDEA asks for an action or camera that differs from <Video 1>, <Video 1> wins; use the IDEA only for what <Video 1> does not fix (place, light, outfit)."] : []),
  ].join("\n");

  if (target === "image") {
    const answer = await serial(async () => ask(await imageSystem(imageModel), `IDEA:\n${text.trim()}${context ? `\n\nCONTEXT:\n${context}` : ""}`));
    // One paragraph is asked for; anything after a blank line is a remark.
    return answer.split(/\n\s*\n/)[0].trim().replace(/^["“]|["”]$/g, "");
  }
  if (target === "sheet") {
    // The description is the character itself; the bible adds only the shared visual style.
    return serial(async () => ask(sheetSystem.trim() || (await defaultSheetPrompt()), `CHARACTER:\n${text.trim()}${context ? `\n\n${context}` : ""}`));
  }
  if (target === "sfx") return serial(async () => ask(await read("sfx.md"), `IDEA:\n${text.trim()}`));

  const videoMode = VIDEO_MODES.includes(mode) ? mode : "i2v";
  const seconds = snapFrames(Number(duration) > 0 ? Number(duration) : 5).seconds;
  const user = `${MODE_TASKS[videoMode]}\nCLIP LENGTH: ${seconds.toFixed(2)} seconds (24 fps)\n\n${refLines ? `REFERENCES (in this order):\n${refLines}\n\n` : ""}IDEA:\n${text.trim()}${context ? `\n\nCONTEXT:\n${context}` : ""}`;
  if (videoMode === "r2v") return referenceVideoPrompt(await serial(async () => ask(await withGuides("h3-ref-video.md", H3_GUIDES), user)));
  const answer = await serial(async () => ask(await withGuides("h3-video.md", H3_GUIDES), user));
  // The music field is the last one; a remark after its paragraph is dropped.
  const start = Math.max(0, answer.indexOf("integrated_multimodal_description:"));
  const music = answer.indexOf("non_diegetic_music:", start);
  const gap = music < 0 ? -1 : answer.indexOf("\n\n", music);
  const body = answer.slice(start, gap < 0 ? answer.length : gap);
  if (!/integrated_multimodal_description:\s*\[Shot 1\]/.test(body) || !/overall_soundscape:/.test(body) || !/non_diegetic_music:/.test(body)) {
    throw new HttpError(502, "LLM이 H3 형식으로 쓰지 않았습니다. 다시 시도하세요.");
  }
  const lead = videoMode === "i2v" || videoMode === "s2v" ? `${FIRST_FRAME}\n\n` : videoMode === "fl2v" ? `${firstAndLast(seconds)}\n\n` : "";
  return `${lead}${body.trim()}`;
}

// The six sections of the official full-reference (Ref2VA) prompt, in their order.
export const REF_SECTIONS = ["subject_definitions", "summary", "retention_analysis", "detailed_description", "overall_soundscape", "non_diegetic_music"];

/** Checks an answer in the official Ref2VA format and drops anything before the first section or after the last paragraph. */
export function referenceVideoPrompt(answer) {
  const start = answer.indexOf("subject_definitions:");
  if (start < 0) throw new HttpError(502, "LLM이 H3 참조 형식(subject_definitions ...)으로 쓰지 않았습니다. 다시 시도하세요.");
  const music = answer.indexOf("non_diegetic_music:", start);
  const gap = music < 0 ? -1 : answer.indexOf("\n\n", music);
  const body = answer.slice(start, gap < 0 ? answer.length : gap).trim();
  let at = -1;
  for (const name of REF_SECTIONS) {
    const next = body.indexOf(`${name}:`, at + 1);
    if (next <= at) throw new HttpError(502, `LLM이 H3 참조 형식의 ${name} 섹션을 빠뜨렸거나 순서가 다릅니다. 다시 시도하세요.`);
    at = next;
  }
  if (!/detailed_description:[\s\S]*\[Shot 1\]/.test(body)) throw new HttpError(502, "detailed_description에 [Shot 1]이 없습니다. 다시 시도하세요.");
  return body;
}

export const askWith = (llm) => (system, user) => askLlm(llm, system, user).then((result) => result.text);
