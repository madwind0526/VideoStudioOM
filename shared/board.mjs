// The comparison board: two of six things vary (X and Y), the others stay at a chosen base. This file holds the rules the screen
// and the tests share: the things, the fixed order of the reference pictures and the prompt that names them.

export const AXES = [
  { id: "portrait", label: "초상" },
  { id: "pose", label: "포즈" },
  { id: "angle", label: "방향(각도)" },
  { id: "costume", label: "의상" },
  { id: "light", label: "조명" },
  { id: "background", label: "배경" },
];

export const ANGLES = [
  { id: "front", label: "정면", text: "seen from the front" },
  { id: "diag", label: "사선", text: "seen from a three-quarter view" },
  { id: "side", label: "측면", text: "seen from the side, in profile" },
  { id: "high", label: "하이앵글", text: "seen from a high angle, the camera looking down" },
  { id: "low", label: "로우앵글", text: "seen from a low angle, the camera looking up" },
];

export const LIGHTS = [
  { id: "soft", label: "부드러운 스튜디오", text: "soft even studio light" },
  { id: "window", label: "창가 자연광", text: "soft natural window light from one side" },
  { id: "sunset", label: "노을", text: "warm golden sunset light" },
  { id: "overcast", label: "흐린 날", text: "flat diffused light of an overcast day" },
  { id: "noon", label: "한낮 햇빛", text: "hard bright midday sunlight" },
  { id: "backlit", label: "역광", text: "strong backlight with a bright rim around the figure" },
  { id: "neon", label: "네온", text: "pink and blue neon light at night" },
  { id: "candle", label: "촛불", text: "dim warm candlelight" },
];

export const BACKGROUNDS = [
  { id: "white", label: "흰 스튜디오", text: "a plain white studio backdrop" },
  { id: "grey", label: "회색 스튜디오", text: "a plain grey studio backdrop" },
  { id: "cafe", label: "카페", text: "a cozy cafe interior" },
  { id: "beach", label: "해변", text: "a sandy beach by the sea" },
  { id: "street", label: "도심 거리", text: "a city street" },
  { id: "park", label: "공원", text: "a green park" },
  { id: "room", label: "거실", text: "a bright living room" },
  { id: "alley", label: "네온 골목", text: "a narrow neon-lit alley" },
  { id: "hanok", label: "한옥 마당", text: "the courtyard of a traditional Korean house" },
];

/** The order of the reference pictures; a picture that is not given is left out and the numbers close up. */
export const SLOTS = [
  { id: "portrait", label: "초상" },
  { id: "portrait2", label: "인물 2" },
  { id: "costume", label: "의상" },
  { id: "pose", label: "포즈" },
  { id: "angle", label: "각도(깊이)" },
  { id: "light", label: "조명" },
  { id: "background", label: "배경" },
];

export const MAX_CELLS = 25;

/** Couple poses (ids "duo_...") have two people: a second portrait and outfit, and only Qwen Image 2.1 takes that many pictures. */
export const isDuo = (pose) => Boolean(pose?.duo || pose?.key?.startsWith("duo_"));

/** What the two do in each couple pose: the mannequin drawing alone does not tell the model who holds whom. */
export const DUO_POSES = {
  duo_P010: "person 2 sits on the floor behind with knees apart, and person 1 sits sideways in front, held from behind with both arms around the waist",
  duo_P049: "they stand embracing face to face; person 1 has both arms around the neck of person 2 and one leg wrapped around person 2's leg",
  duo_P050: "they stand embracing face to face; person 1 is on tiptoe with one foot lifted behind and hands on person 2's chest, and person 2 holds person 1 by the waist",
  duo_P051: "they stand close together; person 1 touches person 2's cheek while person 2 leans in to whisper",
  duo_P054: "person 2 stands upright and carries person 1 in both arms in a princess carry; person 1 is off the ground, lying back across person 2's arms",
  duo_P057: "person 2 lies on their back, and person 1 lies beside them with the head on person 2's chest and one leg over",
};

