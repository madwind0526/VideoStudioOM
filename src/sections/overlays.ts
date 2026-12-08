/** Overlays of the editor: text and still pictures laid over the video. The file and the numbers follow server/overlays.mjs. */
export const OVERLAY_FILE = "studio/overlays.json";

export interface Overlay {
  id: string;
  type: "text" | "image";
  /** Seconds on the timeline of the joined video. */
  start: number;
  end: number;
  /** Centre of the overlay as a fraction of the picture (0-1). */
  x: number;
  y: number;
  opacity: number;
  fadeIn: number;
  fadeOut: number;
  /** Text: the words, the height of a line as a fraction of the picture height, the colour. Image: the project path, the width as a fraction of the picture width. */
  text?: string;
  image?: string;
  size: number;
  color?: string;
  bold?: boolean;
  outline?: boolean;
}

export interface OverlayFile {
  overlays: Overlay[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const newId = (type: string, list: Overlay[]) => {
  let n = list.length + 1;
  while (list.some((item) => item.id === `${type}-${n}`)) n += 1;
  return `${type}-${n}`;
};

const base = { opacity: 1, fadeIn: 0.3, fadeOut: 0.3 };

/** A new text at the playhead: 3 seconds long (or what is left of the timeline), low in the picture. */
export function newText(list: Overlay[], at: number, total: number): Overlay {
  const start = round1(Math.min(Math.max(0, at), Math.max(0, total - 1)));
  return { ...base, id: newId("text", list), type: "text", start, end: round1(Math.min(start + 3, Math.max(total, start + 1))), x: 0.5, y: 0.85, text: "글자", size: 0.06, color: "#ffffff", bold: true, outline: true };
}

/** A new picture (a project path) at the playhead, in the upper right corner. */
export function newImage(list: Overlay[], image: string, at: number, total: number): Overlay {
  const start = round1(Math.min(Math.max(0, at), Math.max(0, total - 1)));
  return { ...base, id: newId("image", list), type: "image", start, end: round1(Math.min(start + 3, Math.max(total, start + 1))), x: 0.82, y: 0.16, image, size: 0.25 };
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
