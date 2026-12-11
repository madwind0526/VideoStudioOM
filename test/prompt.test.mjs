import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanOutput, askLlm } from "../server/llm.mjs";
import { defaultSheetPrompt, makePrompt, referenceVideoPrompt } from "../server/prompt-maker.mjs";

const REF_OK = [
  "subject_definitions:\n<Subject 1> is the woman in <Picture 1>, with long black hair and a white lace gown.",
  "summary:\n[reference generation] <Subject 1> stands in a white studio.",
  "retention_analysis:\n<Subject 1> (appears in [Shot 1]): fully_preserved - face, hair and gown are retained.",
  "detailed_description:\nThe target video is a fashion editorial in a white studio.\n[Shot 1] <Subject 1> stands at the centre of the frame.",
  "overall_soundscape:\nSoft room tone.",
  "non_diegetic_music: N/A",
].join("\n\n");
const H3_OK = "integrated_multimodal_description: [Shot 1] Live-action, cinematic, a woman walks.\n\noverall_soundscape: Footsteps on gravel.\n\nnon_diegetic_music: N/A";

test("image prompt: the LLM gets the idea and the project context, quotes are stripped", async () => {
  let seen;
  const out = await makePrompt({ target: "image", text: "빨간 자전거", title: "Bike" }, async (system, user) => {
    seen = { system, user };
    return '"A red bicycle leaning on a brick wall."';
  });
  assert.equal(out, "A red bicycle leaning on a brick wall.");
  assert.match(seen.system, /Krea 2/);
  assert.match(seen.user, /IDEA:\n빨간 자전거/);
  assert.match(seen.user, /Project title: Bike/);
});

test("image prompt: the system prompt follows the model that will draw it", async () => {
  const systemOf = async (imageModel) => {
    let system = "";
    await makePrompt({ target: "image", imageModel, text: "x" }, async (text) => ((system = text), "p"));
    return system;
  };
  assert.match(await systemOf("zimage-turbo"), /Z-Image Turbo/);
  assert.match(await systemOf("qwen-image-2512"), /Qwen-Image/);
  assert.match(await systemOf("flux2-klein"), /FLUX\.2/);
  assert.match(await systemOf("krea2-turbo"), /Krea 2/);
  assert.match(await systemOf(undefined), /Krea 2/);
});

test("video prompt: alignment line is added by code and the clip length snaps to the frame grid", async () => {
  let user = "";
  const ask = async (_system, text) => {
    user = text;
    return `Sure!\n${H3_OK}`;
  };
  const fl2v = await makePrompt({ target: "video", mode: "fl2v", text: "x", duration: 5 }, ask);
  assert.match(user, /CLIP LENGTH: 5\.17 seconds/);
  assert.match(fl2v, /^How the reference pictures align with the target video/);
  assert.match(fl2v, /5\.17-second mark/);
  assert.ok(fl2v.includes("integrated_multimodal_description: [Shot 1]"));
  assert.ok(!fl2v.includes("Sure!"));
  assert.match(await makePrompt({ target: "video", mode: "i2v", text: "x" }, ask), /^For the target video, at 0\.00 seconds/);
  assert.match(await makePrompt({ target: "video", mode: "t2v", text: "x" }, ask), /^integrated_multimodal_description:/);
});

test("video prompt that is not in H3 format is refused; bad input is refused", async () => {
  await assert.rejects(makePrompt({ target: "video", mode: "i2v", text: "x" }, async () => "just a paragraph"), { status: 502 });
  await assert.rejects(makePrompt({ target: "movie", text: "x" }, async () => ""), { status: 400 });
  await assert.rejects(makePrompt({ target: "image", text: "  " }, async () => ""), { status: 400 });
});

test("LLM chain: the chosen provider first, then the rest; missing CLIs are skipped", async () => {
  const calls = [];
  const providers = {
    "claude-cli": async () => { calls.push("claude"); throw new Error("boom"); },
    "codex-cli": async () => { calls.push("codex"); return "```\nanswer\n```"; },
    "opencode-cli": async () => { calls.push("opencode"); return "never"; },
    ollama: async () => "never",
  };
  const llm = { provider: "claude-cli", chain: ["claude-cli", "codex-cli", "opencode-cli", "ollama"], model: "", ollama: { endpoint: "", model: "" }, timeoutSec: 30 };
  const result = await askLlm(llm, "s", "u", { providers, installed: (command) => command !== "nothing" });
  assert.deepEqual([calls, result], [["claude", "codex"], { text: "answer", provider: "codex-cli" }]);
  await assert.rejects(askLlm(llm, "s", "u", { providers: { ...providers, ollama: async () => { throw new Error("off"); } }, installed: () => false }), { status: 502 });
  assert.equal(cleanOutput("\u001b[1m> build · model\u001b[0m\nhello"), "hello");
});

import { bibleContext, charactersIn, readBible } from "../server/bible.mjs";

const BIBLE = {
  style: "warm film look",
  characters: [{ id: "c1", name: "Mina", description: "a 20-year-old woman with a black bob and a red coat" }, { id: "c2", name: "Joon", description: "a tall man in a grey suit" }],
  places: [{ name: "Cafe", description: "small wooden cafe with yellow lamps" }],
};

