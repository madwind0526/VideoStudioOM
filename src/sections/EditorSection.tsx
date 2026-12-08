import { ArrowLeftRight, ChevronLeft, ChevronRight, Eye, EyeOff, FileText, Film, Image as ImageIcon, Music, Pause, Play, Plus, Trash2, Type, Wand2, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { clipPathOf, clipStatus, defaultMode, firstImagePath, isLipSync, lastImagePath, modeOf, needsFirstPicture, pictureMoves, projectOpts, songRange, usesSong } from "../../shared/scenes.mjs";
import { api, mediaUrl, posterUrl, type MediaFile } from "../api";
import ClipPromptDialog from "../components/ClipPromptDialog";
import OverlayLayer from "../components/OverlayLayer";
import CompareView, { type CompareSource } from "../components/CompareView";
import FileNavigator from "../components/FileNavigator";
import PictureDialog from "../components/PictureDialog";
import { BIBLE_FILE, charactersIn, referenceName, type Bible } from "../bible";
import { useJsonFile } from "../useFile";
import { arrangePictures, getVersions, importImage, importVideo, LIP_SYNC_PHRASE, recipeOf, SCENE_OPTS_FILE, type Recipe, type SceneOpt, type SceneOpts } from "./mediaJobs";
import { CAMERAS, dialogueOf, refsOfScene, sceneSeconds, type SceneInput } from "./sceneJobs";
import { useEditorWork } from "./editorWork";
import { REF_ROLES, roleOf } from "./refRoles";
import { newImage, newText, OVERLAY_FILE, type Overlay, type OverlayFile } from "./overlays";
import type { SectionProps } from "./types";

const sizeLabel = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`);
const STATE_LABEL: Record<string, string> = { none: "대기", ready: "완료", stale: "수정됨" };
const LABEL_W = 64;
const RULER_STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
const MAX_AUDIO_ROWS = 4;

const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
/** 00:04 (00:04.5 with `tenths`). */
const clock = (seconds: number, tenths = false) => `${two(seconds / 60)}:${two(seconds % 60)}${tenths ? `.${Math.floor((seconds % 1) * 10)}` : ""}`;

interface Clip {
  scene: SceneInput;
  index: number;
  start: number;
  seconds: number;
  file: MediaFile | undefined;
  recipe: Recipe | null;
  state: string;
  reasons: string[];
}

interface Input {
  /** How the prompt names it: "<Picture 1>", "<Video 1>", "<Audio 1>" (none for pictures the prompt does not name). */
  tag?: string;
  label: string;
  /** What it is (the person of a character sheet, the file name). */
  name?: string;
  path: string;
  /** "slot": a first or last picture (made, imported or deleted here); "ref": a reference picture; "video": a reference video; "audio": the song piece. */
  kind: "slot" | "ref" | "video" | "audio";
  shared?: boolean;
  /** R2V references: what the picture is for (id of REF_ROLES). */
  role?: string;
}

const MODE_NOTES: Record<string, string> = {
  t2v: "입력 이미지 없이 글(프롬프트)만으로 만듭니다. 앞 클립이 있으면 그 마지막 장면에서 이어 갑니다.",
  i2v: "첫 이미지 한 장에서 시작합니다. 첫 이미지는 인물 참조로 만듭니다.",
  fl2v: "첫 이미지와 끝 이미지 두 장 사이를 영상으로 이어 줍니다.",
  r2v: "참조 이미지(여러 장)와 필요하면 참조 영상 하나를 넣습니다. 프롬프트에서 <Picture N>으로 불러 씁니다.",
  lipsync: "참조 이미지(여러 장)와 아래 음악 트랙만 씁니다(대사 오디오는 넣지 않습니다). 프롬프트에 '입 모양이 음악과 잘 맞는 립싱크'라는 문장이 항상 들어갑니다.",
  s2v: "첫 이미지(얼굴)와 이 장면의 대사 오디오로 만듭니다. 아래 오디오 트랙(음악)은 쓰지 않습니다.",
};
const MODE_NAMES: Record<string, string> = { t2v: "T2V 글만", i2v: "I2V 첫 이미지", fl2v: "FL2V 첫·끝 이미지", r2v: "R2V 참조 이미지·영상", lipsync: "립싱크 참조 이미지+음악", s2v: "S2V 첫 이미지+대사 오디오" };
/** The ways a project can make its clips, in the order of the selector (one for the whole project). */
const PROJECT_MODES = ["t2v", "i2v", "fl2v", "r2v", "lipsync", "s2v"] as const;
/** The project's way as the selector names it (lip sync and S2V are settings of their own: the video mode LIPSYNC, the audio source s2v). */
const projectModeOf = (defaults: { videoMode: string; audioSource: string }): string => (defaults.audioSource === "s2v" ? "s2v" : (PROJECT_MODES.find((item) => item === defaults.videoMode.toLowerCase()) ?? "r2v"));

/**
 * What the clip is made from, by the way the project makes its clips. Items with a `tag` are the ones the prompt names (<Picture 1> is
 * the first picture of an FL2V/I2V/S2V clip, <Picture 1..N> the references of an R2V clip in their order), so the user can write them in the prompt.
 */
function inputsOf(clip: Clip, mode: string, lip: boolean, pictures: { first: string | null; last: string | null; sharedFirst: boolean; sharedLast: boolean }, refs: string[], refVideo: string | undefined, bible: Bible | null | undefined, song: [number, number] | null, speech: string | undefined, roleFor: (path: string) => string): { items: Input[]; note: string } {
  const items: Input[] = [];
  if (mode === "r2v") {
    refs.forEach((path, i) => items.push({ tag: `<Picture ${i + 1}>`, label: `참조 ${i + 1}`, name: referenceName(bible, path), path, kind: "ref", role: roleFor(path) }));
    if (refVideo) items.push({ tag: "<Video 1>", label: "참조 영상", name: refVideo.replace(/^assets\/video\//, ""), path: refVideo, kind: "video" });
    if (song) items.push({ tag: "<Audio 1>", label: lip ? "음악 구간 (립싱크)" : "노래 구간", name: `${clock(song[0])}–${clock(song[0] + song[1])}`, path: "", kind: "audio" });
  } else if (mode === "s2v") {
    if (pictures.first) items.push({ tag: "<Picture 1>", label: "첫 이미지", path: pictures.first, kind: "slot", shared: pictures.sharedFirst });
    items.push({ tag: "<Audio 1>", label: "대사 오디오", name: speech ? speech.replace(/^assets\/audio\//, "") : "없음 (고르거나 오디오 탭에서 만드세요)", path: speech ?? "", kind: "audio" });
  } else if (mode !== "t2v") {
    const picture = (n: number) => `<Picture ${n}>`;
    if (pictures.first) items.push({ tag: picture(1), label: "첫 이미지", path: pictures.first, kind: "slot", shared: pictures.sharedFirst });
    if (pictures.last) items.push({ tag: picture(2), label: "끝 이미지", path: pictures.last, kind: "slot", shared: pictures.sharedLast });
    if (mode === "i2v") refs.forEach((path, i) => items.push({ label: `첫 이미지 참조 ${i + 1}`, name: referenceName(bible, path), path, kind: "ref" }));
  }
  const chained = (mode === "i2v" || mode === "s2v") && !pictures.first;
  const noMusic = lip && !song ? " 음악 파일이 없습니다. 시작 화면의 노래 파일을 먼저 고르세요." : "";
  return { items, note: `${MODE_NOTES[lip ? "lipsync" : mode] ?? ""}${chained ? " 이 장면은 앞 클립의 마지막 장면에서 이어 갑니다." : ""}${noMusic}` };
}

const waves = new Map<string, Promise<{ seconds: number; peaks: number[] }>>();
/** Peaks of an audio file (made by the server once); kept per file and version so that a redraw does not ask again. */
function useWaveform(projectId: string, file: MediaFile) {
  const [data, setData] = useState<{ seconds: number; peaks: number[] } | null>(null);
  useEffect(() => {
    const key = `${projectId}|${file.path}|${file.mtimeMs}`;
    let alive = true;
    if (!waves.has(key)) waves.set(key, api<{ seconds: number; peaks: number[] }>("GET", `/api/projects/${encodeURIComponent(projectId)}/waveform?path=${encodeURIComponent(file.path)}`));
    waves.get(key)!.then((value) => alive && setData(value)).catch(() => {
      waves.delete(key);
      if (alive) setData({ seconds: 0, peaks: [] });
    });
    return () => {
      alive = false;
    };
  }, [projectId, file.path, file.mtimeMs]);
  return data;
}

/** The real waveform of an audio file, as wide as its seconds (up to `limit` seconds) at `pxPerSecond`. */
function Wave({ projectId, file, pxPerSecond, limit, onSeconds }: { projectId: string; file: MediaFile; pxPerSecond: number; limit: number; onSeconds: (seconds: number) => void }) {
  const data = useWaveform(projectId, file);
  const canvas = useRef<HTMLCanvasElement>(null);
  const seconds = data ? Math.min(data.seconds, limit) : 0;
  const width = Math.max(1, Math.round(seconds * pxPerSecond));
  useEffect(() => {
    if (data) onSeconds(data.seconds);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx || !data || data.peaks.length === 0) return;
    el.width = Math.min(width, 8000);
    ctx.clearRect(0, 0, el.width, el.height);
    ctx.fillStyle = getComputedStyle(el).color;
    const mid = el.height / 2;
    for (let x = 0; x < el.width; x += 1) {
      const from = Math.floor((x / el.width) * seconds * (data.peaks.length / data.seconds));
      const to = Math.max(from + 1, Math.floor(((x + 1) / el.width) * seconds * (data.peaks.length / data.seconds)));
      let peak = 0;
      for (let i = from; i < to && i < data.peaks.length; i += 1) peak = Math.max(peak, data.peaks[i]);
      const h = Math.max(1, (peak / 255) * el.height * 0.92);
      ctx.fillRect(x, mid - h / 2, 1, h);
    }
  }, [data, width, seconds]);
  if (!data) return <span className="muted ed-none">파형을 만드는 중...</span>;
  return <canvas ref={canvas} className="ed-wave" height={40} style={{ width }} />;
}

/** The editor: one block per scene on a timeline (overlay, video, reference video, prompt, camera, audio), the picked clip above it. */
export default function EditorSection(props: SectionProps) {
  const { project, detail, view, notify } = props;
  const plan = useJsonFile<{ scenes?: SceneInput[] }>(project.id, "artifacts/scene_plan.json", notify).data;
  const optsFile = useJsonFile<SceneOpts>(project.id, SCENE_OPTS_FILE, notify);
  const bible = useJsonFile<Bible>(project.id, BIBLE_FILE, notify).data;
  const [picked, setPicked] = useState(0);
  const [pxPerSecond, setPxPerSecond] = useState(40);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [audioSeconds, setAudioSeconds] = useState<Record<string, number>>({});
  const [info, setInfo] = useState<{ path: string; width: number | null; height: number | null; fps: number | null; seconds: number | null; codec: string | null } | null>(null);
  // Dialogs: the picture of a slot, the file browser (for a slot or a reference), the prompt of the picked clip.
  const [viewing, setViewing] = useState<string | null>(null);
  const [picking, setPicking] = useState<{ kind: "slot" | "ref" | "video" | "overlay"; path: string } | null>(null);
  const [editingPrompt, setEditingPrompt] = useState(false);
  // Compare view: the reference video or another version beside the clip.
  // Overlays (text, pictures) laid over the video: kept in studio/overlays.json, picked by id.
  const overlayFile = useJsonFile<OverlayFile>(project.id, OVERLAY_FILE, notify);
  const [selOverlay, setSelOverlay] = useState<string | null>(null);
  const [ratio, setRatio] = useState(16 / 9);
  const [comparing, setComparing] = useState(false);
  const [compareMode, setCompareMode] = useState<"side" | "wipe">("side");
  const [versions, setVersions] = useState<{ path: string; entry: Awaited<ReturnType<typeof getVersions>> } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // What the next video element has to do once it is loaded: go to this second, and go on playing.
  const pending = useRef<{ at: number; play: boolean } | null>(null);

  const images = detail?.media.images ?? [];
  const videos = detail?.media.videos ?? [];
  const audio = (detail?.media.audio ?? []).slice(0, MAX_AUDIO_ROWS);
  const scenes = plan?.scenes ?? [];
  const opts = projectOpts(optsFile.data, view?.effective.defaults) as SceneOpts;
  const setOpt = (id: string, patch: Partial<SceneOpt>) => optsFile.setData({ ...(optsFile.data ?? {}), [id]: { ...(optsFile.data?.[id] ?? {}), ...patch } } as SceneOpts);
  const work = useEditorWork({ props, scenes, opts, setOpt, bible, images, videos });

  // Edits of the scene options (prompt, camera, references) are saved a moment after the last one.
  useEffect(() => {
    if (!optsFile.dirty || optsFile.saving) return;
    const timer = setTimeout(() => void optsFile.save(), 600);
    return () => clearTimeout(timer);
  }, [optsFile.data, optsFile.dirty, optsFile.saving]); // eslint-disable-line react-hooks/exhaustive-deps

  const overlays = overlayFile.data?.overlays ?? [];
  const setOverlays = (list: Overlay[]) => overlayFile.setData({ overlays: list });
  const patchOverlay = (id: string, patch: Partial<Overlay>) => setOverlays(overlays.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  useEffect(() => {
    if (!overlayFile.dirty || overlayFile.saving) return;
    const timer = setTimeout(() => void overlayFile.save(), 600);
    return () => clearTimeout(timer);
  }, [overlayFile.data, overlayFile.dirty, overlayFile.saving]); // eslint-disable-line react-hooks/exhaustive-deps

  const clips: Clip[] = useMemo(() => {
    let start = 0;
    return scenes.map((scene, index) => {
      const seconds = sceneSeconds(scene);
      const file = videos.find((item) => item.path === clipPathOf(scene.id));
      const status = clipStatus({ scene, index, scenes, opts, videos, images });
      const clip: Clip = { scene, index, start, seconds, file, recipe: recipeOf(file?.record), state: status.state, reasons: status.reasons };
      start += seconds;
      return clip;
    });
  }, [scenes, videos, images, opts]);

  const total = clips.reduce((sum, clip) => sum + clip.seconds, 0);
  const clip = clips[Math.min(picked, Math.max(0, clips.length - 1))];
  const clipRef = useRef(clip);
  clipRef.current = clip;

  // While a clip plays, the playhead follows its video every frame.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const el = video.current;
      if (el && clipRef.current) setTime(clipRef.current.start + el.currentTime);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  // Size, length and frame rate of the picked clip, read by the server (ffprobe).
  useEffect(() => {
    const file = clip?.file;
    if (!file) return;
    let alive = true;
    api<{ info: NonNullable<typeof info> }>("GET", `/api/projects/${encodeURIComponent(project.id)}/info?path=${encodeURIComponent(file.path)}`)
      .then((data) => alive && setInfo({ ...data.info, path: file.path }))
      .catch(() => alive && setInfo(null));
    return () => {
      alive = false;
    };
  }, [project.id, clip?.file?.path, clip?.file?.mtimeMs]); // eslint-disable-line react-hooks/exhaustive-deps

  // The versions of the picked clip, read when the compare view is open.
  useEffect(() => {
    const file = clip?.file;
    if (!comparing || !file) return;
    let alive = true;
    getVersions(project.id, file.path)
      .then((entry) => alive && setVersions({ path: file.path, entry }))
      .catch(() => alive && setVersions(null));
    return () => {
      alive = false;
    };
  }, [comparing, project.id, clip?.file?.path, clip?.file?.mtimeMs]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!plan) return <div className="section"><p className="muted">시나리오를 불러오는 중입니다...</p></div>;
  if (scenes.length === 0) return <div className="section"><p className="muted">시나리오의 장면이 없습니다. 시나리오와 대본을 먼저 만드세요.</p></div>;

  /** Puts the playhead at `t` seconds of the timeline: picks the clip there and moves its video to the same moment. */
  function seek(t: number) {
    const at = Math.min(Math.max(0, t), Math.max(0, total - 0.01));
    const target = clips.find((item) => at >= item.start && at < item.start + item.seconds) ?? clips[clips.length - 1];
    setTime(at);
    if (target.index === clip.index) {
      if (video.current) video.current.currentTime = at - target.start;
      return;
    }
    pending.current = { at: at - target.start, play: playing };
    setPicked(target.index);
  }

  /** The video of the picked clip reached its end: the next clip goes on playing. */
  function ended() {
    const next = clips.find((item) => item.index > clip.index && item.file);
    if (!next) return setPlaying(false);
    pending.current = { at: 0, play: true };
    setTime(next.start);
    setPicked(next.index);
  }

  function togglePlay() {
    const el = video.current;
    if (!el) return;
    if (el.paused) void el.play();
    else el.pause();
  }

  const seekFrom = (event: ReactPointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    seek((event.clientX - box.left - LABEL_W) / pxPerSecond);
  };
  const scrub = (event: ReactPointerEvent<HTMLElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    seekFrom(event);
  };

  function fit() {
    const width = scroller.current?.clientWidth;
    if (width && total > 0) setPxPerSecond(Math.min(120, Math.max(10, Math.floor((width - LABEL_W - 24) / total))));
  }

  const mode = modeOf(opts, clip.scene);
  const projectMode = view ? projectModeOf(view.effective.defaults) : mode;
  const lip = isLipSync(opts);
  const speech = dialogueOf(opts, clip.scene, detail?.media.audio);
  const firstPath = needsFirstPicture(opts, clip.scene, clip.index) ? firstImagePath(clip.index) : null;
  const lastPath = mode === "fl2v" ? lastImagePath(scenes, opts, clip.index) : null;
  const pictures = {
    first: firstPath,
    last: lastPath,
    sharedFirst: Boolean(firstPath) && clip.index > 0 && modeOf(opts, scenes[clip.index - 1]) === "fl2v" && lastImagePath(scenes, opts, clip.index - 1) === firstPath,
    sharedLast: Boolean(lastPath) && clip.index < scenes.length - 1 && lastPath === firstImagePath(clip.index + 1),
  };
  const refs = refsOfScene({ bible, images, opts }, clip.scene);
  const songFile = view?.effective.defaults.songFile ?? "";
  const song = songFile && usesSong(opts, clip.scene, songFile, charactersIn(bible, clip.scene.description ?? "").length > 0) ? (songRange(clip.scene, clip.seconds) as [number, number]) : null;
  const refVideo = opts[clip.scene.id]?.refVideo ?? clip.recipe?.refVideo;
  const { items: inputs, note: modeNote } = inputsOf(clip, mode, lip, pictures, refs, refVideo, bible, song, speech, (path) => roleOf(opts[clip.scene.id], bible, path));
  /**
   * Changes the way the whole project makes its clips (a project setting, not a choice per clip). The picture files are named by clip
   * number, so the pictures the new way needs are moved to their places first (the same move the scenario tab does when it saves; a
   * picture no longer used is put aside in assets/versions). S2V is the audio source "s2v"; leaving it sets the source back to "input".
   */
  async function changeProjectMode(next: string) {
    if (!view || !props.onUpdateSettings || next === projectMode) return;
    if (videos.some((file) => file.path.startsWith("assets/video/")) && !window.confirm("이미 만든 영상이 있습니다. 영상 방식을 바꾸면 앞으로 만드는 영상부터 새 방식을 따릅니다. 바꿀까요?")) return;
    const now = view.effective.defaults;
    // S2V is the audio source "s2v"; every other way is a video mode (lip sync is LIPSYNC) with the audio source back at "input" when it was s2v.
    const patch = next === "s2v" ? { audioSource: "s2v" } : { videoMode: next.toUpperCase(), audioSource: now.audioSource === "s2v" ? "input" : now.audioSource };
    const after = { ...now, ...patch };
    try {
      const afterOpts = projectOpts(optsFile.data, after) as SceneOpts;
      const { moves, clips: moved } = pictureMoves(scenes, opts, scenes, afterOpts);
      const exists = (path: string | null) => path !== null && images.some((image) => image.path === path);
      if (moves.some((move: { from: string | null; to: string | null }) => move.from !== move.to && (exists(move.from) || exists(move.to)))) await arrangePictures(project.id, { moves, clips: moved });
      const error = await props.onUpdateSettings({ set: { defaults: patch } });
      if (error) return notify(error);
      props.onJobsChanged();
    } catch (e) {
      notify(e instanceof Error ? e.message : "영상 방식을 바꾸지 못했습니다.");
    }
  }

  const hasRefVideo = clips.some((item) => item.recipe?.refVideo);
  const camera = (item: Clip) => CAMERAS.find((entry) => entry.id === opts[item.scene.id]?.camera)?.label ?? "";
  const promptOf = (item: Clip) => opts[item.scene.id]?.prompt ?? item.recipe?.prompt ?? "";
  const shown = info && clip.file && info.path === clip.file.path ? info : null;
  const px = pxPerSecond;
  const laneWidth = total * px;
  /** What the compare view can show: the reference video, and every version of the clip (the one in use is the right side by default). */
  const compare = (() => {
    if (!comparing || !clip.file) return null;
    const entry = versions?.path === clip.file.path ? versions.entry : null;
    const list: CompareSource[] = [];
    if (refVideo) list.push({ id: "ref", label: "참조", src: mediaUrl(project.id, refVideo) });
    const all = entry && entry.versions.length > 0 ? entry.versions : [{ id: "v1", file: clip.file.path, record: null, createdAt: clip.file.mtimeMs }];
    const current = entry?.selected ?? all[0].id;
    for (const version of all) list.push({ id: version.id, label: version.id === current ? "생성" : version.id, src: mediaUrl(project.id, version.file, version.id === current ? clip.file.mtimeMs : version.createdAt) });
    const others = all.filter((version) => version.id !== current);
    const left = refVideo ? "ref" : (others[others.length - 1]?.id ?? null);
    return left ? { list, left, right: current } : { list, left: null, right: current };
  })();
  const overlay = overlays.find((item) => item.id === selOverlay) ?? null;
  /** One number of the overlay editor; values are kept inside their limits. */
  const numField = (label: string, value: number, onChange: (value: number) => void, min: number, max: number, step: number) => (
    <label key={label}>
      {label}
      <input type="number" min={min} max={max} step={step} value={Math.round(value * 100) / 100} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && onChange(Math.min(max, Math.max(min, e.target.valueAsNumber)))} />
    </label>
  );
  const busy = work.running || work.working !== null;

  // Progress of the job that is making a clip or a picture right now (the queue only tells how many wait).
  const current = props.jobs.current;
  const percent = current?.progress && current.progress.max > 0 ? Math.round((current.progress.value / current.progress.max) * 100) : 0;
  const clipPercent = (item: Clip): number | null => {
    const out = current?.meta.output;
    const name = clipPathOf(item.scene.id).slice("assets/video/".length, -4);
    return out && (out === clipPathOf(item.scene.id) || out.startsWith(`assets/versions/${name}-`)) ? percent : null;
  };
  const slotMaking = (path: string) => {
    const out = current?.meta.output;
    return Boolean(out && (out === path || out.startsWith(`assets/versions/${path.slice("assets/images/".length, -4)}-`)));
  };

  const step = RULER_STEPS.find((value) => value * px >= 70) ?? 300;
  const ticks: number[] = [];
  for (let t = 0; t <= total + 1e-6; t += step / 5) ticks.push(Math.round(t * 100) / 100);

  /** A track: the label with an eye (hides the track) on the left, the lane with its blocks on the right. */
  const track = (id: string, label: string, className: string, content: ReactNode, tall = false) => {
    const off = hidden.has(id);
    return (
      <div className={`ed-row ${tall ? "tall" : ""}`} key={id}>
        <span className="ed-label">
          <b>{label}</b>
          <button type="button" aria-label={off ? "줄 보이기" : "줄 숨기기"} title={off ? "줄 보이기" : "줄 숨기기"} onClick={() => setHidden((now) => new Set(off ? [...now].filter((x) => x !== id) : [...now, id]))}>
            {off ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        </span>
        <div className={`ed-lane ${className} ${off ? "off" : ""}`} style={{ width: laneWidth }} onPointerDown={(e) => !(e.target as HTMLElement).closest("button.ed-block") && scrub(e)} onPointerMove={(e) => e.buttons === 1 && !(e.target as HTMLElement).closest("button.ed-block") && seekFrom(e)}>
          {!off && content}
        </div>
      </div>
    );
  };

  /** One block per clip, as wide as the clip is long, with a header (name and length) like a timeline editor. `open` also runs on a click. */
  const blocks = (body: (item: Clip) => ReactNode, header: (item: Clip) => string, open?: () => void) =>
    clips.map((item) => (
      <button
        key={item.index}
        type="button"
        className={`ed-block ${item.state} ${item.index === clip.index ? "on" : ""}`}
        style={{ left: item.start * px, width: Math.max(24, item.seconds * px - 1) }}
        onClick={() => {
          seek(item.start);
          open?.();
        }}
        title={item.scene.description}
      >
        <span className="ed-bh">{header(item)}</span>
        <span className="ed-bb">{body(item)}</span>
      </button>
    ));
  const head = (item: Clip) => `${item.scene.id} ${item.seconds}s`;
  const strip = (path: string) => ({ backgroundImage: `url(${posterUrl(project.id, path)})` });

  const videoBody = (item: Clip) => {
    const pct = clipPercent(item);
    return (
      <>
        {item.file ? <span className="ed-film" style={strip(item.file.path)} /> : <span className="ed-wait">{STATE_LABEL[item.state]}</span>}
        {pct !== null && (
          <span className="ed-prog">
            <i style={{ width: `${pct}%` }} />
            <em>만드는 중 {pct}%</em>
          </span>
        )}
      </>
    );
  };

  const pictureDialogSrc = viewing ? (images.some((file) => file.path === viewing) ? mediaUrl(project.id, viewing, images.find((file) => file.path === viewing)?.mtimeMs) : null) : null;
  const setRefs = (list: string[]) => setOpt(clip.scene.id, { refs: list });

  return (
    <div className="section editor">
      <div className="ed-mode">
        <label htmlFor="ed-mode">영상 방식</label>
        <select id="ed-mode" value={projectMode} disabled={busy || !view || !props.onUpdateSettings} onChange={(e) => void changeProjectMode(e.target.value)} title="영상을 만드는 방식은 프로젝트 전체에서 하나입니다. 방식에 따라 클립마다 넣는 입력이 달라집니다.">
          {PROJECT_MODES.map((item) => (
            <option key={item} value={item}>
              {MODE_NAMES[item]}
            </option>
          ))}
        </select>
        <span className="hint">프로젝트 전체에 하나입니다. 방식에 맞는 입력만 아래에 나옵니다.</span>
      </div>
      <div className="ed-top">
        <aside className="ed-side">
          <h3>입력 · {MODE_NAMES[lip ? "lipsync" : mode] ?? mode.toUpperCase()}</h3>
          <p className="hint">{modeNote}</p>
          <button type="button" className="btn ed-allpics" disabled={busy || work.missingImages === 0 || !view} title="모든 장면에서 시작·끝 이미지가 없는 것을 장면 글로 차례로 만듭니다. 한 장만 만들려면 아래 이미지를 누르세요." onClick={() => void work.makeMissingSlots()}>
            <ImageIcon size={14} /> 없는 이미지 모두 만들기 ({work.missingImages})
          </button>
          {inputs.length === 0 ? (
            <p className="muted">이 방식에는 넣는 입력이 없습니다.</p>
          ) : (
            <ul className="ed-inputs">
              {inputs.map((item, at) => {
                const file = images.find((entry) => entry.path === item.path);
                const making = item.kind === "slot" && slotMaking(item.path);
                const refAt = item.kind === "ref" ? refs.indexOf(item.path) : -1;
                const move = (by: number) => {
                  const next = [...refs];
                  [next[refAt], next[refAt + by]] = [next[refAt + by], next[refAt]];
                  setRefs(next);
                };
                return (
                  <li key={`${item.tag ?? item.label}/${item.path}/${at}`}>
                    {item.kind === "audio" ? (
                      <span className="ed-input ed-audio-tile">
                        <Music size={20} />
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="ed-input"
                        title={item.kind === "slot" ? `${item.path.replace("assets/images/", "")}: 눌러서 보기·새로 만들기·파일에서 읽기${item.shared ? " (앞뒤 클립이 함께 쓰는 이미지)" : ""}` : item.path}
                        disabled={item.kind === "video"}
                        onClick={() => (item.kind === "slot" ? setViewing(item.path) : undefined)}
                      >
                        {item.kind === "video" ? <img src={posterUrl(project.id, item.path)} alt={item.label} loading="lazy" /> : file ? <img src={mediaUrl(project.id, item.path, file.mtimeMs)} alt={item.label} loading="lazy" /> : <span className="ed-empty">{making ? "만드는 중" : "없음"}</span>}
                      </button>
                    )}
                    {(item.kind === "ref" || item.kind === "video" || (item.kind === "slot" && file)) && (
                      <button
                        type="button"
                        className="ed-x"
                        aria-label={`${item.label} 지우기`}
                        title={item.kind === "video" ? "참조 영상 빼기" : item.kind === "ref" ? "참조에서 빼기 (모두 빼면 장면 글의 인물 시트가 자동으로 쓰입니다)" : "이미지 지우기 (휴지통으로 이동)"}
                        disabled={busy}
                        onClick={() => {
                          if (item.kind === "ref") return setRefs(refs.filter((path) => path !== item.path));
                          if (item.kind === "video") return setOpt(clip.scene.id, { refVideo: undefined });
                          if (window.confirm(`${item.label}를 지울까요?${item.shared ? " 앞뒤 클립이 함께 쓰는 이미지입니다." : ""} (휴지통으로 이동)`)) void work.removeImage(item.path);
                        }}
                      >
                        <X size={12} />
                      </button>
                    )}
                    {mode === "r2v" && item.kind === "ref" && (
                      <span className="ed-mv" title="번호(순서)를 바꿉니다. 프롬프트의 <Picture N>이 이 순서를 따릅니다.">
                        <button type="button" aria-label="앞으로" disabled={busy || refAt <= 0} onClick={() => move(-1)}>
                          <ChevronLeft size={12} />
                        </button>
                        <button type="button" aria-label="뒤로" disabled={busy || refAt < 0 || refAt >= refs.length - 1} onClick={() => move(1)}>
                          <ChevronRight size={12} />
                        </button>
                      </span>
                    )}
                    {item.tag && <code className="ed-tag">{item.tag}</code>}
                    <span>
                      {item.label}
                      {item.shared ? " ↔" : ""}
                    </span>
                    {item.name && <span className="ed-name">{item.name}</span>}
                    {item.role && (
                      <select className="ed-role" value={item.role} disabled={busy} aria-label={`${item.label} 역할`} title="이 이미지를 어디에 쓰는지: 인물(얼굴·머리·체형), 옷, 포즈, 배경 ... 프롬프트 메이커가 역할대로 씁니다." onChange={(e) => setOpt(clip.scene.id, { refRoles: { ...(optsFile.data?.[clip.scene.id]?.refRoles ?? {}), [item.path]: e.target.value } })}>
                        {REF_ROLES.map((role) => (
                          <option key={role.id} value={role.id}>
                            {role.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </li>
                );
              })}
              {(mode === "r2v" || mode === "i2v") && (
                <li>
                  <button type="button" className="ed-input ed-add" title="참조 이미지 추가 (파일에서 읽기)" disabled={busy || refs.length >= 9} onClick={() => setPicking({ kind: "ref", path: "" })}>
                    <Plus size={18} />
                  </button>
                  <span>참조 이미지 추가</span>
                </li>
              )}
              {mode === "s2v" && (
                <li className="ed-wide">
                  <select value={opts[clip.scene.id]?.audio ?? ""} disabled={busy} aria-label="대사 오디오" onChange={(e) => setOpt(clip.scene.id, { audio: e.target.value || undefined })} title="이 장면에 쓸 대사 오디오. 비워 두면 장면의 대본 구간 음성(assets/audio/<구간>.wav)을 씁니다.">
                    <option value="">대본 구간의 음성 (자동)</option>
                    {(detail?.media.audio ?? []).filter((file) => file.path.startsWith("assets/audio/")).map((file) => (
                      <option key={file.path} value={file.path}>
                        {file.path.replace(/^assets\/audio\//, "")}
                      </option>
                    ))}
                  </select>
                </li>
              )}
              {mode === "r2v" && !refVideo && (
                <li>
                  <button type="button" className="ed-input ed-add" title="참조 영상 추가 (파일에서 읽기). 이 영상의 움직임과 카메라를 따라 만듭니다." disabled={busy} onClick={() => setPicking({ kind: "video", path: "" })}>
                    <Film size={18} />
                  </button>
                  <span>참조 영상 추가</span>
                </li>
              )}
            </ul>
          )}
        </aside>

        <div className="ed-center">
          <div className="ed-preview">
            {comparing && compare ? (
              compare.left ? (
                <CompareView key={`${clip.file?.path}/${compare.list.length}`} sources={compare.list} initialLeft={compare.left} initialRight={compare.right} mode={compareMode} />
              ) : (
                <p className="muted ed-pad">비교할 영상이 없습니다. 참조 영상을 넣거나(R2V), 영상을 다시 만들어 다른 버전을 만드세요.</p>
              )
            ) : clip.file ? (
              <div className="ed-stage" style={{ aspectRatio: String(ratio), width: `min(100%, ${Math.round(560 * ratio)}px)` }}>
                <video
                  ref={video}
                  key={clip.file.path + clip.file.mtimeMs}
                  src={mediaUrl(project.id, clip.file.path, clip.file.mtimeMs)}
                  controls
                  onLoadedMetadata={(e) => {
                    const el = e.currentTarget;
                    if (el.videoWidth > 0) setRatio(el.videoWidth / el.videoHeight);
                    const job = pending.current;
                    pending.current = null;
                    if (job) {
                      el.currentTime = job.at;
                      if (job.play) void el.play();
                    }
                  }}
                  onPlay={() => setPlaying(true)}
                  onPause={() => !video.current?.ended && setPlaying(false)}
                  onSeeked={(e) => setTime(clip.start + e.currentTarget.currentTime)}
                  onEnded={ended}
                />
                <OverlayLayer projectId={project.id} overlays={overlays} time={time} selected={selOverlay} onSelect={setSelOverlay} onMove={(id, x, y) => patchOverlay(id, { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 })} />
              </div>
            ) : (
              <p className="muted">아직 영상이 없습니다. ({STATE_LABEL[clip.state]})</p>
            )}
          </div>
          {clip.file && (
            <div className="ed-opts" role="group" aria-label="비교 보기">
              <label title="참조 영상이나 다른 버전과 나란히 비교합니다">
                <input type="checkbox" checked={comparing} onChange={(e) => { setPlaying(false); setComparing(e.target.checked); }} /> 비교
              </label>
              <span className="ed-opts-mode" role="group" aria-label="보기 방식">
                <button type="button" disabled={!comparing} className={`chip-btn ${compareMode === "side" ? "on" : ""}`} onClick={() => setCompareMode("side")}>
                  나란히
                </button>
                <button type="button" disabled={!comparing} className={`chip-btn ${compareMode === "wipe" ? "on" : ""}`} onClick={() => setCompareMode("wipe")}>
                  겹쳐서
                </button>
              </span>
            </div>
          )}
        </div>

        <aside className="ed-side">
          {overlay && (
            <section className="ed-ov">
              <h3>오버레이 · {overlay.type === "text" ? "글자" : "그림"}</h3>
              {overlay.type === "text" ? (
                <>
                  <textarea rows={2} value={overlay.text ?? ""} aria-label="글자" onChange={(e) => patchOverlay(overlay.id, { text: e.target.value })} />
                  <div className="ed-ov-grid">
                    {numField("크기(%)", overlay.size * 100, (v) => patchOverlay(overlay.id, { size: v / 100 }), 1, 50, 0.5)}
                    <label>
                      색 <input type="color" value={overlay.color ?? "#ffffff"} onChange={(e) => patchOverlay(overlay.id, { color: e.target.value })} />
                    </label>
                    <label>
                      <input type="checkbox" checked={overlay.bold !== false} onChange={(e) => patchOverlay(overlay.id, { bold: e.target.checked })} /> 굵게
                    </label>
                    <label>
                      <input type="checkbox" checked={overlay.outline !== false} onChange={(e) => patchOverlay(overlay.id, { outline: e.target.checked })} /> 외곽선
                    </label>
                  </div>
                </>
              ) : (
                <div className="ed-ov-grid">{numField("너비(%)", overlay.size * 100, (v) => patchOverlay(overlay.id, { size: v / 100 }), 2, 100, 1)}</div>
              )}
              <div className="ed-ov-grid">
                {numField("시작(초)", overlay.start, (v) => patchOverlay(overlay.id, { start: v, end: Math.max(overlay.end, v + 0.1) }), 0, 36000, 0.1)}
                {numField("끝(초)", overlay.end, (v) => patchOverlay(overlay.id, { end: Math.max(v, overlay.start + 0.1) }), 0, 36000, 0.1)}
                {numField("나타남(초)", overlay.fadeIn, (v) => patchOverlay(overlay.id, { fadeIn: v }), 0, 10, 0.1)}
                {numField("사라짐(초)", overlay.fadeOut, (v) => patchOverlay(overlay.id, { fadeOut: v }), 0, 10, 0.1)}
                {numField("투명도(%)", overlay.opacity * 100, (v) => patchOverlay(overlay.id, { opacity: v / 100 }), 0, 100, 5)}
                {numField("가로 위치(%)", overlay.x * 100, (v) => patchOverlay(overlay.id, { x: v / 100 }), 0, 100, 1)}
                {numField("세로 위치(%)", overlay.y * 100, (v) => patchOverlay(overlay.id, { y: v / 100 }), 0, 100, 1)}
              </div>
              <p className="hint">미리보기에서 끌어서 옮기고, P1 줄의 블록을 끌어서 시간을 옮깁니다.</p>
              <button type="button" className="btn" onClick={() => { setOverlays(overlays.filter((item) => item.id !== overlay.id)); setSelOverlay(null); }}>
                <Trash2 size={14} /> 오버레이 지우기
              </button>
            </section>
          )}
          <h3>클립 정보</h3>
          <dl className="ed-info">
            <dt>장면</dt>
            <dd>{clip.scene.id}</dd>
            <dt>방식</dt>
            <dd>{MODE_NAMES[mode] ?? mode.toUpperCase()}</dd>
            <dt>계획 길이</dt>
            <dd>{clip.seconds}초</dd>
            <dt>상태</dt>
            <dd>{STATE_LABEL[clip.state]}</dd>
            {clip.reasons.length > 0 && <><dt>이유</dt><dd>{clip.reasons.join(", ")}</dd></>}
            {clip.file && (
              <>
                <dt>영상 크기</dt>
                <dd>{shown?.width ? `${shown.width}×${shown.height}` : "—"}</dd>
                <dt>실제 길이</dt>
                <dd>{shown?.seconds != null ? `${shown.seconds.toFixed(1)}초` : "—"}</dd>
                <dt>FPS</dt>
                <dd>{shown?.fps ?? "—"}</dd>
                <dt>코덱</dt>
                <dd>{shown?.codec ?? "—"}</dd>
                <dt>파일</dt>
                <dd>{sizeLabel(clip.file.size)}</dd>
              </>
            )}
          </dl>
          <h3>카메라</h3>
          <div className="ed-cams">
            {CAMERAS.map((entry) => (
              <button key={entry.id} type="button" className={`chip-btn ${opts[clip.scene.id]?.camera === entry.id ? "on" : ""}`} title={entry.phrase} onClick={() => setOpt(clip.scene.id, { camera: opts[clip.scene.id]?.camera === entry.id ? undefined : entry.id })}>
                {entry.label}
              </button>
            ))}
          </div>
          <p className="hint">고른 움직임은 다음에 영상을 만들 때 프롬프트에 들어갑니다.</p>
          <h3>프롬프트</h3>
          <p className="ed-prompt">{promptOf(clip) || clip.scene.description}</p>
          <div className="btn-row">
            <button className="btn" type="button" onClick={() => setEditingPrompt(true)}>
              <FileText size={14} /> 보기·수정
            </button>
            <button className="btn primary" type="button" disabled={busy} title={clip.file ? "새 버전으로 다시 만듭니다 (끝나면 동영상 탭에서 고르세요)" : "이 장면의 영상을 만듭니다"} onClick={() => void work.makeClips(clip.index)}>
              <Wand2 size={14} /> {clip.file ? "다시 만들기" : "영상 만들기"}
            </button>
          </div>
        </aside>
      </div>

      <div className="ed-bar">
        <button type="button" className="ed-play" onClick={togglePlay} disabled={!clip.file} aria-label={playing ? "일시정지" : "재생"} title={playing ? "일시정지" : "재생"}>
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <span className="ed-clock">
          {clock(time, true)} <span className="muted">/ {clock(total)}</span>
        </span>
        <button type="button" className="ed-act" disabled={busy || !view} title="영상이 없는 장면의 영상을 장면 순서대로 만듭니다." onClick={() => void work.makeClips()}>
          <Wand2 size={14} /> 빠진 영상 모두 만들기
        </button>
        <button type="button" className="ed-act" title="재생선 위치에 글자를 넣습니다. P1 줄에 나타납니다." onClick={() => { const item = newText(overlays, time, total); setOverlays([...overlays, item]); setSelOverlay(item.id); }}>
          <Type size={14} /> 글자 추가
        </button>
        <button type="button" className="ed-act" title="재생선 위치에 그림을 넣습니다(파일에서 읽기)." onClick={() => setPicking({ kind: "overlay", path: "" })}>
          <ImageIcon size={14} /> 그림 추가
        </button>
        <span className="muted ed-state">{current ? `만드는 중 ${percent}%${props.jobs.pending > 0 ? ` · 대기 ${props.jobs.pending}` : ""}` : work.working ? "준비 중..." : ""}</span>
        <span className="ed-zoom">
          <button type="button" aria-label="축소" title="축소" onClick={() => setPxPerSecond((v) => Math.max(10, v - 10))}>
            <ZoomOut size={15} />
          </button>
          <input type="range" min={10} max={120} value={pxPerSecond} aria-label="확대" onChange={(e) => setPxPerSecond(Number(e.target.value))} />
          <button type="button" aria-label="확대" title="확대" onClick={() => setPxPerSecond((v) => Math.min(120, v + 10))}>
            <ZoomIn size={15} />
          </button>
          <button type="button" aria-label="전체 보기" title="전체가 보이게 맞추기" onClick={fit}>
            <ArrowLeftRight size={15} />
          </button>
        </span>
      </div>

      <div className="ed-timeline" ref={scroller}>
        <div className="ed-inner" style={{ width: LABEL_W + laneWidth + 24 }}>
          <div className="ed-ruler" onPointerDown={scrub} onPointerMove={(e) => e.buttons === 1 && seekFrom(e)}>
            {ticks.map((t, i) => {
              const major = i % 5 === 0;
              return (
                <span key={t} className={`ed-tick ${major ? "major" : ""}`} style={{ left: LABEL_W + t * px }}>
                  {major && <em>{clock(t, step < 1)}</em>}
                </span>
              );
            })}
          </div>
          {track(
            "over",
            "P1",
            "ed-over",
            overlays.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`ed-block ready ${item.id === selOverlay ? "on" : ""}`}
                style={{ left: item.start * px, width: Math.max(24, (item.end - item.start) * px - 1) }}
                title={item.type === "text" ? item.text : item.image}
                onPointerDown={(event) => {
                  setSelOverlay(item.id);
                  const target = event.currentTarget;
                  target.setPointerCapture(event.pointerId);
                  const from = { x: event.clientX, start: item.start, end: item.end };
                  const move = (e: PointerEvent) => {
                    const dt = Math.max(-from.start, Math.round(((e.clientX - from.x) / px) * 10) / 10);
                    patchOverlay(item.id, { start: Math.round((from.start + dt) * 10) / 10, end: Math.round((from.end + dt) * 10) / 10 });
                  };
                  const stop = () => {
                    target.removeEventListener("pointermove", move);
                    target.removeEventListener("pointerup", stop);
                  };
                  target.addEventListener("pointermove", move);
                  target.addEventListener("pointerup", stop);
                }}
                onClick={() => seek(item.start)}
              >
                <span className="ed-bh">
                  {item.type === "text" ? "글자" : "그림"} {(item.end - item.start).toFixed(1)}s
                </span>
                <span className="ed-bb">{item.type === "text" ? <span className="ed-txt">{item.text}</span> : item.image && <span className="ed-film" style={strip(item.image)} />}</span>
              </button>
            )),
          )}
          {track("video", "V1", "ed-video", blocks(videoBody, head), true)}
          {hasRefVideo && track("ref", "R1", "ed-ref", blocks((item) => (item.recipe?.refVideo ? <span className="ed-film" style={strip(item.recipe.refVideo)} /> : null), head), true)}
          {track("prompt", "T1", "ed-text", blocks((item) => <span className="ed-txt">{promptOf(item) || item.scene.description || ""}</span>, head, () => setEditingPrompt(true)))}
          {track("camera", "C1", "ed-cam", blocks((item) => <span className="ed-txt">{camera(item)}</span>, head))}
          {audio.length === 0
            ? track("audio0", "A1", "ed-audio", <span className="muted ed-none">오디오 없음</span>)
            : audio.map((file, i) =>
                track(
                  `audio-${file.path}`,
                  `A${i + 1}`,
                  "ed-audio",
                  <div className="ed-block ed-wblock" style={{ left: 0, width: Math.max(24, Math.min(audioSeconds[file.path] ?? total, total) * px) }}>
                    <span className="ed-bh">
                      {file.path.replace(/^assets\/audio\//, "")}
                      {audioSeconds[file.path] ? ` ${clock(audioSeconds[file.path])}` : ""}
                    </span>
                    <span className="ed-bb">
                      <Wave projectId={project.id} file={file} pxPerSecond={px} limit={total} onSeconds={(seconds) => setAudioSeconds((now) => (now[file.path] === seconds ? now : { ...now, [file.path]: seconds }))} />
                    </span>
                  </div>,
                  true,
                ),
              )}
          <div className="ed-playhead" style={{ left: LABEL_W + Math.min(time, total) * px }}>
            <i />
          </div>
        </div>
      </div>

      {viewing && (
        <PictureDialog
          title={`${viewing.replace("assets/images/", "").replace(".png", "")} · ${viewing.endsWith("-1.png") ? "시작" : "끝"} 이미지`}
          src={pictureDialogSrc}
          note={inputs.find((item) => item.path === viewing)?.shared ? "앞뒤 클립이 함께 쓰는 이미지입니다. 바꾸면 두 클립이 모두 '수정됨'이 됩니다." : undefined}
          busy={busy || !work.imageSize}
          onMake={() => {
            const target = viewing;
            setViewing(null);
            void work.makeSlot(target);
          }}
          onBrowse={() => {
            const target = viewing;
            setViewing(null);
            setPicking({ kind: "slot", path: target });
          }}
          onClose={() => setViewing(null)}
        />
      )}
      {picking && (
        <FileNavigator
          title={picking.kind === "video" ? "참조 영상 추가" : picking.kind === "ref" ? "참조 이미지 추가" : picking.kind === "overlay" ? "오버레이 그림 추가" : "이미지 가져오기"}
          accept={picking.kind === "video" ? [".mp4", ".mov", ".webm", ".mkv"] : [".png", ".jpg", ".jpeg", ".webp"]}
          projectId={project.id}
          onClose={() => setPicking(null)}
          onPick={(from) => {
            const target = picking;
            setPicking(null);
            if (target.kind === "slot") return void work.importSlot(target.path, from);
            if (target.kind === "overlay") {
              importImage(project.id, from)
                .then((path) => {
                  const item = newImage(overlays, path, time, total);
                  setOverlays([...overlays, item]);
                  setSelOverlay(item.id);
                  props.onJobsChanged();
                })
                .catch(() => notify("이미지를 가져오지 못했습니다."));
              return;
            }
            if (target.kind === "video") {
              importVideo(project.id, from)
                .then((path) => {
                  setOpt(clip.scene.id, { refVideo: path });
                  props.onJobsChanged();
                })
                .catch(() => notify("영상을 가져오지 못했습니다."));
              return;
            }
            importImage(project.id, from)
              .then((path) => {
                setRefs([...refs, path]);
                props.onJobsChanged();
              })
              .catch(() => notify("이미지를 가져오지 못했습니다."));
          }}
        />
      )}
      {editingPrompt && (
        <ClipPromptDialog
          title={`${clip.scene.id} 프롬프트`}
          scene={clip.scene.description ?? ""}
          idea={opts[clip.scene.id]?.idea ?? clip.recipe?.idea ?? ""}
          prompt={opts[clip.scene.id]?.prompt ?? clip.recipe?.prompt ?? ""}
          stale={Boolean(opts[clip.scene.id]?.prompt) && Boolean(opts[clip.scene.id]?.idea) && opts[clip.scene.id]?.promptFrom !== opts[clip.scene.id]?.idea}
          busy={work.working === `prompt-${clip.scene.id}`}
          note={lip ? `립싱크: 영상을 만들 때 이 문장이 프롬프트에 항상 덧붙습니다 — ${LIP_SYNC_PHRASE}` : undefined}
          tags={inputs.filter((item) => item.tag).map((item) => ({ tag: item.tag!, label: item.label, name: `${item.name ?? ""}${item.role ? ` · ${REF_ROLES.find((role) => role.id === item.role)?.label ?? ""}` : ""}`.replace(/^ · /, ""), src: item.kind === "audio" ? null : item.kind === "video" ? posterUrl(project.id, item.path) : mediaUrl(project.id, item.path, images.find((file) => file.path === item.path)?.mtimeMs) }))}
          onSaveIdea={(text) => setOpt(clip.scene.id, { idea: text || undefined })}
          onWrite={(text) => void work.writePrompt(clip.scene, text)}
          onClose={() => setEditingPrompt(false)}
        />
      )}
    </div>
  );
}
