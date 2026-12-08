// The editor's non-destructive trims of video clips: which piece of a clip the finished video uses.
// studio/trims.json = { clips: { "assets/video/clip-scene-1.mp4": { start, length } } } (seconds).

export const TRIM_FILE = "studio/trims.json";

/** The trims of a stored file, cleaned: only clip paths, a start of 0 or more and a length of at least half a second. */
export function cleanTrims(data) {
  const out = {};
  for (const [name, value] of Object.entries(data?.clips ?? {})) {
    const start = Number(value?.start);
    const length = Number(value?.length);
    if (!/^assets[\\/]video[\\/]/i.test(name) || !(start >= 0) || !(length >= 0.5) || start > 36000 || length > 36000) continue;
    out[name.replace(/\\/g, "/")] = { start: Math.round(start * 1000) / 1000, length: Math.round(length * 1000) / 1000 };
  }
  return out;
}
