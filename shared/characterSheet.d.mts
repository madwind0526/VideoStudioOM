export interface Design {
  layout: string;
  gender: string;
  age: number;
  height: string;
  body: string;
  appearance: string;
  outfit: string;
  palette: string;
  name: string;
  occupation: string;
  personality: string;
  notes: string;
}
export const LAYOUTS: { id: string; label: string; note: string; size: [number, number]; ratio: string }[];
export const BODY_TYPES: { id: string; label: string; text: string }[];
export const PRESETS: { id: string; label: string; gender: string; outfit: string; palette: string }[];
export const MIN_AGE: number;
export const EMPTY_DESIGN: Design;
export function designProblem(design: Design, has: { hasPortrait: boolean; hasCostume: boolean }): string;
export function designPrompt(design: Design, refs: { portrait: string; costume?: string }): string;