test("bible: only the characters and places the text names are included, descriptions verbatim", () => {
  assert.deepEqual(charactersIn(BIBLE, "mina opens the door").map((c) => c.id), ["c1"]);
  const context = bibleContext(BIBLE, "Mina and Joon meet in the Cafe");
  assert.match(context, /Visual style: warm film look/);
  assert.match(context, /Character "Mina" \(S1\): a 20-year-old woman with a black bob and a red coat/);
  assert.match(context, /Character "Joon" \(S2\)/);
  assert.match(context, /Place "Cafe": small wooden cafe/);
  assert.ok(!bibleContext(BIBLE, "a lonely road").includes("Mina"));
});

test("readBible tolerates a missing or broken file", async () => {
  assert.deepEqual(await readBible({ readText: async () => ({ content: null }) }, "x"), { style: "", preset: "", characters: [], places: [], props: [], poses: [] });
  assert.deepEqual(await readBible({ readText: async () => ({ content: "{oops" }) }, "x"), { style: "", preset: "", characters: [], places: [], props: [], poses: [] });
  assert.equal((await readBible({ readText: async () => ({ content: JSON.stringify(BIBLE) }) }, "x")).characters.length, 2);
});

test("sheet prompt uses the sheet instructions; R2V lists the reference pictures in order", async () => {
  let seen;
  const sheet = await makePrompt({ target: "sheet", text: "Mina: ...", bible: "Visual style: warm film look" }, async (system, user) => {
    seen = { system, user };
    return "A character model sheet ...";
  });
  assert.equal(sheet, "A character model sheet ...");
  assert.match(seen.system, /CHARACTER REFERENCE SHEET/);
  assert.match(seen.user, /CHARACTER:\nMina/);
  assert.match(seen.user, /warm film look/);
  await makePrompt({ target: "video", mode: "r2v", text: "x", refs: ["character sheet of Mina", "scene picture"] }, async (system, user) => {
    seen = { system, user };
    return REF_OK;
  });
  assert.match(seen.user, /<Picture 1> = character sheet of Mina\n<Picture 2> = scene picture/);
  // Reference clips use the official full-reference (Ref2VA) prompt, not the three-field one.
  assert.match(seen.system, /FULL-REFERENCE mode/);
});

test("reference video prompt: the six official sections in order; remarks around them are dropped; a missing section is refused", () => {
  const out = referenceVideoPrompt(`Here is the prompt:\n${REF_OK}\n\nNote: I kept it short.`);
  assert.ok(out.startsWith("subject_definitions:") && out.endsWith("non_diegetic_music: N/A"));
  assert.throws(() => referenceVideoPrompt(REF_OK.replace("retention_analysis:", "retention:")), { status: 502 });
  assert.throws(() => referenceVideoPrompt("just a paragraph"), { status: 502 });
  assert.throws(() => referenceVideoPrompt(REF_OK.replaceAll("[Shot 1]", "Shot one")), { status: 502 });
  // Sections in the wrong order are refused too.
  assert.throws(() => referenceVideoPrompt(REF_OK.replace("summary:", "XX:").replace("overall_soundscape:", "summary:")), { status: 502 });
});

test("bible: an outfit named in the text replaces the default clothes for that scene only", () => {
  const bible = { ...BIBLE, characters: [{ ...BIBLE.characters[0], outfits: [{ name: "swimsuit", description: "a navy one-piece swimsuit" }] }] };
  assert.match(bibleContext(bible, "Mina in her swimsuit at the beach"), /Wearing in this scene \(replaces the default outfit; face and hair unchanged\): a navy one-piece swimsuit/);
  assert.ok(!bibleContext(bible, "Mina at the cafe").includes("Wearing in this scene"));
});

test("the character-sheet system prompt comes from the setting; empty means the bundled file", async () => {
  let seen = "";
  const ask = async (system) => {
    seen = system;
    return "ok";
  };
  await makePrompt({ target: "sheet", text: "Mina", sheetSystem: "  MY SHEET RULES  " }, ask);
  assert.equal(seen, "MY SHEET RULES");
  await makePrompt({ target: "sheet", text: "Mina", sheetSystem: "" }, ask);
  assert.equal(seen, await defaultSheetPrompt());
  assert.match(seen, /CHARACTER REFERENCE SHEET/);
});

test("video prompt: a clip that continues the previous one is told to open on the same shot", async () => {
  const userOf = async (continues) => {
    let seen = "";
    await makePrompt({ target: "video", mode: "i2v", text: "x", duration: 5, continues }, async (_system, user) => ((seen = user), `Sure!
${H3_OK}`));
    return seen;
  };
  assert.match(await userOf(true), /CONTINUATION/);
  assert.doesNotMatch(await userOf(false), /CONTINUATION/);
});

test("r2v prompt: a reference clip is always named to the LLM, described or not", async () => {
  let user = "";
  const ask = async (_system, text) => ((user = text), REF_OK);
  await makePrompt({ target: "video", mode: "r2v", text: "x", duration: 5, refs: ["a"], hasVideo: true }, ask);
  assert.match(user, /<Video 1> = the reference clip \(not described\)/);
  assert.match(user, /<Video 1> sets the movement/);
  await makePrompt({ target: "video", mode: "r2v", text: "x", duration: 5, refs: ["a"] }, ask);
  assert.doesNotMatch(user, /<Video 1> =/);
});

test("video prompt: a clip in the middle of a chain is told not to hold its opening nor to settle at its end", async () => {
  let seen = "";
  await makePrompt({ target: "video", mode: "i2v", text: "x", duration: 5, continues: true, continuedBy: true }, async (_system, user) => ((seen = user), `Sure!
${H3_OK}`));
  assert.match(seen, /does NOT apply here: the action and the camera move/);
  assert.match(seen, /NEXT CLIP: another clip starts right after this one/);
});
