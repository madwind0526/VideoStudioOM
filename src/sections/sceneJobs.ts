import { clipPathOf, continuesPrevious, firstImagePath, isLipSync, lastImagePath, modeOf, needsFirstPicture, safeName, slotImages, songRange, usesSong } from "../../shared/scenes.mjs";
import type { MediaFile, Settings } from "../api";
import { charactersIn, namedPicturesIn, referencesFor, sheetPath, type Bible } from "../bible";
import { swapPrompt } from "../../shared/swapPrompt.mjs";
import { roleOf } from "./refRoles";
import { makeItem, recipeOf, stamp, type CameraSetting, type MakeItem, type Recipe, type SceneOpts } from "./mediaJobs";

export interface SceneInput {
  id: string;
  description?: string;
  start_seconds?: number;
  end_seconds?: number;
  /** The script section that is spoken in this scene (its voice file is the audio of an S2V clip). */
  script_section_id?: string;
}

interface Context {
  settings: Settings;
  scenes: SceneInput[];
  opts: SceneOpts | null | undefined;
  bible: Bible | null | undefined;
  images: MediaFile[];
  videos: MediaFile[];
  /** The project's audio files (S2V looks for the spoken audio of each scene here). */
  audio?: MediaFile[];
}

/** The spoken audio of a scene for an S2V clip: the one chosen for it, else the voice of its script section (assets/audio/<section>.wav). */
export function dialogueOf(opts: SceneOpts | null | undefined, scene: SceneInput, audio: { path: string }[] | undefined): string | undefined {
  const has = (path: string | undefined) => (path && (audio ?? []).some((file) => file.path === path) ? path : undefined);
  return has(opts?.[scene.id]?.audio) ?? has(scene.script_section_id ? `assets/audio/${safeName(scene.script_section_id)}.wav` : undefined);
}

/** Camera movements to pick from; the English phrase is added to the clip prompt (the video models read English). */
export const CAMERAS = [
  { id: "static", label: "고정", phrase: "static camera, locked-off shot" },
  { id: "pan-left", label: "팬 왼쪽", phrase: "camera pans left" },
  { id: "pan-right", label: "팬 오른쪽", phrase: "camera pans right" },
  { id: "tilt-up", label: "틸트 위", phrase: "camera tilts up" },
  { id: "tilt-down", label: "틸트 아래", phrase: "camera tilts down" },
  { id: "zoom-in", label: "줌 인", phrase: "camera zooms in" },
  { id: "zoom-out", label: "줌 아웃", phrase: "camera zooms out" },
  { id: "dolly-in", label: "달리 인", phrase: "camera dollies in" },
  { id: "tracking", label: "따라가기", phrase: "tracking shot following the subject" },
  { id: "handheld", label: "핸드헬드", phrase: "handheld camera, slight shake" },
  { id: "orbit", label: "돌며 촬영", phrase: "camera orbits around the subject" },
] as const;

/** Speed, amount (strength) and lens of the camera, three choices each; "name" is how the lens is called when the lens changes. */
export const CAMERA_LEVELS = {
  speed: { key: "cameraSpeed", label: "속도", options: [{ id: "slow", label: "느리게", word: "slow" }, { id: "normal", label: "보통", word: "steady" }, { id: "fast", label: "빠르게", word: "fast" }] },
  amount: { key: "cameraAmount", label: "세기", options: [{ id: "slight", label: "약하게", word: "subtle" }, { id: "normal", label: "보통", word: "moderate" }, { id: "strong", label: "세게", word: "sweeping" }] },
  lens: { key: "cameraLens", label: "렌즈", options: [{ id: "wide", label: "광각 24mm", word: "24mm wide-angle" }, { id: "normal", label: "표준 50mm", word: "50mm standard" }, { id: "tele", label: "망원 85mm", word: "85mm telephoto" }] },
} as const;

/** A choice of the camera as the list of its ids in the order they were picked (an old file holds one id as a string). */
export const asList = (value: string | string[] | undefined): string[] => (Array.isArray(value) ? value : value ? [value] : []);

