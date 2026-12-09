// The fonts installed on this PC, for the font choice of text overlays. Windows lists them through System.Drawing. The English family
// name is the key (the browser and ffmpeg's libass find a font by it); the name in the language of the PC is only shown.
// Korean fonts people use are put first, as the settings of SNS-Reader do.
import { execFile } from "node:child_process";

/** Families that are offered first (when they are installed), in this order. */
export const FAVOURITE_FONTS = ["Malgun Gothic", "Noto Sans KR", "NanumGothic", "Nanum Gothic", "NanumSquare", "NanumMyeongjo", "Nanum Myeongjo", "KoPub Batang", "KoPubWorld Dotum", "Gulim", "Dotum", "Batang", "Gungsuh", "Segoe UI", "Arial", "Impact", "Georgia", "Times New Roman", "Consolas"];

/** The lines "English name<TAB>local name" as { name, label } (a line without a local name shows the English one), no doubles. */
export function parseFontLines(lines) {
  const seen = new Map();
  for (const line of lines) {
    const [name, label] = String(line).split("\t").map((part) => part.trim());
    if (name && !seen.has(name)) seen.set(name, { name, label: label || name });
  }
  return [...seen.values()];
}

/** The list as shown: the favourites that exist first, then every other family in name order. */
export function orderFonts(fonts) {
  const favourites = FAVOURITE_FONTS.map((name) => fonts.find((font) => font.name === name)).filter(Boolean);
  const others = fonts.filter((font) => !favourites.includes(font)).sort((a, b) => a.label.localeCompare(b.label));
  return { favourites, others };
}

let cached = null;

/** { favourites, others } of the installed font families (read once; an empty list when this PC can not tell). */
export async function listFonts() {
  if (cached) return cached;
  if (process.platform !== "win32") return (cached = orderFonts([]));
  const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.GetName(1033) + [char]9 + $_.Name }";
  const lines = await new Promise((resolve) => {
    execFile("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { timeout: 20_000, maxBuffer: 4 << 20, windowsHide: true }, (error, stdout) => resolve(error ? [] : String(stdout).split(/\r?\n/)));
  });
  return (cached = orderFonts(parseFontLines(lines)));
}
