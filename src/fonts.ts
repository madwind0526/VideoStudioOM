import { useEffect, useState } from "react";
import { api } from "./api";

export interface FontEntry {
  /** English family name: the key (the browser and ffmpeg find the font by it). */
  name: string;
  /** The name in the language of the PC, shown in the list. */
  label: string;
}
export interface FontList {
  favourites: FontEntry[];
  others: FontEntry[];
}

let loading: Promise<FontList> | null = null;

/** The font families installed on this PC (asked of the server once). */
export function useFonts(): FontList | null {
  const [fonts, setFonts] = useState<FontList | null>(null);
  useEffect(() => {
    let alive = true;
    loading ??= api<FontList>("GET", "/api/fonts").catch(() => ({ favourites: [], others: [] }));
    void loading.then((list) => alive && setFonts(list));
    return () => {
      alive = false;
    };
  }, []);
  return fonts;
}

/**
 * How many font sizes one line of this font takes (ascent + descent per em), measured in the browser. The export sizes the words
 * by the whole line (libass), the preview by the em, so this number makes both the same size. 0 when it can not be measured.
 */
export function measureLineFactor(font: string): number {
  try {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return 0;
    ctx.font = `700 100px "${font}", "Malgun Gothic", sans-serif`;
    const m = ctx.measureText("가Ag");
    const total = (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) / 100;
    return total > 0.8 && total < 2.4 ? Math.round(total * 1000) / 1000 : 0;
  } catch {
    return 0;
  }
}