/** Shot size and camera angle (multi-select like the levels above; none picked adds nothing). */
export const CAMERA_FRAMING = {
  shot: {
    key: "cameraShot",
    label: "샷 크기",
    options: [
      { id: "extreme-close", label: "초클로즈업", word: "extreme close-up shot" },
      { id: "close", label: "클로즈업", word: "close-up shot" },
      { id: "bust", label: "바스트 샷", word: "medium close-up shot" },
      { id: "medium", label: "미디엄 샷", word: "medium shot" },
      { id: "cowboy", label: "카우보이 샷", word: "cowboy shot framed from mid-thigh up" },
      { id: "full", label: "풀 샷", word: "full shot showing the whole body" },
      { id: "wide", label: "와이드 샷", word: "wide shot" },
      { id: "extreme-wide", label: "익스트림 와이드", word: "extreme wide shot" },
    ],
  },
  angle: {
    key: "cameraAngle",
    label: "앵글",
    options: [
      { id: "eye", label: "눈높이", word: "eye-level angle" },
      { id: "high", label: "하이 앵글", word: "high angle looking down" },
      { id: "low", label: "로우 앵글", word: "low angle looking up" },
      { id: "top", label: "탑 뷰", word: "top-down view from directly above" },
      { id: "dutch", label: "더치 틸트", word: "dutch tilt angle" },
      { id: "shoulder", label: "어깨 너머", word: "over-the-shoulder view" },
      { id: "pov", label: "1인칭 시점", word: "first-person point of view" },
      { id: "profile", label: "옆모습", word: "profile view from the side" },
      { id: "back", label: "뒷모습", word: "view from behind" },
    ],
  },
} as const;

/**
 * The English phrase of the camera choices ("" when nothing is chosen). Movements follow each other ("..., then ..."); speed and amount
 * say how it moves (one alone, or changing: "slow then fast"); a lens alone is "shot on a ... lens", several are a lens change.
 * A lone normal speed, amount or lens adds nothing.
 */
export function cameraPhrase(setting: CameraSetting | undefined): string {
  if (!setting) return "";
  const moves = asList(setting.camera).map((id) => CAMERAS.find((item) => item.id === id)?.phrase).filter(Boolean) as string[];
  const words = (level: keyof typeof CAMERA_LEVELS, value: string | string[] | undefined) => {
    const ids = asList(value);
    if (ids.length === 1 && ids[0] === "normal") return [];
    return ids.map((id) => (CAMERA_LEVELS[level].options as readonly { id: string; word: string }[]).find((item) => item.id === id)?.word).filter(Boolean) as string[];
  };
  const still = asList(setting.camera).length > 0 && asList(setting.camera).every((id) => id === "static");
  const manner = still ? [] : [words("speed", setting.cameraSpeed), words("amount", setting.cameraAmount)].filter((list) => list.length > 0).map((list) => list.join(" then "));
  const lens = words("lens", setting.cameraLens);
  const motion = moves.length > 0 ? moves.join(", then ") + (manner.length > 0 ? `, ${manner.join(" and ")} movement` : "") : "";
  const lensPhrase = lens.length === 0 ? "" : lens.length === 1 ? `shot on a ${lens[0]} lens` : `lens shifts from ${lens.join(" to ")}`;
  const framing = (["shot", "angle"] as const).map((name) => {
    const spec = CAMERA_FRAMING[name];
    const options = spec.options as readonly { id: string; word: string }[];
    return asList(setting[spec.key]).map((id) => options.find((item) => item.id === id)?.word).filter(Boolean).join(" then ");
  });
  return [setting.cameraView, ...framing, motion, lensPhrase].filter(Boolean).join(", ");
}

