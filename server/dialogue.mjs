// A long spoken audio (dialogue) cut at its pauses into pieces of at most `max` seconds: each piece becomes one scene of an S2V video.
import { ffmpegFor } from "./concat.mjs";
import { runCapture } from "./post.mjs";
import { ffprobeFor } from "./probe.mjs";

/** The silences ffmpeg's silencedetect printed: [{ start, end }] in seconds. */
export function parseSilences(stderr) {
  const out = [];
  let start = null;
  for (const line of String(stderr).split(/\r?\n/)) {
    const begin = /silence_start:\s*(-?[\d.]+)/.exec(line);
    if (begin) start = Math.max(0, Number(begin[1]));
    const end = /silence_end:\s*([\d.]+)/.exec(line);
    if (end && start !== null) {
      out.push({ start, end: Number(end[1]) });
      start = null;
    }
  }
  // A silence that runs to the end of the file has no silence_end line.
  if (start !== null) out.push({ start, end: Infinity });
  return out;
}

/**
 * The pieces [{ start, end, silent }] of an audio of `duration` seconds. A pause of `gap` seconds or more (nobody speaks, as in a
 * scene where two people just look at the sky) is a piece of its own with `silent: true`, cut into equal pieces of `max` seconds at
 * most. Between such gaps the speech is cut in the middle of its pauses: each piece is `max` seconds long at most and, when a pause
 * allows it, at least `min`. A speech without any pause for `max` seconds is cut at `max` (shortcut: it may cut a word; the user
 * fixes the time in the scenario).
 */
export function planPieces(duration, silences, { max = 15, min = 2, gap = 3 } = {}) {
  const closed = silences.map((silence) => ({ start: silence.start, end: Math.min(silence.end, duration) })).filter((silence) => silence.end > silence.start);
  const gaps = closed.filter((silence) => silence.end - silence.start >= gap);
  const pauses = closed.filter((silence) => silence.end - silence.start < gap);
  const pieces = [];
  let from = 0;
  const speech = (a, b) => {
    if (b - a > 0.05) pieces.push(...planSpan(a, b, pauses, { max, min }));
  };
  for (const quiet of gaps) {
    // a little of the quiet stays with the speech on each side, so no word is clipped
    const pad = Math.min(0.2, (quiet.end - quiet.start) / 4);
    speech(from, quiet.start + pad);
    const length = quiet.end - quiet.start - 2 * pad;
    const parts = Math.max(1, Math.ceil(length / max - 0.001));
    for (let k = 0; k < parts; k += 1) pieces.push({ start: round(quiet.start + pad + (length * k) / parts), end: round(quiet.start + pad + (length * (k + 1)) / parts), silent: true });
    from = quiet.end - pad;
  }
  speech(from, duration);
  return pieces;
}

/** One stretch of speech [from, to] cut in the middle of the last pause that keeps a piece within `max` seconds. */
function planSpan(from, to, pauses, { max, min }) {
  const cuts = pauses.map((silence) => (silence.end + silence.start) / 2).filter((time) => time > from && time < to);
  const pieces = [];
  let at = from;
  while (to - at > max + 0.001) {
    const inside = cuts.filter((time) => time > at + min && time <= at + max);
    const next = inside.length > 0 ? inside[inside.length - 1] : at + max;
    pieces.push({ start: round(at), end: round(next) });
    at = next;
  }
  if (to - at > 0.05) {
    // A short rest joins the piece before it when that stays within `max`; otherwise it is a piece of its own.
    const last = pieces.at(-1);
    if (last && to - at < min && to - last.start <= max) last.end = round(to);
    else pieces.push({ start: round(at), end: round(to) });
  }
  return pieces;
}

const round = (seconds) => Math.round(seconds * 100) / 100;

/** The length in seconds of an audio file. */
export async function audioSeconds(ffmpegPath, file) {
  const { stdout } = await runCapture(ffprobeFor(ffmpegPath), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { timeoutMs: 30_000 });
  const seconds = Number(stdout.toString("utf8").trim());
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error("오디오의 길이를 읽지 못했습니다.");
  return seconds;
}

/** Pauses of an audio file (at least `pause` seconds below `noiseDb`). */
export async function findSilences(ffmpegPath, file, { noiseDb = -35, pause = 0.3 } = {}) {
  const { stderr } = await runCapture(ffmpegFor(ffmpegPath), ["-hide_banner", "-nostats", "-i", file, "-af", `silencedetect=noise=${noiseDb}dB:d=${pause}`, "-f", "null", "-"], { timeoutMs: 300_000 });
  return parseSilences(stderr);
}

/** Cuts [start, end] of `file` into a mono 16-bit WAV at `output`. */
export async function cutPiece(ffmpegPath, file, piece, output) {
  await runCapture(ffmpegFor(ffmpegPath), ["-v", "error", "-y", "-ss", String(piece.start), "-t", String(round(piece.end - piece.start)), "-i", file, "-vn", "-acodec", "pcm_s16le", output], { timeoutMs: 120_000 });
}

/** The pieces of an audio file, cut at its pauses (see planPieces). */
export async function splitAtPauses(ffmpegPath, file, options) {
  const duration = await audioSeconds(ffmpegPath, file);
  return { duration, pieces: planPieces(duration, await findSilences(ffmpegPath, file), options) };
}

/** What is said in a WAV file, read by the speech engine of SongYUE2 (one request; it takes a few seconds for a piece of 15 seconds). */
export async function transcribe(songyueUrl, file, { language = "auto", signal } = {}) {
  const { readFile } = await import("node:fs/promises");
  const audioDataUrl = `data:audio/wav;base64,${(await readFile(file)).toString("base64")}`;
  const response = await fetch(`${songyueUrl.replace(/\/$/, "")}/api/audio-tools/asr`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ audioDataUrl, language }), signal });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error ?? data?.message ?? `음성 인식에 실패했습니다(${response.status}). SongYUE2가 켜져 있고 다른 작업 중이 아닌지 확인하세요.`);
  return String(data.transcript ?? "").trim();
}

/** The second where the sound begins: how long the file is quiet at its start (0 when it starts with sound). */
export async function soundStart(ffmpegPath, file, { noiseDb = -40, pause = 0.5 } = {}) {
  const first = (await findSilences(ffmpegPath, file, { noiseDb, pause }))[0];
  return first && first.start < 0.05 && Number.isFinite(first.end) ? Math.round(first.end * 100) / 100 : 0;
}
