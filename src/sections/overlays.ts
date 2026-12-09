/** Overlays of the editor: text, typography, still pictures and small videos laid over the video. The file and the numbers follow server/overlays.mjs. */
export const OVERLAY_FILE = "studio/overlays.json";

export type OverlayType = "text" | "typo" | "image" | "video";
export type TypoStyle = "title" | "lower" | "counter";

export interface Overlay {
  id: string;
  type: OverlayType;
  /** Seconds on the timeline of the joined video. */
  start: number;
  end: number;
  /** Centre of the overlay as a fraction of the picture (0-1). */
  x: number;
  y: number;
  opacity: number;
  fadeIn: number;
  fadeOut: number;
  /**
   * text: the words. typo: the main line (the number of a counter). image/video: not used.
   */
  text?: string;
  /** typo: the second line (the unit of a counter). */
  sub?: string;
  /** typo: title (big words), lower (a bar with a line or two), counter (a number that counts up). */
  style?: TypoStyle;
  /** Project path of the picture / of the video. */
  image?: string;
  video?: string;
  /** video: the second of the video where the overlay starts. */
  from?: number;
  /** text, typo: the height of a line as a fraction of the picture height. image, video: the width as a fraction of the picture width. */
  size: number;
  color?: string;
  /** typo: the colour of the bar (lower). */
  accent?: string;
  bold?: boolean;
  outline?: boolean;
  /** text, typo: the font family (English name, empty = Malgun Gothic) and how many font sizes a line of it takes (measured, 0 = not measured). */
  font?: string;
  lineFactor?: number;
  /** text: how the words come in (an id of ANIM_LABELS; empty = they only fade in). */
  anim?: string;
}

export interface OverlayFile {
  overlays: Overlay[];
}

export const OVERLAY_KINDS: { type: OverlayType; label: string; hint: string }[] = [
  { type: "text", label: "글자", hint: "화면 위에 글자를 얹습니다" },
  { type: "image", label: "그림", hint: "정지 이미지를 얹습니다 (로고, 스티커)" },
  { type: "video", label: "영상", hint: "작은 영상을 얹습니다 (화면 속 화면)" },
  { type: "typo", label: "타이포그래피", hint: "큰 제목, 아래 띠, 숫자 올라가기" },
];

export const TYPO_LABELS: Record<TypoStyle, string> = { title: "큰 제목", lower: "아래 띠", counter: "숫자 올라가기" };

const round1 = (n: number) => Math.round(n * 10) / 10;
const newId = (type: string, list: Overlay[]) => {
  let n = list.length + 1;
  while (list.some((item) => item.id === `${type}-${n}`)) n += 1;
  return `${type}-${n}`;
};

const base = { opacity: 1, fadeIn: 0.3, fadeOut: 0.3 };

/** A new overlay of `type` at second `at`: 3 seconds long (or what is left of the timeline). Pictures and videos get their file in the pop-up. */
export function newOverlay(type: OverlayType, list: Overlay[], at: number, total: number): Overlay {
  const start = round1(Math.min(Math.max(0, at), Math.max(0, total - 1)));
  const common = { ...base, id: newId(type, list), type, start, end: round1(Math.min(start + 3, Math.max(total, start + 1))) };
  if (type === "text") return { ...common, x: 0.5, y: 0.85, text: "글자", size: 0.06, color: "#ffffff", bold: true, outline: true };
  if (type === "typo") return { ...common, x: 0.5, y: 0.45, style: "title", text: "제목", sub: "", size: 0.09, color: "#ffffff", accent: "#e53935" };
  if (type === "image") return { ...common, x: 0.82, y: 0.16, size: 0.25 };
  return { ...common, x: 0.8, y: 0.2, size: 0.3, from: 0 };
}

/** The overlay is on at second `t`. */
export const isOn = (item: Overlay, t: number) => t >= item.start && t < item.end;

/** How opaque the overlay is at second `t`: its own opacity, faded in and out at its ends. */
export function alphaAt(item: Overlay, t: number): number {
  if (!isOn(item, t)) return 0;
  const inn = item.fadeIn > 0 ? Math.min(1, (t - item.start) / item.fadeIn) : 1;
  const out = item.fadeOut > 0 ? Math.min(1, (item.end - t) / item.fadeOut) : 1;
  return item.opacity * Math.max(0, Math.min(inn, out));
}

/** The seconds a counter counts up for, and the number it shows `t` seconds into the overlay (the same as server/overlays.mjs). */
export const COUNT_SECONDS = 1.5;
export function counterAt(item: Overlay, t: number): string {
  const target = Number(String(item.text ?? "").replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(target)) return item.text ?? "";
  const count = Math.min(COUNT_SECONDS, (item.end - item.start) * 0.7);
  const progress = count > 0 ? Math.min(1, Math.max(0, (t - item.start) / count)) : 1;
  const eased = 1 - (1 - progress) ** 3;
  return Number.isInteger(target) ? String(Math.round(target * eased)) : (Math.round(target * 10 * eased) / 10).toFixed(1);
}

/** The entrances of a text and how long they take (the same as server/overlays.mjs). */
export const ANIM_LABELS: Record<string, string> = { rise: "아래에서 올라옴", slide: "옆에서 밀려옴", zoom: "확대되며 나타남", blur: "흐릿하다 또렷해짐" };
export const ANIM_SECONDS = 0.5;

/** The transform and blur of a text at second `t` of the picture while it comes in (nothing once it has come in or when it has no entrance). */
export function enterStyle(item: Overlay, t: number): { transform?: string; filter?: string } {
  if (item.type !== "text" || !item.anim || !(item.anim in ANIM_LABELS)) return {};
  const p = Math.min(1, Math.max(0, (t - item.start) / Math.min(ANIM_SECONDS, (item.end - item.start) / 2)));
  if (p >= 1) return {};
  const ease = Math.sqrt(p);
  if (item.anim === "rise") return { transform: `translate(-50%, -50%) translateY(${(1 - p) * 6}cqh)` };
  if (item.anim === "slide") return { transform: `translate(-50%, -50%) translateX(${-(1 - p) * 8}cqw)` };
  if (item.anim === "zoom") return { transform: `translate(-50%, -50%) scale(${0.5 + 0.5 * ease})` };
  return { filter: `blur(${(1 - ease) * 1.9}cqh)` };
}

export const isFileOverlay = (item: Overlay) => item.type === "image" || item.type === "video";