/** Camera presets that come with the app (a project can add its own, see CameraDialog). */
export const BUILTIN_CAMERA_PRESETS: { id: string; name: string; setting: CameraSetting }[] = [
  { id: "builtin-push", name: "천천히 다가가기", setting: { camera: ["dolly-in"], cameraSpeed: ["slow"], cameraAmount: ["slight"] } },
  { id: "builtin-reveal", name: "넓게 보여주기", setting: { camera: ["zoom-out"], cameraSpeed: ["slow"], cameraLens: ["wide"] } },
  { id: "builtin-follow", name: "빠르게 따라가기", setting: { camera: ["tracking"], cameraSpeed: ["fast"], cameraAmount: ["strong"] } },
  { id: "builtin-portrait", name: "인물 클로즈업", setting: { camera: ["static"], cameraLens: ["tele"] } },
  { id: "builtin-pan-zoom", name: "왼쪽 회전 + 줌인", setting: { camera: ["pan-left", "zoom-in"], cameraSpeed: ["slow"] } },
  { id: "builtin-rise", name: "다가가며 올려다보기", setting: { camera: ["dolly-in", "tilt-up"], cameraSpeed: ["slow", "normal"], cameraAmount: ["slight"] } },
  { id: "builtin-orbit-out", name: "돌다가 멀어지기", setting: { camera: ["orbit", "zoom-out"], cameraSpeed: ["normal", "slow"], cameraLens: ["wide"] } },
  { id: "builtin-ramp", name: "점점 빨라지는 추적", setting: { camera: ["tracking"], cameraSpeed: ["slow", "fast"], cameraAmount: ["slight", "strong"] } },
  { id: "builtin-lens-pull", name: "광각에서 망원으로", setting: { camera: ["zoom-in"], cameraLens: ["wide", "tele"] } },
];

/** The prompt with the camera choices of the scene added (once: a prompt that already holds the phrase is left as it is). */
export function withCamera(prompt: string, setting: CameraSetting | undefined): string {
  const phrase = cameraPhrase(setting);
  return phrase && !prompt.includes(phrase) ? `${prompt.trim().replace(/[.\s]+$/, "")}. ${phrase}.` : prompt;
}

/** Clip length of a scene: its length snapped to half seconds, inside what H3 makes (2-15 s). */
export function sceneSeconds(scene: SceneInput): number {
  const seconds = scene.start_seconds != null && scene.end_seconds != null ? scene.end_seconds - scene.start_seconds : 5;
  return Math.min(15, Math.max(2, Math.round(seconds * 2) / 2));
}

/** Reference pictures of a scene (reference clips): the ones chosen for it, else a sheet (or photo) of every person its text names. */
export function refsOfScene(ctx: Pick<Context, "bible" | "images" | "opts">, scene: SceneInput): string[] {
  const chosen = ctx.opts?.[scene.id]?.refs?.filter((path) => ctx.images.some((file) => file.path === path));
  if (chosen && chosen.length > 0) return chosen.slice(0, 9);
  // The people first (a sheet each), then the places, props and poses the scene names, while there is room (H3 takes 9 in all).
  const people = referencesFor(charactersIn(ctx.bible, scene.description ?? ""), ctx.images, 8);
  const named = namedPicturesIn(ctx.bible, scene.description ?? "").map((item) => item.path).filter((path) => ctx.images.some((file) => file.path === path));
  return [...new Set([...people, ...named])].slice(0, 8);
}

/** The text the prompt maker turns into the prompt of one first or last picture (a connected picture mentions both clips). */
export function slotText(scenes: SceneInput[], opts: SceneOpts | null | undefined, slot: { index: number; role: string; shared: boolean }): string {
  const scene = scenes[slot.index];
  const short = (text?: string) => (text ?? "").trim().slice(0, 700);
  if (slot.role === "first" && slot.shared) {
    return `한 장의 정지 이미지입니다. 앞 장면의 마지막 화면이면서 이 장면의 첫 화면입니다.\n앞 장면: ${short(scenes[slot.index - 1]?.description)}\n이 장면: ${short(scene.description)}`;
  }
  const where = slot.role === "first" ? "이 장면의 첫 화면" : "이 장면의 마지막 화면";
  // A sound clip moves the mouth to the song: the face has to be clear.
  const face = modeOf(opts, scene) === "s2v" ? " 노래하는 인물의 얼굴이 정면에 가깝게 크고 선명하게 보여야 합니다." : "";
  return `한 장의 정지 이미지입니다. ${where}입니다.${face}\n장면: ${short(scene.description)}`;
}

