/** The editor's trims of video clips (see server/trims.mjs): which piece of a clip the finished video uses. */
export const TRIM_FILE = "studio/trims.json";

export interface Trim {
  /** Seconds into the clip where the used piece starts. */
  start: number;
  /** Seconds the used piece lasts. */
  length: number;
}

export interface TrimFile {
  clips: Record<string, Trim>;
}
