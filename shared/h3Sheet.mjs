// Options of the MiniMax H3 character sheet (the "H3 Character Sheet Designer" ComfyUI node, MiniMax H3 Image version).
// The screen shows these lists; the server builds the node's state_json from the chosen ids and refuses anything else.
const PORTRAITS = ["face_front", "face_left", "face_right", "face_3q_left", "face_3q_right", "face_back"];
const FIVE = ["face_front", "face_left", "body_front", "body_left", "body_back"];

export const H3_SHEET_PRESETS = [
  { id: "five", label: "표준 · 5뷰 (얼굴 정면·좌측, 전신 정면·좌측·뒤)", views: FIVE },
  { id: "basic", label: "기본 · 4뷰 (얼굴 정면, 전신 정면·좌측·뒤)", views: ["face_front", "body_front", "body_left", "body_back"] },
  { id: "turnaround", label: "턴어라운드 · 3뷰 (전신 정면·좌측·뒤)", views: ["body_front", "body_left", "body_back"] },
  { id: "single", label: "한 컷 · 전신 정면", views: ["body_front"] },
  { id: "seven", label: "7뷰 · 5뷰 + 손과 발", views: [...FIVE, "hands", "feet"] },
  { id: "head", label: "머리 6뷰 (정면·좌·우·3/4 좌·3/4 우·뒤)", views: PORTRAITS },
  { id: "clothing", label: "의상 앞·뒤", views: ["clothing_front", "clothing_back"] },
  { id: "detail", label: "전체 13뷰", views: [...PORTRAITS, "body_front", "body_left", "body_back", "clothing_front", "clothing_back", "hands", "feet"] },
];

export const H3_SHEET_OPTIONS = {
  resolution: [
    { id: "high", label: "고해상도 (기본)" },
    { id: "current", label: "기본 (패널 높이 기준)" },
    { id: "max_8mp", label: "8 MP" },
    { id: "max_16mp", label: "16 MP (VRAM 많이 씀)" },
  ],
  hand: [
    { id: "reference", label: "참조 그림 그대로" },
    { id: "bare", label: "맨손" },
    { id: "gloved", label: "장갑" },
  ],
  footwear: [
    { id: "reference", label: "참조 그림 그대로" },
    { id: "shod", label: "신발 신음" },
    { id: "unshod", label: "신발 벗음 (양말 유지)" },
  ],
  clothing: [
    { id: "reference", label: "참조 그림 그대로" },
    { id: "pants", label: "바지" },
    { id: "skirt_robe", label: "치마·로브" },
    { id: "none", label: "옷 없음 (몸 그대로)" },
  ],
  style: [
    { id: "none", label: "없음 (그림 그대로)" },
    { id: "anime", label: "애니메이션" },
    { id: "photo", label: "사진" },
    { id: "realistic_painting", label: "사실적 회화" },
    { id: "semi_realistic_anime", label: "반사실 애니메이션" },
    { id: "oil_painting", label: "유화" },
    { id: "watercolor", label: "수채화" },
    { id: "gouache", label: "과슈" },
    { id: "colored_pencil", label: "색연필" },
    { id: "3d", label: "3D CG" },
  ],
};

const pick = (list, id, what) => {
  if (!list.some((item) => item.id === id)) throw new Error(`알 수 없는 ${what}입니다: ${id}`);
  return id;
};

/** The state_json text of the designer node for the chosen options (every id is checked; an unknown one throws). */
export function h3SheetState({ preset = "five", resolution = "high", hand = "reference", footwear = "reference", clothing = "reference" } = {}) {
  const views = H3_SHEET_PRESETS.find((item) => item.id === preset)?.views;
  if (!views) throw new Error(`알 수 없는 시트 프리셋입니다: ${preset}`);
  const clothingType = pick(H3_SHEET_OPTIONS.clothing, clothing, "옷 설정");
  if (clothingType === "none" && views.every((view) => view.startsWith("clothing_"))) throw new Error("의상 뷰만 고른 시트에서는 '옷 없음'을 쓸 수 없습니다.");
  return JSON.stringify({
    schema_version: 3,
    views,
    size: { mode: "auto", body_height: 1120, manual_width: 3168, manual_height: 1280 },
    part_prompts: {},
    hand_state: pick(H3_SHEET_OPTIONS.hand, hand, "손 설정"),
    clothing_mode: "garment",
    clothing_type: clothingType,
    footwear_state: pick(H3_SHEET_OPTIONS.footwear, footwear, "신발 설정"),
    resolution_profile: pick(H3_SHEET_OPTIONS.resolution, resolution, "해상도"),
  });
}

export const h3SheetStyle = (style = "none") => pick(H3_SHEET_OPTIONS.style, style, "화풍");