/**
 * How a first or last picture is made: from the text alone (Krea; T2V and FL2V), or, for the first picture of an I2V or S2V clip,
 * as a new picture of the people in the reference pictures of the scene (when it has some).
 */
export function slotRecipe(ctx: Pick<Context, "scenes" | "opts" | "bible" | "images">, slot: { index: number; role: string; shared: boolean }, prompt: string): Recipe {
  const scene = ctx.scenes[slot.index];
  const mode = modeOf(ctx.opts, scene);
  let refs = slot.role === "first" && (mode === "i2v" || mode === "s2v") ? refsOfScene(ctx, scene) : [];
  // The scene text names nobody: the first person of the project (the main one) is the reference.
  if (slot.role === "first" && (mode === "i2v" || mode === "s2v") && refs.length === 0) refs = referencesFor((ctx.bible?.characters ?? []).slice(0, 1), ctx.images, 3);
  // The common reference pictures of the project (I2V, S2V) go in front of the first picture's references.
  if (slot.role === "first" && (mode === "i2v" || mode === "s2v")) {
    const common = (ctx.bible?.refs?.common ?? []).filter((path) => ctx.images.some((file) => file.path === path));
    refs = [...new Set([...common, ...refs])].slice(0, 3);
  }
  return { kind: "image", prompt, source: scene.id, loras: ctx.opts?.[scene.id]?.loras?.filter((lora) => lora.name), ...(refs.length > 0 ? { editRefs: refs } : {}) };
}

/** True for a picture that is meant to be made from reference pictures (I2V, S2V first pictures) but has none, so it is made from the text alone. */
export const lacksReference = (scenes: SceneInput[], opts: SceneOpts | null | undefined, slot: { index: number; role: string }, recipe: Recipe): boolean => {
  const mode = modeOf(opts, scenes[slot.index]);
  return slot.role === "first" && (mode === "i2v" || mode === "s2v") && !recipe.editRefs?.length;
};

/** The pictures the clips still need: one job for each first/last picture that does not exist (name: clip number-1 and -2). */
export function slotImageItems(ctx: Context): MakeItem[] {
  const { settings, scenes, opts, images } = ctx;
  const items: MakeItem[] = [];
  for (const slot of slotImages(scenes, opts)) {
    if (images.some((file) => file.path === slot.path) || !scenes[slot.index].description?.trim()) continue;
    const item = makeItem(settings, slotRecipe(ctx, slot, slotText(scenes, opts, slot)), slot.path);
    if (typeof item !== "string") items.push(item);
  }
  return items;
}

/**
 * The clip jobs of a scenario, one per scene and in scene order. Scenes that already have a clip are left out, or, with
 * `asVersions`, made again as another version of their clip (nothing is replaced until one is chosen).
 * `only` limits it to some scenes (by index). A scene is made from its first and last picture (FL2V, the default: both must exist),
 * from its first picture (I2V), from its first picture and the song (S2V) or, when set so, from reference pictures of its
 * people (R2V, which can start from the last picture of the clip before).
 * The song of the project guides the mouth where it applies.
 */