/**
 * `given` says which pictures there are ({ portrait: true, pose: true, ... }); `words` the text choices ({ angle, light, background,
 * custom, outfitName }) and the English descriptions of the chosen items (poseName; hair1, hair2 of the two people; sheetOutfit1,
 * sheetOutfit2 from their character sheets; drawnOutfit when the outfit picture is a drawing,
 * drawnStyle "keep" to leave such clothes drawn). <image1> is the empty canvas of the edit model, so the first reference is <image2>. The layout (one line
 * each for person, outfit, pose and style) follows the recipe prompt of github.com/anhao/ai-pose-gallery-zh (MIT).
 */
export function boardPrompt(given, words = {}) {
  const order = SLOTS.filter((slot) => given[slot.id]).map((slot) => slot.id);
  const name = (id) => `<image${order.indexOf(id) + 2}>`;
  const angle = ANGLES.find((item) => item.id === words.angle);
  const duo = Boolean(given.portrait2);
  // With `sheet` the person pictures are character sheets: their layout must not end up in the photograph.
  const sheet = words.sheet ? ", shown on a character sheet: take the face, hair and body shape from it and never copy its layout or text" : "";
  const kept = "Keep the face shape, facial features, hairstyle and hair colour. All visible skin has the same tone as the face.";
  const sheetOutfit = (index) => `the outfit shown on that person's character sheet${words[`sheetOutfit${index}`] ? ` (${words[`sheetOutfit${index}`]})` : ""}`;
  const hair = (index) => (words[`hair${index}`] ? ` Hair: ${words[`hair${index}`]}.` : "");
  // A drawn (anime) outfit picture: made into real clothes, or worn as drawn by the photographed person.
  const keepDrawn = Boolean(given.costume && words.drawnOutfit && words.drawnStyle === "keep");
  const drawn = !(given.costume && words.drawnOutfit) ? "" : keepDrawn
    ? `- ${name("costume")} is an anime drawing. Draw the clothes exactly in its style: flat solid colour fills, hard-edged two-tone cel shading, bold dark outlines around every garment and fold, no fabric texture, no photographic light or wrinkles on the clothes.`
    : `- ${name("costume")} is a drawing: take only the clothes from it and make them real garments.`;
  const who = duo ? "two real adult people together" : "a real adult person";
  const lines = [keepDrawn
    ? `Using the reference pictures, fill <image1> with one mixed-media picture: a photograph of ${who} in a real, fully detailed place, whose clothes are a hand-drawn 2D anime illustration painted over the body:`
    : `Using the reference pictures, fill <image1> with one complete new photograph of ${who}:`];
  if (duo) {
    lines.push(`- Person 1: the person of ${name("portrait")}${sheet}, in the place of the female-shaped mannequin. ${kept}${hair(1)}`);
    lines.push(`- Person 2: the person of ${name("portrait2")}${sheet}, in the place of the male-shaped mannequin. ${kept}${hair(2)}`);
    lines.push("- They are two different people: never mix their faces, hair or clothes.");
  } else if (given.portrait) lines.push(`- Person: the person of ${name("portrait")}${sheet}. ${kept}${hair(1)}`);
  if (duo) {
    if (drawn) lines.push(drawn);
    // One outfit picture for both (a couple look): as it is, or matched to the second person's body. Without a picture, words.
    const outfit = given.costume ? name("costume") : "";
    if (outfit && words.couple === "same") lines.push(`- Outfit of both people: person 1 and person 2 both wear the outfit of ${outfit}, the same garments, colours and fabric.`);
    else if (outfit) {
      lines.push(`- Outfit of person 1: the whole outfit and accessories of ${outfit}.`);
      lines.push(`- Outfit of person 2: a matching men's version of the outfit of ${outfit}: the same colours, fabrics and patterns, cut for a man, with long trousers in place of a skirt or dress, men's shoes and no women's accessories.`);
    } else {
      for (const [index, text] of [[1, words.outfit1], [2, words.outfit2]]) {
        lines.push(`- Outfit of person ${index}: ${text?.trim() || (words.sheet ? sheetOutfit(index) : "a plain white long-sleeved shirt, long dark trousers and closed shoes")}.`);
      }
    }
  } else if (given.costume) {
    if (drawn) lines.push(drawn);
    const known = words.outfitName ? ` (for reference: ${words.outfitName})` : "";
    lines.push(`- Outfit: dress the person in the whole outfit and accessories of ${name("costume")}${known}. ${keepDrawn ? "The colours, cut and drawing style" : "The colour, cut and fabric"} of every item follow ${name("costume")}.`);
  } else lines.push(`- Outfit: ${words.sheet ? sheetOutfit(1) : "simple everyday clothes"}.`);
  if (given.pose && duo) {
    if (words.duoPose) lines.push(`- Action: ${words.duoPose}.`);
    lines.push(`- Pose: the two people take the body positions and camera angle of the two mannequins in ${name("pose")}. The mannequins only illustrate the pose; both people are real humans with natural skin and natural hands, fully clothed.`);
  } else if (given.pose) {
    const wearing = given.costume ? `, wearing the outfit of ${name("costume")}` : "";
    if (words.poseName) lines.push(`- Action: ${words.poseName}.`);
    lines.push(`- Pose: take the body position and camera angle of the mannequin in ${name("pose")}. The mannequin only illustrates the pose; the person in the result is a real human with natural skin, with both arms and both hands${wearing}.`);
  }
  if (given.angle) lines.push(`- ${name("angle")} is the depth map of that pose from the camera: match its camera angle and the placement of the body.`);
  if (angle) lines.push(`- View: ${duo ? "the two people are" : "the person is"} ${angle.text}.`);
  if (given.light) lines.push(`- Take only the lighting from ${name("light")}.`);
  if (given.background) lines.push(`- Location: the place shown in ${name("background")}.`);
  if (words.light) lines.push(`- Lighting: ${words.light}.`);
  if (words.background) lines.push(`- Background: ${words.background}.`);
  lines.push(keepDrawn
    ? "- Style: mixed media, a 2D anime cel-art costume on a photographed person. The face, hair, skin, hands, feet and the whole background with its furniture are photographic; every garment is a flat 2D drawing with outlines."
    : "- Style: photorealistic commercial photography, 85mm portrait lens, real skin texture and fabric detail, natural hands and proportions.");
  if (words.custom) lines.push(`- ${words.custom}`);
  lines.push("No text, logos or watermarks anywhere in the picture.");
  return lines.join("\n");
}

