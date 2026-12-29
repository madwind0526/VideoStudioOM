// The character design sheet: pick a layout, give a portrait (and, if wanted, an outfit picture), describe the character, and
// one prompt is built from it. Layouts and the structure of the prompt follow the character studio of
// github.com/anhao/ai-pose-gallery-zh (MIT), rewritten in English for the Qwen edit model.

export const LAYOUTS = [
  { id: "outfit", label: "착장 참조 카드", note: "왼쪽 정·측·후면 전신, 오른쪽 의상 분해도와 색상 견본", size: [1248, 832], ratio: "3:2" },
  { id: "lineup", label: "흰 배경 6칸", note: "전신 3면과 머리 3면, 글자 없음", size: [1344, 768], ratio: "16:9" },
  { id: "studio", label: "회색 스튜디오 4칸", note: "왼쪽 큰 얼굴, 오른쪽 전신 3면, 글자 없음", size: [1248, 832], ratio: "3:2" },
  { id: "classic", label: "설정표", note: "프로필 글과 전신 3면, 세부 3칸", size: [1152, 896], ratio: "4:3" },
];

export const BODY_TYPES = [
  { id: "reference", label: "지정 안 함", text: "" },
  { id: "model", label: "큰 키의 모델 체형", text: "tall model proportions with long legs" },
  { id: "slim", label: "슬림한 체형", text: "slender adult proportions" },
  { id: "athletic", label: "탄탄한 체형", text: "toned athletic build with upright shoulders" },
  { id: "curvy", label: "곡선이 있는 체형", text: "curvy hourglass adult figure" },
  { id: "broad", label: "어깨가 넓은 남성 체형", text: "tall broad-shouldered build" },
];

export const PRESETS = [
  {
    id: "office",
    label: "도시 직장",
    gender: "female",
    outfit: "haze-blue tailored single-button blazer, ivory silk bow blouse, matching knee-length pencil skirt, sheer natural hosiery, nude pointed mid-heel pumps",
    palette: "haze blue, ivory white, nude beige, warm gold, pale slate",
  },
  {
    id: "street",
    label: "스트리트",
    gender: "female",
    outfit: "washed black cropped leather biker jacket, white ribbed top, dark grey cargo skirt with a black belt, black slouch socks and platform combat boots",
    palette: "washed charcoal, dark grey, white, brushed silver, black",
  },
  {
    id: "daily",
    label: "산뜻한 일상복",
    gender: "female",
    outfit: "cream square-neck puff-sleeve dress with cotton lace trim, single pearl necklace, cream crew socks, off-white patent bow Mary Janes",
    palette: "cream, pearl white, soft pink, champagne beige, light brown",
  },
  {
    id: "qipao",
    label: "전통풍",
    gender: "female",
    outfit: "long crimson gold-brocade qipao with a mandarin collar, fan and plum blossom embroidery and frog buttons, champagne satin embroidered pumps",
    palette: "crimson, woven gold, cinnabar red, champagne gold, ivory",
  },
  {
    id: "trench",
    label: "남성 트렌치코트",
    gender: "male",
    outfit: "khaki double-breasted trench coat with a belt, burgundy merino mock-neck sweater, charcoal pleated straight trousers, dark brown penny loafers",
    palette: "khaki camel, burgundy, charcoal, dark espresso, silver grey",
  },
];

export const MIN_AGE = 20;

export const EMPTY_DESIGN = { layout: "outfit", gender: "female", age: 25, height: "", body: "reference", appearance: "", outfit: "", palette: "", name: "", occupation: "", personality: "", notes: "" };

const list = (lines) => lines.filter(Boolean).join("\n");

/** What is wrong with a design before it is drawn: a Korean message, or "". */
export function designProblem(design, { hasPortrait, hasCostume }) {
  if (!hasPortrait) return "초상(캐릭터 그림)을 고르세요.";
  if (!Number.isInteger(design.age) || design.age < MIN_AGE || design.age > 90) return `나이는 ${MIN_AGE}~90 사이로 입력하세요.`;
  if (!hasCostume && !design.outfit.trim()) return "의상 그림을 고르거나 의상 설명을 적으세요.";
  return "";
}