export function sceneItems(ctx: Context, { only, asVersions = false }: { only?: number[]; asVersions?: boolean } = {}): MakeItem[] {
  const { settings, scenes, opts, bible, images, videos, audio } = ctx;
  const has = (path: string) => videos.some((file) => file.path === path);
  const hasImage = (path: string) => images.some((file) => file.path === path);
  const items: MakeItem[] = [];
  // Where the clip of each scene is (or is going to be) when the one after it starts from its last picture.
  const outputs = new Map<string, string>();
  scenes.forEach((scene, index) => {
    if (only && !only.includes(index)) return;
    const clip = clipPathOf(scene.id);
    const existing = videos.find((file) => file.path === clip);
    if (existing && !asVersions) return;
    const seconds = sceneSeconds(scene);
    const saved = opts?.[scene.id]?.prompt?.trim();
    // The idea the old clip was made from, never its refined prompt: the refined text is far longer than the prompt maker takes, so
    // a remake would silently reuse the old prompt (and ignore a reference video added since).
    const kept = existing ? recipeOf(existing.record)?.idea : undefined;
    const wantsVideo = modeOf(opts, scene) === "r2v" && Boolean(opts?.[scene.id]?.refVideo ?? bible?.refs?.video);
    // The saved prompt is final unless the input prompt was changed after it was written; then the prompt maker starts from the input.
    const idea = opts?.[scene.id]?.idea?.trim();
    const fresh = Boolean(saved) && (!idea || opts?.[scene.id]?.promptFrom === idea) && (!wantsVideo || saved!.includes("<Video 1>"));
    const fromIdea = !fresh && Boolean(idea);
    const prompt = withCamera((fresh ? saved : undefined) || (fromIdea ? idea : undefined) || kept || scene.description?.trim() || "부드러운 카메라 이동으로 다음 장면으로 이어진다.", opts?.[scene.id]);
    const loras = opts?.[scene.id]?.loras?.filter((lora) => lora.name);
    const output = existing && asVersions ? `assets/versions/clip-${clip.slice("assets/video/clip-".length, -4)}-${stamp()}.mp4` : clip;
    const people = charactersIn(bible, scene.description ?? "").length > 0;
    const song = settings.defaults.songFile;
    const guide = usesSong(opts, scene, song, people) ? { audio: song, audioRange: songRange(scene, seconds, opts) as [number, number] } : {};
    let recipe: Recipe | null = null;
    if (modeOf(opts, scene) === "r2v") {
      const refs = refsOfScene({ bible, images, opts }, scene);
      const before = scenes[index - 1];
      const previous = before ? (outputs.get(before.id) ?? (has(clipPathOf(before.id)) ? clipPathOf(before.id) : undefined)) : undefined;
      const refVideo = opts?.[scene.id]?.refVideo ?? bible?.refs?.video;
      // With a reference video the clip is a character swap: the person of the video is replaced by the people of the pictures
      // (their clothes, place and props as the roles of the pictures say), and the video gives the motion, the timing and the camera.
      if (refVideo) {
        // A drawn sheet made in two steps: the first step swaps in a photo of the person (the video stays photographic), the second puts the
        // sheet's drawing on that result. Without a photo of the person the strong prompt (one pass) is used.
        const twoStepOf = (path: string) => {
          const character = bible?.characters.find((c) => sheetPath(c) === path);
          if (!character?.drawn || character.drawnMethod !== "twostep") return null;
          const base = character.drawnBase && character.photos?.includes(character.drawnBase) ? character.drawnBase : character.photos?.[0];
          return base ? { character, base } : null;
        };
        const stepTwo = refs.filter((path) => twoStepOf(path));
        // In the second step the video already has the person: the photos of that person are left out so only the sheet gives the look.
        const swapRefs = stepTwo.length > 0 ? refs.filter((path) => !stepTwo.some((sheet) => twoStepOf(sheet)?.character.photos?.includes(path))) : refs;
        const roles = swapRefs.map((path) => roleOf(opts?.[scene.id], bible, path));
        const nameOf = (path: string) => [...(bible?.places ?? []), ...(bible?.props ?? []), ...(bible?.poses ?? [])].find((item) => item.image === path)?.name;
        const promptFor = (list: string[], listRoles: string[], drawn: boolean) => swapPrompt({ pictures: list.map((path, i) => ({ role: listRoles[i], who: bible?.characters.find((c) => sheetPath(c) === path || c.photos?.includes(path))?.id, drawn: drawn && Boolean(bible?.characters.find((c) => sheetPath(c) === path)?.drawn), name: listRoles[i] === "identity" ? undefined : nameOf(path) })) });
        const text = promptFor(swapRefs, roles, true);
        let twoStep: { refs: string[]; prompt: string } | undefined;
        if (stepTwo.length > 0) {
          const first = swapRefs.map((path) => twoStepOf(path)?.base ?? path);
          const list = first.filter((path, i) => first.indexOf(path) === i);
          twoStep = { refs: list, prompt: promptFor(list, list.map((path) => roleOf(opts?.[scene.id], bible, path)), false) };
        }
        const own = Boolean(opts?.[scene.id]?.refVideo);
        recipe = { kind: "r2v", prompt: text, refs: swapRefs, source: scene.id, loras, refVideo, swap: true, ...(twoStep ? { twoStep } : {}), refRoles: roles, duration: seconds, refVideoRange: [own ? 0 : Number(scene.start_seconds) || 0, seconds], refVideoKeep: `assets/video/source-ref-${scene.id}.mp4`, ...(continuesPrevious(opts, scene, index) && previous ? { continuedFrom: previous } : {}) };
      } else if (refs.length > 0) recipe = { kind: "r2v", prompt, refs, duration: seconds, source: scene.id, loras, ...(refVideo ? { refVideo } : {}), refRoles: refs.map((path) => roleOf(opts?.[scene.id], bible, path)), ...guide, ...(isLipSync(opts) ? { lipSync: true } : {}), ...(continuesPrevious(opts, scene, index) && previous ? { continuedFrom: previous } : {}) };
    } else if (modeOf(opts, scene) === "fl2v") {
      // FL2V: a connected clip shares its first picture with the end of the clip before (see lastImagePath in shared/scenes.mjs).
      const first = firstImagePath(index);
      const last = lastImagePath(scenes, opts, index);
      if (hasImage(first) && hasImage(last)) recipe = { kind: "fl2v", prompt, first, last, duration: seconds, source: scene.id, loras, ...guide };
    } else if (modeOf(opts, scene) === "t2v") {
      // T2V: no picture at all; a connected clip starts from the last frame of the clip before.
      const before = scenes[index - 1];
      const previous = before ? (outputs.get(before.id) ?? (has(clipPathOf(before.id)) ? clipPathOf(before.id) : undefined)) : undefined;
      recipe = { kind: "t2v", prompt, duration: seconds, source: scene.id, loras, ...(continuesPrevious(opts, scene, index) && previous ? { continuedFrom: previous } : {}) };
    } else {
      // I2V, S2V: a picture of its own where a chain starts, else the last frame of the clip before.
      const own = needsFirstPicture(opts, scene, index);
      const before = scenes[index - 1];
      const previous = before ? (outputs.get(before.id) ?? (has(clipPathOf(before.id)) ? clipPathOf(before.id) : undefined)) : undefined;
      const first = firstImagePath(index);
      const sound = modeOf(opts, scene) === "s2v";
      // S2V: the spoken audio of the scene (the whole file; no spoken audio, no clip). The music is not used.
      const speech = sound ? dialogueOf(opts, scene, audio) : undefined;
      // A chained speech clip also gets the pictures of its people, so the face is anchored again in every clip (the last frame alone drifts to another person).
      const people = sound && !own && previous && speech ? refsOfScene({ bible, images, opts }, scene) : [];
      if (people.length > 0) recipe = { kind: "r2v", prompt, refs: people, duration: seconds, source: scene.id, loras, audio: speech, refRoles: people.map((path) => roleOf(opts?.[scene.id], bible, path)), continuedFrom: previous };
      else if ((own ? hasImage(first) : previous) && (!sound || speech)) recipe = { kind: sound ? "s2v" : "i2v", prompt, ...(own ? { first } : { continuedFrom: previous }), duration: seconds, source: scene.id, loras, ...(sound ? { audio: speech } : guide) };
    }
    if (!recipe) return;
    // The scene after this one continues from its last frames: this clip must not end on a settled pose (see prompt-maker CONTINUES_ON).
    const nextScene = scenes[index + 1];
    if (nextScene && !recipe.swap && modeOf(opts, nextScene) !== "fl2v" && continuesPrevious(opts, nextScene, index + 1)) recipe = { ...recipe, continuedBy: true };
    const item = makeItem(settings, recipe, output);
    if (typeof item === "string") return;
    outputs.set(scene.id, output);
    // `kept` is the idea of the old clip (not its written prompt), so it goes through the prompt maker again; only a saved prompt is final.
    items.push({ ...item, final: Boolean(fresh), ...(existing && asVersions ? { candidateOf: clip } : {}) });
  });
  return items;
}