/**
 * The prompt for Krea 2 Identity Edit, which takes two pictures: the pose drawing and the portrait (without a pose, the portrait
 * alone). The outfit, light and background go in as words.
 */
export function kreaBoardPrompt({ pose, poseName, hair, outfit, angle, light, background, custom }) {
  const view = ANGLES.find((item) => item.id === angle);
  return [
    pose
      ? "Turn the mannequin in the first picture into a real full-length photograph of the person in the second picture: keep exactly the same pose, arms, hands, legs and framing, and use the face and hair of the second picture."
      : "Make a new full-length photograph of the person in the first picture, keeping exactly the same face and hair.",
    pose && poseName ? `The pose: ${poseName}.` : "",
    hair ? `Hair: ${hair}.` : "",
    outfit ? `The person wears this outfit, with shoes: ${outfit}.` : "The person wears simple everyday clothes and shoes.",
    pose ? "The mannequin only illustrates the pose: the result is a real human with natural skin, no joint lines." : "",
    pose && view ? `The person is ${view.text}.` : "",
    `Background: ${background || "a plain light grey studio backdrop"}.`,
    `Lighting: ${light || "soft even studio light"}.`,
    custom || "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** A short stable name of a combination: the same choices give the same file, so it is not made twice. */
export function hashOf(value) {
  const text = JSON.stringify(value);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let index = 0; index < text.length; index += 1) {
    a = Math.imul(a ^ text.charCodeAt(index), 0x01000193) >>> 0;
    b = Math.imul(b + text.charCodeAt(index), 0x85ebca6b) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

/**
 * What is still missing before the board can be made: a list of Korean messages (empty when it is ready).
 * selection = { x, y, values: { [axis]: [...] }, base: { [axis]: value | "none" | undefined } }
 */
export function boardProblems({ x, y, values, base }) {
  const problems = [];
  if (!x || !y) return ["X축과 Y축을 고르세요."];
  if (x === y) return ["X축과 Y축은 서로 다른 항목이어야 합니다."];
  for (const axis of [x, y]) if (!values[axis]?.length) problems.push(`${labelOf(axis)}: 비교할 값을 고르세요.`);
  const varies = (axis) => axis === x || axis === y;
  const duo = (varies("pose") ? (values.pose ?? []) : [base.pose]).some(isDuo);
  for (const { id } of AXES) {
    if (varies(id) || base[id] !== undefined) continue;
    if (id === "costume" && duo) continue;
    if (id === "angle" && base.pose === "none" && !varies("pose")) continue;
    problems.push(`${labelOf(id)}: 고정값(Base)을 고르세요.`);
  }
  if (base.portrait === "none" && !varies("portrait")) problems.push("초상은 꼭 골라야 합니다.");
  if (varies("angle") && !varies("pose") && base.pose === "none") problems.push("방향을 비교하려면 포즈를 골라야 합니다.");
  if (duo) {
    const single = (varies("pose") ? (values.pose ?? []) : []).some((pose) => !isDuo(pose));
    if (single) problems.push("1인 포즈와 2인 포즈는 한 판에 섞을 수 없습니다.");
    if (!base.portrait2 || base.portrait2 === "none") problems.push("인물 2: 고정값(Base)을 고르세요.");
    if (varies("costume")) problems.push("2인 포즈는 의상을 글로만 정하므로 X·Y축에서 빼세요.");
  }
  // Photo shoot, adult and couple poses (adult flag or glam_/duo_ id) are never combined with a school style character sheet or costume.
  const adultPose = (pose) => Boolean(pose?.adult) || /^(glam|duo)_/.test(pose?.key ?? "");
  const poses = varies("pose") ? (values.pose ?? []) : [base.pose];
  const people = [...(varies("portrait") ? (values.portrait ?? []) : [base.portrait]), base.portrait2];
  if (poses.some(adultPose) && people.some((person) => person?.label?.startsWith("교복풍"))) problems.push("화보·섹시·커플 포즈는 교복풍 캐릭터 시트와 함께 쓸 수 없습니다.");
  const outfits = varies("costume") ? (values.costume ?? []) : [base.costume];
  if (poses.some(adultPose) && outfits.some((outfit) => outfit?.label?.startsWith("교복풍"))) problems.push("화보·섹시·커플 포즈는 교복풍 의상과 함께 쓸 수 없습니다.");
  // Adult costumes (lingerie, sexy) stay away from school style as well.
  if (outfits.some((outfit) => outfit?.adult) && people.some((person) => person?.label?.startsWith("교복풍"))) problems.push("성인 의상은 교복풍 캐릭터 시트와 함께 쓸 수 없습니다.");
  const cells = (values[x]?.length ?? 0) * (values[y]?.length ?? 0);
  if (cells > MAX_CELLS) problems.push(`한 번에 ${MAX_CELLS}장까지입니다 (지금 ${cells}장).`);
  return problems;
}

export const labelOf = (axis) => AXES.find((item) => item.id === axis)?.label ?? axis;