/**
 * `refs` holds the names of the reference pictures in the prompt: `portrait` always, `costume` when there is one.
 */
export function designPrompt(design, refs) {
  const body = BODY_TYPES.find((item) => item.id === design.body)?.text ?? "";
  const layout = LAYOUTS.find((item) => item.id === design.layout) ?? LAYOUTS[0];
  const reference = list([
    `[References] ${refs.portrait} is the character: keep exactly the same face, facial features, skin tone and hairstyle in every view; do not copy its background.`,
    refs.costume &&
      `${refs.costume} is the outfit on an invisible mannequin: put these clothes, shoes and accessories on the character. Do not copy its backdrop, its stance or its missing hands; the arms and hands are the character's own.`,
  ]);
  const spec = list([
    "[Character]",
    `- Adult ${design.gender === "male" ? "man" : "woman"}, ${design.age} years old${design.height.trim() ? `, ${design.height.trim()} tall` : ""}.`,
    body && `- Body: ${body}.`,
    design.appearance.trim() && `- Face, hair and make-up: ${design.appearance.trim()}.`,
    design.outfit.trim() && `- Outfit: ${design.outfit.trim()}.`,
    design.palette.trim() && `- Colours: ${design.palette.trim()}.`,
  ]);
  const notes = design.notes.trim() && `[Additional notes] ${design.notes.trim()}`;
  const style = "Clean high-end apparel lookbook studio photography, soft even light, natural skin texture, sharp focus.";
  const same = "The same person, face, hairstyle and outfit in every view, with natural hands. Fully clothed. No second person, no watermark, no logo.";

  const layouts = {
    outfit: [
      `Create one ${layout.ratio} landscape outfit reference sheet. ${style} Seamless warm light-grey backdrop.`,
      reference,
      spec,
      "[Layout]",
      "Left 55%: three full-body standing views of the character from head to shoes, front, side and back, at the same height, relaxed stance, both feet on the floor.",
      "Right 45%: a neat grid with thin borders showing the outfit taken apart, each garment floating as on an invisible mannequin with no body, one close-up of the fabric, the pair of shoes, and a strip of five plain colour swatches.",
      "No text, titles or labels anywhere on the sheet.",
      same,
    ],
    lineup: [
      `Create one ${layout.ratio} landscape six-panel turnaround sheet. ${style} Pure seamless warm white backdrop.`,
      reference,
      spec,
      "[Six panels from left to right, no text]",
      "1) full body, front view. 2) full body, side profile facing left. 3) full body, back view. 4) head and shoulders, front. 5) head and shoulders, three-quarter. 6) head and shoulders from behind.",
      `${same} No text, labels, borders or titles.`,
    ],
    studio: [
      `Create one ${layout.ratio} landscape four-panel casting sheet. ${style} Neutral light-grey seamless studio backdrop.`,
      reference,
      spec,
      "[Four panels from left to right, no text]",
      "1) a large chest-up portrait taking the left third. 2) full body, front view. 3) full body, side profile facing left. 4) full body, back view. The three full-body views have the same height.",
      `${same} No text, labels, borders or frames.`,
    ],
    classic: [
      `Create one ${layout.ratio} landscape game character reference sheet. ${style} Warm off-white editorial page layout.`,
      reference,
      spec,
      "[Layout]",
      list([
        "Left column: a profile card printed in clean capital letters with exactly these lines, then five plain colour swatches:",
        design.name.trim() && `NAME: ${design.name.trim()}`,
        `AGE: ${design.age}`,
        design.height.trim() && `HEIGHT: ${design.height.trim()}`,
        design.occupation.trim() && `ROLE: ${design.occupation.trim()}`,
        design.personality.trim() && `PERSONALITY: ${design.personality.trim()}`,
      ]),
      "Centre: three full-body standing views, front, side and back, at the same height.",
      "Right column: three framed details: the face from the front, the face at three quarters, and a close-up of the outfit.",
      `${same} No other text.`,
    ],
  };
  return list([...layouts[layout.id], notes]);
}
