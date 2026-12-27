import { ArrowLeftRight, Camera, Link2, Link2Off, Magnet, Redo2, ChevronLeft, ChevronRight, Eye, EyeOff, Check, Film, Image as ImageIcon, Music, Pause, Play, Plus, Trash2, Type, Undo2, Wand2, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { clipPathOf, clipStatus, defaultMode, firstImagePath, isLipSync, lastImagePath, modeOf, needsFirstPicture, pictureMoves, projectOpts, songRange, usesSong } from "../../shared/scenes.mjs";
import { api, mediaUrl, posterUrl, type MediaFile } from "../api";
import PosterImg from "../components/PosterImg";
import { useBubble } from "../components/Bubble";
import Lightbox from "../components/Lightbox";
import VideoPlayer from "../components/VideoPlayer";
import CameraDialog, { type CameraPreset } from "../components/CameraDialog";
import ClipPromptDialog from "../components/ClipPromptDialog";
import OverlayDialog from "../components/OverlayDialog";
import OverlayLayer from "../components/OverlayLayer";
import CompareView, { type CompareControl, type CompareSource } from "../components/CompareView";
import FileNavigator from "../components/FileNavigator";
import PictureDialog from "../components/PictureDialog";
import { BIBLE_FILE, charactersIn, referenceName, type Bible } from "../bible";
import { useJsonFile } from "../useFile";
import { arrangePictures, getVersions, importImage, importVideo, joinMedia, selectVersion, LIP_SYNC_PHRASE, recipeOf, SCENE_OPTS_FILE, type Recipe, type SceneOpt, type SceneOpts } from "./mediaJobs";
import { asList, CAMERAS, cameraPhrase, dialogueOf, refsOfScene, sceneSeconds, type SceneInput } from "./sceneJobs";
import { useEditorWork } from "./editorWork";
import { CameraIcon } from "./cameraIcons";
import { REF_ROLES, roleOf } from "./refRoles";
import { newOverlay, OVERLAY_FILE, OVERLAY_KINDS, type Overlay, type OverlayFile, type OverlayType } from "./overlays";
import { MODE_NAMES, projectModeOf } from "./videoWay";
import { TRIM_FILE, type Trim, type TrimFile } from "./trims";
import { CoverButton, useVersionDialog } from "./MediaSections";
import type { SectionProps } from "./types";

const sizeLabel = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`);
/** How a clip continued the one before, as the tool recorded it (it says "motion" or why it fell back to the last picture). */
const continueLabel = (mode: string | undefined) =>
  !mode ? "알 수 없음 (이 기능 전에 만든 클립)" : mode.startsWith("motion") ? "모션 이어받기 (앞 클립의 마지막 39프레임)" : "마지막 그림 한 장만 (앞 클립의 모션 정보가 없습니다. 앞 클립부터 다시 만들면 모션 이어받기가 됩니다)";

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
  /** Seconds this clip takes on the timeline: its planned length, or the length of its trim. */
  seconds: number;
  /** Seconds into the clip file where the used piece starts, and how long the whole file is. */
  trimStart: number;
  full: number;
  /** The scene is longer than what the file holds from `trimStart`: the rest of the block is empty until the clip is made again. */
  missing: number;
  trimmed: boolean;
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
  const planFile = useJsonFile<{ scenes?: SceneInput[]; [key: string]: unknown }>(project.id, "artifacts/scene_plan.json", notify);
  const plan = planFile.data;
  const optsFile = useJsonFile<SceneOpts>(project.id, SCENE_OPTS_FILE, notify);
  const bible = useJsonFile<Bible>(project.id, BIBLE_FILE, notify).data;
  const [picked, setPicked] = useState(0);
  const [pxPerSecond, setPxPerSecond] = useState(40);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  // Linked clips: choosing a version for one clip chooses the same version for every clip.
  const [linked, setLinked] = useState(false);
  const linkedRef = useRef(false);
  linkedRef.current = linked;
  // The compare view of the editor (its own play button and time line drive it) and the joined film it shows in "전체" mode.
  const compareCtl = useRef<CompareControl | null>(null);
  const [joining, setJoining] = useState(false);
  const [filming, setFilming] = useState(false);
  const joinedSigs = useRef<Record<string, string>>({});
  const [wholes, setWholes] = useState<{ id: string; label: string; path: string; stamp: number }[]>([]);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [audioSeconds, setAudioSeconds] = useState<Record<string, number>>({});
  const [info, setInfo] = useState<{ path: string; width: number | null; height: number | null; fps: number | null; seconds: number | null; codec: string | null } | null>(null);
  // Dialogs: the picture of a slot, the file browser (for a slot or a reference), the prompt of the picked clip.
  const [viewing, setViewing] = useState<string | null>(null);
  // A reference picture or reference video of the input panel shown large, and the piece of the song of the picked clip while it plays.
  const [lookAt, setLookAt] = useState<{ kind: "image" | "video"; path: string } | null>(null);
  const songAudio = useRef<HTMLAudioElement | null>(null);
  const [songPlaying, setSongPlaying] = useState(false);
  useEffect(() => () => songAudio.current?.pause(), []);
  const [picking, setPicking] = useState<{ kind: "slot" | "ref" | "video" | "overlay-image" | "overlay-video"; path: string } | null>(null);
  const [editingPrompt, setEditingPrompt] = useState(false);
  const [editingCamera, setEditingCamera] = useState(false);
  const presetFile = useJsonFile<{ presets: CameraPreset[] }>(project.id, "studio/camera_presets.json", notify);
  // Compare view: the reference video or another version beside the clip.
  // Overlays (text, pictures) laid over the video: kept in studio/overlays.json, picked by id.
  const overlayFile = useJsonFile<OverlayFile>(project.id, OVERLAY_FILE, notify);
  const [selOverlay, setSelOverlay] = useState<string | null>(null);
  const [overlayOpen, setOverlayOpen] = useState(false);
  // The menu that asks which kind of overlay to add (a double click in the P1 row, or the button): where it is and the second it is for.
  const [addMenu, setAddMenu] = useState<{ x: number; y: number; time: number; at?: { x: number; y: number } } | null>(null);
  // The overlay whose words start to be typed on the picture (just added there).
  const [autoEdit, setAutoEdit] = useState<string | null>(null);
  const [ratio, setRatio] = useState(16 / 9);
  // Trims of the clips (studio/trims.json) and the real length of every clip file.
  const trimFile = useJsonFile<TrimFile>(project.id, TRIM_FILE, notify);
  const [durations, setDurations] = useState<Record<string, number>>({});
  // Drafts that change the scene plan when applied: the order of the scenes (ids) and longer scene lengths (seconds, by id).
  const [order, setOrder] = useState<string[] | null>(null);
  const [lengths, setLengths] = useState<Record<string, number>>({});
  // The clip block that is being moved along the timeline, and how far (pixels).
  const [moving, setMoving] = useState<{ index: number; dx: number } | null>(null);
  // Snapping: blocks that are dragged stick to the playhead and to the ends of other blocks.
  const [snapOn, setSnapOn] = useState(true);
  const [comparing, setComparing] = useState(false);
  const [compareMode, setCompareMode] = useState<"side" | "wipe">("side");
  // Compare the whole film (the joined video, renders/final.mp4) with the whole reference video instead of one clip.
  const [compareAll, setCompareAll] = useState(false);
  const [versions, setVersions] = useState<{ path: string; entry: Awaited<ReturnType<typeof getVersions>> } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  // True while a block of the timeline is being dragged (and just after), so that its click does not move the playhead.
  const dragged = useRef(false);
  // Where a press in a lane started (a click that did not move asks what to add; a drag only moves the playhead).
  const laneDown = useRef(0);
  const { bind: bindBubble, bubble } = useBubble();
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
  // The versions of a clip (every time it was made again): compare them and choose the one that is used.
  const versionDialog = useVersionDialog(props, "video", videos.filter((file) => file.path.startsWith("assets/video/")), async (id, from) => {
    if (!linkedRef.current) return;
    // Linked: every other clip takes the version with the same id (a clip that has no such version stays as it is).
    let changed = 0;
    const missing: string[] = [];
    for (const scene of scenes) {
      const path = clipPathOf(scene.id);
      if (path === from || !videos.some((file) => file.path === path)) continue;
      const entry = await getVersions(project.id, path);
      if (entry.selected === id) continue;
      if (!entry.versions.some((version) => version.id === id)) {
        missing.push(scene.id);
        continue;
      }
      await selectVersion(project.id, path, id);
      changed += 1;
    }
    return `연결된 모든 클립을 ${id}로 바꿨습니다 (${changed}개 바뀜${missing.length > 0 ? `, ${missing.join(", ")}에는 ${id}가 없어 그대로` : ""}).`;
  });

  // Edits of the scene options (prompt, camera, references) are saved a moment after the last one.
  useEffect(() => {
    if (!optsFile.dirty || optsFile.saving) return;
    const timer = setTimeout(() => void optsFile.save(), 600);
    return () => clearTimeout(timer);
  }, [optsFile.data, optsFile.dirty, optsFile.saving]); // eslint-disable-line react-hooks/exhaustive-deps

  // Changes of the video trims, lengths and order and of the overlays stay a draft until "적용" saves them.
  const planDraft = order !== null || Object.keys(lengths).length > 0;
  const draft = overlayFile.dirty || trimFile.dirty || planDraft;
  const [applying, setApplying] = useState(false);

  /** The scene plan with the draft order and lengths: the scenes follow each other again, so their times are made again. */
  function plannedScenes(): SceneInput[] {
    const list = orderIds.map((id) => scenes.find((scene) => scene.id === id)!);
    let at = 0;
    return list.map((scene) => {
      const own = Number.isFinite(scene.end_seconds) && Number.isFinite(scene.start_seconds) ? (scene.end_seconds as number) - (scene.start_seconds as number) : sceneSeconds(scene);
      const length = lengths[scene.id] ?? own;
      const out = { ...scene, start_seconds: at, end_seconds: at + length };
      at += length;
      return out;
    });
  }

  /** Joins the clips of the timeline (in its order, with the saved trims) into renders/final.mp4, the film the 완성본 tab works from. */
  async function makeFilm() {
    const keys = clips.filter((item) => item.file).map((item) => item.file!.path);
    if (keys.length === 0) return notify("이어 붙일 영상이 없습니다.");
    setFilming(true);
    try {
      const { resized } = await joinMedia(project.id, "video", keys, { trimKeys: keys });
      props.onJobsChanged();
      notify(`영상 ${keys.length}개를 이어 붙였습니다${resized > 0 ? ` (크기가 다른 ${resized}개는 첫 영상 크기에 맞춤)` : ""}. 완성본 탭에서 이어서 합치세요. (renders/final.mp4)`);
    } catch (e) {
      notify(e instanceof Error ? e.message : "이어 붙이지 못했습니다.");
    } finally {
      setFilming(false);
    }
  }

  async function applyDraft() {
    setApplying(true);
    try {
      let ok = true;
      if (planDraft) {
        const next = plannedScenes();
        const moved = order !== null && orderIds.some((id, i) => id !== scenes[i]?.id);
        const touched = scenes.filter((scene, i) => (moved && orderIds[i] !== scene.id) || lengths[scene.id] !== undefined).filter((scene) => videos.some((file) => file.path === clipPathOf(scene.id)));
        if (touched.length > 0 && !window.confirm(`이미 영상이 있는 장면이 ${touched.length}개 바뀝니다. 순서나 길이를 바꾸면 그 영상은 '다시 만들기 필요'로 표시되고, 길이가 늘어난 장면은 빈 부분을 채우려면 다시 만들어야 합니다(지금 영상은 지워지지 않습니다). 적용할까요?`)) return;
        const after = projectOpts(optsFile.data, view?.effective.defaults) as SceneOpts;
        const { moves, clips: movedPictures } = pictureMoves(scenes, opts, next, after);
        const exists = (path: string | null) => path !== null && images.some((image) => image.path === path);
        if (moves.some((move: { from: string | null; to: string | null }) => move.from !== move.to && (exists(move.from) || exists(move.to)))) await arrangePictures(project.id, { moves, clips: movedPictures });
        ok = (await planFile.save({ ...(plan ?? {}), scenes: next })) && ok;
        if (ok) {
          forgetHistory();
          setOrder(null);
          setLengths({});
          props.onChanged();
          props.onJobsChanged();
        }
      }
      const saved = [overlayFile.dirty ? await overlayFile.save() : true, trimFile.dirty ? await trimFile.save() : true];
      notify(ok && saved.every(Boolean) ? "적용했습니다. 이어 붙이기와 내보내기에 반영됩니다." : "저장하지 못한 것이 있습니다.");
    } catch (e) {
      notify(e instanceof Error ? e.message : "적용하지 못했습니다.");
    } finally {
      setApplying(false);
    }
  }
  function revertDraft() {
    forgetHistory();
    overlayFile.revert();
    trimFile.revert();
    setOrder(null);
    setLengths({});
    setSelOverlay(null);
    setOverlayOpen(false);
  }

  // Undo and redo of the drafts (overlays, trims, order, lengths): snapshots of them; quick changes (a drag) count as one step.
  const hist = useRef({ past: [] as string[], future: [] as string[], current: "", at: 0, quiet: 0, started: false, restoring: false });
  const [, setHistoryTick] = useState(0);
  const snapshotNow = JSON.stringify({ overlays: overlayFile.data, trims: trimFile.data, order, lengths });
  useEffect(() => {
    if (!overlayFile.ready || !trimFile.ready) return;
    const h = hist.current;
    if (!h.started) {
      h.started = true;
      h.quiet = Date.now() + 1000;
    }
    if (snapshotNow === h.current) return;
    if (h.restoring) h.restoring = false;
    else if (Date.now() < h.quiet) {
      h.past = [];
      h.future = [];
    } else {
      if (Date.now() - h.at > 500) h.past = [...h.past, h.current].slice(-50);
      h.future = [];
      h.at = Date.now();
    }
    h.current = snapshotNow;
    setHistoryTick((n) => n + 1);
  }, [snapshotNow, overlayFile.ready, trimFile.ready]);
  useEffect(() => {
    hist.current = { past: [], future: [], current: "", at: 0, quiet: 0, started: false, restoring: false };
  }, [project.id]);
  /** Forget the steps (the drafts were applied or dropped); the change that follows is not a step. */
  const forgetHistory = () => {
    hist.current.quiet = Date.now() + 800;
    hist.current.past = [];
    hist.current.future = [];
  };
  const restore = (text: string) => {
    const h = hist.current;
    const shot = JSON.parse(text) as { overlays: OverlayFile | null; trims: TrimFile | null; order: string[] | null; lengths: Record<string, number> };
    h.restoring = true;
    overlayFile.setData(shot.overlays);
    trimFile.setData(shot.trims);
    setOrder(shot.order);
    setLengths(shot.lengths);
    setSelOverlay(null);
    setOverlayOpen(false);
  };
  const history = {
    canUndo: hist.current.past.length > 0,
    canRedo: hist.current.future.length > 0,
    undo: () => {
      const h = hist.current;
      const back = h.past[h.past.length - 1];
      if (back === undefined) return;
      h.past = h.past.slice(0, -1);
      h.future = [...h.future, h.current];
      h.at = 0;
      restore(back);
    },
    redo: () => {
      const h = hist.current;
      const next = h.future[h.future.length - 1];
      if (next === undefined) return;
      h.future = h.future.slice(0, -1);
      h.past = [...h.past, h.current];
      h.at = 0;
      restore(next);
    },
  };

  const overlays = overlayFile.data?.overlays ?? [];
  /**
   * A new overlay of the chosen kind at `at` seconds. From the timeline its pop-up opens to fill in what the kind needs. Added on the
   * picture (`pos` = where it was clicked, fractions of the picture) the words are typed right there, and a picture or video is read
   * from a file at once.
   */
  const addOverlay = (type: OverlayType, at: number, pos?: { x: number; y: number }) => {
    const made = newOverlay(type, overlays, at, total);
    const item = pos ? { ...made, x: Math.round(pos.x * 1000) / 1000, y: Math.round(pos.y * 1000) / 1000 } : made;
    setOverlays([...overlays, item]);
    setSelOverlay(item.id);
    setAddMenu(null);
    if (!pos) return setOverlayOpen(true);
    if (type === "text" || type === "typo") setAutoEdit(item.id);
    else setPicking({ kind: type === "video" ? "overlay-video" : "overlay-image", path: item.id });
  };
  const setOverlays = (list: Overlay[]) => overlayFile.setData({ overlays: list });
  const patchOverlay = (id: string, patch: Partial<Overlay>) => setOverlays(overlays.map((item) => (item.id === id ? { ...item, ...patch } : item)));

  const trims = trimFile.data?.clips ?? {};
  const orderIds = order && order.length === scenes.length && order.every((id) => scenes.some((scene) => scene.id === id)) ? order : scenes.map((scene) => scene.id);
  const clips: Clip[] = useMemo(() => {
    let start = 0;
    return orderIds.map((id) => {
      const index = scenes.findIndex((scene) => scene.id === id);
      const scene = scenes[index];
      const planned = lengths[id] ?? sceneSeconds(scene);
      const file = videos.find((item) => item.path === clipPathOf(scene.id));
      const recipe = recipeOf(file?.record);
      const full = (file && durations[`${file.path}:${file.mtimeMs}`]) || recipe?.duration || sceneSeconds(scene);
      const trim = file ? trims[file.path] : undefined;
      const trimStart = trim ? Math.min(Math.max(0, trim.start), Math.max(0, full - 0.5)) : 0;
      const avail = Math.max(0, full - trimStart);
      // A longer scene (draft) wins over a trim; otherwise a trim is the length, else the planned length.
      const seconds = lengths[id] !== undefined ? planned : trim ? Math.max(0.5, Math.min(trim.length, avail)) : planned;
      const missing = file && seconds > avail + 0.05 ? seconds - avail : 0;
      const status = clipStatus({ scene, index, scenes, opts, videos, images });
      const clip: Clip = { scene, index, start, seconds, trimStart, full, missing, trimmed: Boolean(trim), file, recipe, state: status.state, reasons: status.reasons };
      start += seconds;
      return clip;
    });
  }, [scenes, orderIds.join("|"), lengths, videos, images, opts, trims, durations]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = clips.reduce((sum, clip) => sum + clip.seconds, 0);

  // "전체" compare: one film per version (V1, V2 ... = every clip at that version) and one of what is used now, made only to be watched.
  const clipSig = clips.map((item) => (item.file ? `${item.file.path}:${item.file.mtimeMs}:${item.file.size}` : "-")).join("|");
  useEffect(() => {
    if (!comparing || !compareAll) return;
    let alive = true;
    (async () => {
      setJoining(true);
      try {
        const made = clips.filter((item) => item.file);
        const keys = made.map((item) => item.file!.path);
        const entries = await Promise.all(keys.map((path) => getVersions(project.id, path)));
        const ids = [...new Set(entries.flatMap((entry) => entry.versions.map((version) => version.id)))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
        const builds = [
          { id: "current", label: "지금 쓰는 버전 (전체)", names: keys, stamp: clipSig },
          ...ids.map((id) => {
            const names = entries.map((entry, i) => entry.versions.find((version) => version.id === id)?.file ?? keys[i]);
            // A clip that has no such version is filled with the one it uses now.
            const filled = entries.filter((entry) => !entry.versions.some((version) => version.id === id)).length;
            return { id, label: `${id.toUpperCase()} (전체${filled > 0 ? `, ${filled}개 클립은 지금 쓰는 것` : ""})`, names, stamp: `${names.join("|")}#${entries.map((entry) => entry.versions.map((v) => v.createdAt).join(",")).join(";")}` };
          }),
        ];
        const result: typeof wholes = [];
        for (const build of builds) {
          const out = `renders/.compare/cmp-${build.id}.mp4`;
          if (joinedSigs.current[build.id] !== build.stamp) {
            await joinMedia(project.id, "video", build.names, { preview: `cmp-${build.id}`, trimKeys: keys });
            joinedSigs.current[build.id] = build.stamp;
            if (!alive) return;
          }
          result.push({ id: build.id, label: build.label, path: out, stamp: Date.now() });
        }
        if (alive) setWholes(result);
      } catch (e) {
        notify(e instanceof Error ? e.message : "전체 비교용 영상을 만들지 못했습니다.");
      } finally {
        if (alive) setJoining(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [comparing, compareAll, clipSig]); // eslint-disable-line react-hooks/exhaustive-deps
  // A dialogue piece (d-N.wav) sits where its scene starts and all of them share one row; any other audio is a row of its own from 0.
  const audioRows = (() => {
    const speech: { file: (typeof audio)[number]; at: number }[] = [];
    const others: { file: (typeof audio)[number]; at: number }[][] = [];
    for (const file of audio) {
      const owner = clips.find((item) => item.scene.script_section_id && file.path === `assets/audio/${item.scene.script_section_id}.wav` && /^d-\d+$/.test(item.scene.script_section_id));
      if (owner) speech.push({ file, at: owner.start });
      else others.push([{ file, at: 0 }]);
    }
    return speech.length > 0 ? [speech, ...others] : others;
  })();
  const clip = clips.find((item) => item.index === picked) ?? clips[0];
  const clipRef = useRef(clip);
  const endedRef = useRef<() => void>(() => undefined);
  clipRef.current = clip;


  // The real length of each clip file (the trim of a clip can not be longer), read one after the other.
  useEffect(() => {
    let alive = true;
    (async () => {
      for (const file of videos.filter((item) => item.path.startsWith("assets/video/"))) {
        const key = `${file.path}:${file.mtimeMs}`;
        if (durations[key] !== undefined) continue;
        try {
          const data = await api<{ info: { seconds: number | null } }>("GET", `/api/projects/${encodeURIComponent(project.id)}/info?path=${encodeURIComponent(file.path)}`);
          if (!alive) return;
          if (data.info.seconds) setDurations((now) => ({ ...now, [key]: data.info.seconds as number }));
        } catch {
          // A clip whose length can not be read keeps its planned length.
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [videos.map((file) => `${file.path}:${file.mtimeMs}`).join("|"), project.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // While a clip plays, the playhead follows its video every frame.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const el = video.current;
      const now = clipRef.current;
      if (el && now) {
        setTime(now.start + el.currentTime - now.trimStart);
        // A trimmed clip stops where its piece ends (an untrimmed one plays to the end of its file).
        if (now.trimmed && el.currentTime >= now.trimStart + now.seconds - 0.03) endedRef.current();
      }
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

  // Space plays and pauses (the picture itself no longer does); Delete removes the selected overlay. Not while typing.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const key = event.key.toLowerCase();
      // Undo and redo also work with a button (a block that was just dragged) focused; only text fields keep their own undo.
      if ((event.ctrlKey || event.metaKey) && (key === "z" || key === "y")) {
        if (target.closest?.("input, textarea, select, [contenteditable=true]")) return;
        event.preventDefault();
        if (key === "y" || event.shiftKey) history.redo();
        else history.undo();
        return;
      }
      if (target.closest?.("input, textarea, select, button, [contenteditable=true]")) return;
      if (event.code === "Space") {
        event.preventDefault();
        togglePlay();
      } else if ((event.key === "Delete" || event.key === "Backspace") && selOverlay) {
        event.preventDefault();
        setOverlays(overlays.filter((item) => item.id !== selOverlay));
        setSelOverlay(null);
        setOverlayOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  if (!plan) return <div className="section"><p className="muted">시나리오를 불러오는 중입니다...</p></div>;
  if (scenes.length === 0) return <div className="section"><p className="muted">시나리오의 장면이 없습니다. 시나리오와 대본을 먼저 만드세요.</p></div>;

  /** Puts the playhead at `t` seconds of the timeline: picks the clip there and moves its video to the same moment. */
  function seek(t: number) {
    const at = Math.min(Math.max(0, t), Math.max(0, total - 0.01));
    // Comparing: the compare view moves to that second (of the whole film, or of the clip that is shown).
    if (comparing && compareCtl.current && (compareAll || (clip.file && at >= clip.start && at < clip.start + clip.seconds))) {
      compareCtl.current.seek(compareAll ? at : at - clip.start + clip.trimStart);
      return setTime(at);
    }
    const target = clips.find((item) => at >= item.start && at < item.start + item.seconds) ?? clips[clips.length - 1];
    setTime(at);
    if (target.index === clip.index) {
      if (video.current) video.current.currentTime = at - target.start + target.trimStart;
      return;
    }
    pending.current = { at: at - target.start + target.trimStart, play: playing };
    setPicked(target.index);
  }

  /** The video of the picked clip reached its end: the next clip goes on playing. */
  function ended() {
    // The rAF loop can call this on several frames before the next video has loaded.
    if (pending.current) return;
    const next = clips.slice(clips.findIndex((item) => item.index === clip.index) + 1).find((item) => item.file);
    if (!next) {
      video.current?.pause();
      return setPlaying(false);
    }
    pending.current = { at: next.trimStart, play: true };
    setTime(next.start);
    setPicked(next.index);
  }

  endedRef.current = ended;

  function togglePlay() {
    // Comparing: the compare view plays (the picture of the clip is not on the screen).
    if (comparing && compareCtl.current) return compareCtl.current.playing ? compareCtl.current.pause() : compareCtl.current.play();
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
  const song = songFile && usesSong(opts, clip.scene, songFile, charactersIn(bible, clip.scene.description ?? "").length > 0) ? (songRange(clip.scene, clip.seconds, opts) as [number, number]) : null;
  /** Plays the piece of the song this clip uses (from its start to its end), or stops it. */
  function playSong(path: string, range: [number, number] | null) {
    const current = songAudio.current;
    if (current && !current.paused) {
      current.pause();
      return;
    }
    const audio = current ?? new Audio();
    songAudio.current = audio;
    audio.src = mediaUrl(project.id, path);
    const [from, length] = range ?? [0, 0];
    const to = length > 0 ? from + length : Infinity;
    audio.onloadedmetadata = () => {
      audio.currentTime = from;
      void audio.play().catch(() => setSongPlaying(false));
    };
    audio.ontimeupdate = () => audio.currentTime >= to && audio.pause();
    audio.onplay = () => setSongPlaying(true);
    audio.onpause = () => setSongPlaying(false);
    audio.onended = () => setSongPlaying(false);
    if (audio.readyState >= 1) audio.onloadedmetadata?.(new Event("loadedmetadata"));
    else audio.load();
  }
  const refVideo = opts[clip.scene.id]?.refVideo ?? clip.recipe?.refVideo ?? bible?.refs?.video;
  const refShown = videos.find((file) => file.path === `assets/video/source-ref-${clip.scene.id}.mp4`)?.path ?? refVideo;
  const { items: inputs, note: modeNote } = inputsOf(clip, mode, lip, pictures, refs, refShown, bible, song, speech, (path) => roleOf(opts[clip.scene.id], bible, path));
  const hasRefVideo = clips.some((item) => item.recipe?.refVideo);
  const promptOf = (item: Clip) => opts[item.scene.id]?.prompt ?? item.recipe?.prompt ?? "";
  const shown = info && clip.file && info.path === clip.file.path ? info : null;
  const px = pxPerSecond;
  const laneWidth = total * px;
  /** What the compare view can show: the reference video, and every version of the clip (the one in use is the right side by default). */
  const compare = (() => {
    if (!comparing || !clip.file) return null;
    const entry = versions?.path === clip.file.path ? versions.entry : null;
    const list: CompareSource[] = [];
    if (compareAll) {
      // The whole film: the reference video and the film of every version (V1, V2 ...) and of what is used now, side by side.
      const all: CompareSource[] = [...(refVideo ? [{ id: "ref", label: "참조 영상", src: mediaUrl(project.id, refVideo) }] : []), ...wholes.map((item) => ({ id: item.id, label: item.label, src: mediaUrl(project.id, item.path, item.stamp) }))];
      const now = wholes.find((item) => item.id === "current")?.id ?? wholes[0]?.id ?? "";
      return all.length > 0 && now ? { list: all, left: refVideo ? "ref" : (wholes.find((item) => item.id !== now)?.id ?? null), right: now } : null;
    }
    // The piece of the reference video that belongs to this clip (made when the clip was made), else the whole reference video.
    const piece = videos.find((file) => file.path === `assets/video/source-ref-${clip.scene.id}.mp4`);
    if (refVideo) list.push({ id: "ref", label: piece ? "참조(이 장면 구간)" : "참조", src: mediaUrl(project.id, piece?.path ?? refVideo, piece?.mtimeMs) });
    const all = entry && entry.versions.length > 0 ? entry.versions : [{ id: "v1", file: clip.file.path, record: null, createdAt: clip.file.mtimeMs }];
    const current = entry?.selected ?? all[0].id;
    for (const version of all) list.push({ id: version.id, label: version.id === current ? "생성" : version.id, src: mediaUrl(project.id, version.file, version.id === current ? clip.file.mtimeMs : version.createdAt) });
    const others = all.filter((version) => version.id !== current);
    const left = refVideo ? "ref" : (others[others.length - 1]?.id ?? null);
    return left ? { list, left, right: current } : { list, left: null, right: current };
  })();
  const overlay = overlays.find((item) => item.id === selOverlay) ?? null;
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
  const track = (id: string, label: string, className: string, content: ReactNode, tall = false, onLaneClick?: (event: ReactMouseEvent<HTMLDivElement>) => void, height?: number, labelExtra?: ReactNode) => {
    const off = hidden.has(id);
    return (
      <div className={`ed-row ${tall ? "tall" : ""}`} key={id} style={height ? { height } : undefined}>
        <span className="ed-label">
          <b>{label}</b>
          <span className="ed-label-tools">
          <button type="button" aria-label={off ? "줄 보이기" : "줄 숨기기"} title={off ? "줄 보이기" : "줄 숨기기"} onClick={() => setHidden((now) => new Set(off ? [...now].filter((x) => x !== id) : [...now, id]))}>
            {off ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
          {labelExtra}
          </span>
        </span>
        <div className={`ed-lane ${className} ${off ? "off" : ""}`} style={{ width: laneWidth }} onPointerDown={(e) => {
            laneDown.current = e.clientX;
            if (!(e.target as HTMLElement).closest("button.ed-block")) scrub(e);
          }} onPointerMove={(e) => e.buttons === 1 && !(e.target as HTMLElement).closest("button.ed-block") && seekFrom(e)} onClick={(e) => onLaneClick && !(e.target as HTMLElement).closest("button.ed-block") && Math.abs(e.clientX - laneDown.current) < 4 && onLaneClick(e)}>
          {!off && content}
        </div>
      </div>
    );
  };

  /**
   * A press on a timeline block: moves of more than `slop` pixels call `onMove(dx)` (and `onEnd` when the press is let go); a press that never moved calls `onClick`.
   * `dragged` is set while a drag happened, so the click the browser sends after it can be ignored.
   */
  function dragBlock(event: ReactPointerEvent<HTMLElement>, slop: number, onMove: (dx: number) => void, onClick?: () => void, onEnd?: () => void) {
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const x0 = event.clientX;
    const move = (e: PointerEvent) => {
      if (!dragged.current && Math.abs(e.clientX - x0) <= slop) return;
      dragged.current = true;
      onMove(e.clientX - x0);
    };
    const stop = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", stop);
      if (!dragged.current) onClick?.();
      else onEnd?.();
      // The click event of this press comes right after pointerup: it still sees `dragged`.
      setTimeout(() => {
        dragged.current = false;
      }, 0);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", stop);
  }

  /** Seconds that blocks stick to: the start, the end, the playhead, the ends of the overlays (except `skip`) and, unless `clipEdges` is false, of the clips. */
  const snapPoints = (skip?: string, clipEdges = true) => [0, total, time, ...overlays.filter((item) => item.id !== skip).flatMap((item) => [item.start, item.end]), ...(clipEdges ? clips.flatMap((item) => [item.start, item.start + item.seconds]) : [])];
  /** The change (seconds) that puts one of `edges` on the nearest snap point within 8 pixels; 0 when snapping is off or nothing is near. */
  const snapDelta = (edges: number[], skip?: string, clipEdges = true) => {
    if (!snapOn) return 0;
    const points = snapPoints(skip, clipEdges);
    let best = 8 / px;
    let delta = 0;
    for (const edge of edges) for (const point of points) if (Math.abs(point - edge) < Math.abs(best)) { best = Math.abs(point - edge); delta = point - edge; }
    return delta;
  };

  /** The row of each overlay in the P1 lane: overlays that overlap in time are put one under the other. */
  const overlayRows = (() => {
    const ends: number[] = [];
    const rows = new Map<string, number>();
    for (const item of [...overlays].sort((a, b) => a.start - b.start || a.end - b.end)) {
      let row = ends.findIndex((end) => end <= item.start + 0.001);
      if (row < 0) row = ends.length;
      ends[row] = item.end;
      rows.set(item.id, row);
    }
    return { rows, count: Math.max(1, ends.length) };
  })();

  /** One block per clip, as wide as the clip is long, with a header (name and length) like a timeline editor. `onDouble` runs on a double click. */
  /** The trim of a clip as a draft (kept in trims.json only when applied); a trim that uses the whole file is no trim. */
  const setTrim = (item: Clip, trim: Trim) => {
    if (!item.file) return;
    const clipsNow = { ...(trimFile.data?.clips ?? {}) };
    if (trim.start <= 0.01 && trim.length >= item.full - 0.05) delete clipsNow[item.file.path];
    else clipsNow[item.file.path] = { start: Math.round(trim.start * 10) / 10, length: Math.round(trim.length * 10) / 10 };
    trimFile.setData({ clips: clipsNow });
  };
  /** A longer (or again the planned) length of a scene as a draft: the part the file does not have is empty until the clip is made again. */
  const setLength = (id: string, seconds: number | null) =>
    setLengths((now) => {
      const next = { ...now };
      if (seconds === null) delete next[id];
      else next[id] = seconds;
      return next;
    });
  /** The clip block is let go after being moved: it goes where its middle is now, among the other blocks. */
  const dropMoved = (item: Clip, dx: number) => {
    const middle = item.start * px + (item.seconds * px) / 2 + dx;
    const others = clips.filter((other) => other.index !== item.index);
    const at = others.filter((other) => other.start * px + (other.seconds * px) / 2 < middle).length;
    const ids = others.map((other) => other.scene.id);
    ids.splice(at, 0, item.scene.id);
    setOrder(ids.every((id, i) => id === scenes[i]?.id) ? null : ids);
    setMoving(null);
  };
  const blocks = (body: (item: Clip) => ReactNode, header: (item: Clip) => string, onDouble?: (item: Clip) => void, editable = false) =>
    clips.map((item) => {
      const canEdit = editable && Boolean(item.file);
      const isMoving = moving?.index === item.index;
      return (
        <button
          key={item.index}
          type="button"
          className={`ed-block ${item.state} ${item.index === clip.index ? "on" : ""} ${isMoving ? "moving" : ""}`}
          style={{ left: item.start * px, width: Math.max(24, item.seconds * px - 1), transform: isMoving ? `translateX(${moving.dx}px)` : undefined }}
          onPointerDown={
            canEdit
              ? (event) => {
                  const grip = (event.target as HTMLElement).closest(".ed-grip") !== null;
                  dragged.current = false;
                  const from = { start: item.trimStart, length: item.seconds };
                  const avail = Math.max(0.5, item.full - item.trimStart);
                  const round = (n: number) => Math.round(n * 10) / 10;
                  if (grip) {
                    // The right edge: shorter = a trim; longer than the file = a longer scene (the rest is empty until it is made again).
                    dragBlock(event, 3, (dx) => {
                      const wanted = Math.max(0.5, round(from.length + dx / px + snapDelta([item.start + from.length + dx / px], undefined, false)));
                      if (wanted <= avail + 0.05) {
                        setLength(item.scene.id, null);
                        setTrim(item, { start: item.trimStart, length: Math.min(wanted, avail) });
                      } else {
                        setTrim(item, { start: item.trimStart, length: avail });
                        setLength(item.scene.id, Math.min(15, Math.round(wanted * 2) / 2));
                      }
                    });
                  } else if (event.shiftKey) {
                    // Shift + drag: the same length, another piece of the clip (the film strip slides).
                    dragBlock(event, 3, (dx) => {
                      if (from.length < item.full - 0.05) setTrim(item, { start: Math.min(item.full - from.length, Math.max(0, round(from.start - dx / px))), length: from.length });
                    });
                  } else {
                    // A press in the middle moves the block along the timeline: the scenes change their order.
                    let lastDx = 0;
                    dragBlock(
                      event,
                      4,
                      (dx) => {
                        lastDx = dx;
                        setMoving({ index: item.index, dx });
                      },
                      undefined,
                      () => dropMoved(item, lastDx),
                    );
                  }
                }
              : undefined
          }
          onClick={() => !dragged.current && seek(item.start)}
          onDoubleClick={() => onDouble?.(item)}
          title={canEdit ? `${item.scene.description ?? ""}\n가운데를 끌면 순서 이동, 오른쪽 끝을 끌면 길이, Shift+끌기는 쓰는 부분 이동 (적용을 눌러야 저장됩니다)` : item.scene.description}
        >
          <span className="ed-bh">{header(item)}</span>
          <span className="ed-bb">{body(item)}</span>
          {canEdit && <i className="ed-grip" title={`끌어서 길이 조절 (이 영상은 ${(item.full - item.trimStart).toFixed(1)}초까지, 더 길게 하면 빈 부분을 다시 만들어야 합니다)`} />}
        </button>
      );
    });
  const head = (item: Clip) => `${item.scene.id} ${item.seconds.toFixed(1).replace(/[.]0$/, "")}s${item.trimmed ? " ✂" : ""}${item.missing > 0 ? " ⟳" : ""}`;
  const strip = (path: string, version?: number) => ({ backgroundImage: `url(${posterUrl(project.id, path, version)})` });

  const videoBody = (item: Clip) => {
    const pct = clipPercent(item);
    return (
      <>
        {item.file ? (
          <>
            <span className="ed-film" style={{ ...strip(item.file.path, item.file.mtimeMs), backgroundPosition: `${-item.trimStart * px}px center`, width: `${Math.min(item.seconds, item.full - item.trimStart) * px}px` }} />
            {item.missing > 0 && (
              <span className="ed-empty-tail" style={{ left: `${(item.seconds - item.missing) * px}px` }} title="영상에 없는 부분입니다. 영상을 다시 만들어야 채워집니다.">
                다시 만들기 필요
              </span>
            )}
          </>
        ) : (
          <span className="ed-wait">{STATE_LABEL[item.state]}</span>
        )}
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
        <b id="ed-mode" title="영상을 만드는 방식은 프로젝트 전체에서 하나이고, 제목 탭에서 정합니다.">{MODE_NAMES[projectMode] ?? projectMode.toUpperCase()}</b>
        <span className="hint">제목 탭에서 정한 방식이라 바꿀 수 없습니다. 방식에 맞는 입력만 아래에 나옵니다.</span>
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
                      <button type="button" className="ed-input ed-audio-tile" title={songPlaying ? "멈추기" : "이 장면에 쓰는 노래 구간 듣기"} aria-label="노래 구간 듣기" aria-pressed={songPlaying} onClick={() => playSong(songFile, song)}>
                        {songPlaying ? <Pause size={20} /> : <Play size={20} />}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="ed-input"
                        title={item.kind === "slot" ? `${item.path.replace("assets/images/", "")}: 눌러서 보기·새로 만들기·파일에서 읽기${item.shared ? " (앞뒤 클립이 함께 쓰는 이미지)" : ""}` : item.path}
                        onClick={() => (item.kind === "slot" ? setViewing(item.path) : setLookAt({ kind: item.kind === "video" ? "video" : "image", path: item.path }))}
                      >
                        {item.kind === "video" ? <PosterImg projectId={project.id} path={item.path} alt={item.label} /> : file ? <img src={mediaUrl(project.id, item.path, file.mtimeMs)} alt={item.label} loading="lazy" /> : <span className="ed-empty">{making ? "만드는 중" : "없음"}</span>}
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
                    <span className="ed-label-line" title={item.label}>
                      {item.label}
                      {item.shared ? " ↔" : ""}
                    </span>
                    {item.name && <span className="ed-name" title={item.name}>{item.name}</span>}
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
            {comparing && (compare || (compareAll && joining)) ? (
              compareAll && joining ? (
                <p className="muted ed-pad">전체 비교용 영상을 이어 붙이는 중입니다...</p>
              ) : compare?.left ? (
                <CompareView key={`${compareAll ? "all" : clip.file?.path}/${compare.list.length}`} control={compareCtl} onTime={(t) => setTime(compareAll ? t : clip.start - clip.trimStart + t)} onPlaying={setPlaying} sources={compare.list} initialLeft={compare.left} initialRight={compare.right} mode={compareMode} />
              ) : (
                <p className="muted ed-pad">비교할 영상이 없습니다. 참조 영상을 넣거나(R2V), 영상을 다시 만들어 다른 버전을 만드세요.</p>
              )
            ) : clip.file ? (
              <div className="ed-stage" style={{ aspectRatio: String(ratio), width: `min(100%, ${Math.round(560 * ratio)}px)` }}>
                <video
                  ref={video}
                  key={clip.file.path + clip.file.mtimeMs}
                  src={mediaUrl(project.id, clip.file.path, clip.file.mtimeMs)}
                  className="ed-clickable"
                  onClick={(e) => {
                    // A click on the picture is not play/pause: it asks what to put at this place (the play button and the space bar play).
                    const rect = e.currentTarget.getBoundingClientRect();
                    setSelOverlay(null);
                    setAddMenu({ x: e.clientX, y: e.clientY, time, at: { x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)), y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)) } });
                  }}
                  onLoadedMetadata={(e) => {
                    const el = e.currentTarget;
                    if (el.videoWidth > 0) setRatio(el.videoWidth / el.videoHeight);
                    const job = pending.current;
                    pending.current = null;
                    if (job) {
                      el.currentTime = job.at;
                      if (job.play) void el.play();
                    } else if (clip.trimStart > 0) el.currentTime = clip.trimStart;
                  }}
                  onPlay={() => setPlaying(true)}
                  onPause={() => !video.current?.ended && setPlaying(false)}
                  onSeeked={(e) => setTime(clip.start + e.currentTarget.currentTime - clip.trimStart)}
                  onEnded={ended}
                />
                <OverlayLayer
                  projectId={project.id}
                  overlays={overlays}
                  time={time}
                  playing={playing}
                  selected={selOverlay}
                  autoEdit={autoEdit}
                  onEditStarted={() => setAutoEdit(null)}
                  onSelect={setSelOverlay}
                  onOpen={(id) => {
                    setSelOverlay(id);
                    setOverlayOpen(true);
                  }}
                  onPatch={patchOverlay}
                  onDelete={(id) => {
                    setOverlays(overlays.filter((item) => item.id !== id));
                    setSelOverlay(null);
                    setOverlayOpen(false);
                  }}
                />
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
                <button type="button" disabled={!comparing || !clips.some((item) => item.file)} className={`chip-btn ${compareAll ? "on" : ""}`} onClick={() => setCompareAll(!compareAll)} title="영화 전체를 나란히 비교합니다: 참조 영상(있으면), 지금 쓰는 버전, 버전별(V1, V2 ...). 어떤 클립에 없는 버전은 그 클립에서 지금 쓰는 것으로 채웁니다.">
                  전체
                </button>
              </span>
            </div>
          )}
        </div>

        <aside className="ed-side">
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
            {clip.file && clip.recipe?.continuedFrom && (
              <>
                <dt>이어붙이기</dt>
                <dd title={clip.recipe.continueMode ?? ""} className={clip.recipe.continueMode?.startsWith("motion") ? "" : "warn-text"}>
                  {continueLabel(clip.recipe.continueMode)}
                </dd>
              </>
            )}
            {clip.file && (
              <>
                <dt>영상 크기</dt>
                <dd>{shown?.width ? `${shown.width}×${shown.height}` : "—"}</dd>
                {clip.trimmed && (
                  <>
                    <dt>쓰는 부분</dt>
                    <dd>
                      {clip.trimStart.toFixed(1)}–{(clip.trimStart + clip.seconds).toFixed(1)}초
                    </dd>
                  </>
                )}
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
          <div className="btn-row">
            <button className="btn primary" type="button" disabled={work.working !== null} title={clip.file ? "새 버전으로 다시 만듭니다 (끝나면 아래 '버전'에서 비교하고 고르세요)" : "이 장면의 영상을 만듭니다"} onClick={() => void work.makeClips(clip.index)}>
              <Wand2 size={14} /> {clip.file ? "다시 만들기" : "영상 만들기"}
            </button>
            {clip.file && <CoverButton props={props} file={clip.file} />}
            {clip.file && (clip.file.versions ?? 0) > 1 && (
              <button className="btn" type="button" title="이 클립을 다시 만들 때마다 생긴 버전을 비교하고, 쓸 버전을 고릅니다" onClick={() => versionDialog.open(clip.file!.path, "versions")}>
                버전 {clip.file.versions}개 · 비교하고 고르기
              </button>
            )}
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
        <button type="button" className="ed-act" title="재생선 위치에 글자, 그림, 영상, 타이포그래피를 넣습니다. P1 줄의 빈 곳이나 영상 화면의 원하는 자리를 클릭해도 됩니다." onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); setAddMenu({ x: box.left, y: box.bottom + 4, time }); }}>
          <Type size={14} /> 오버레이 추가
        </button>
        <span className="muted ed-state">{current ? `만드는 중 ${percent}%${props.jobs.pending > 0 ? ` · 대기 ${props.jobs.pending}` : ""}` : work.working ? "준비 중..." : ""}</span>
        <span className="ed-zoom">
          <button type="button" aria-label="실행 취소" title="실행 취소 (Ctrl+Z)" disabled={!history.canUndo} onClick={history.undo}>
            <Undo2 size={15} />
          </button>
          <button type="button" aria-label="다시 실행" title="다시 실행 (Ctrl+Y)" disabled={!history.canRedo} onClick={history.redo}>
            <Redo2 size={15} />
          </button>
          <button type="button" className={`ed-snap ${snapOn ? "on" : ""}`} aria-pressed={snapOn} title="켜 두면 끄는 블록이 재생선과 다른 블록의 끝에 달라붙습니다." onClick={() => setSnapOn(!snapOn)}>
            <Magnet size={14} /> 스냅
          </button>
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
        <span className="ed-applybar">
          <button type="button" className="ed-act" disabled={!draft || applying} title="바꾼 것을 버리고 저장된 상태로 돌아갑니다" onClick={revertDraft}>
            <Undo2 size={14} /> 모두 되돌리기
          </button>
          <button type="button" className="ed-act" disabled={Boolean(draft) || applying || filming} title={draft ? "먼저 '적용'을 눌러 바꾼 것을 저장하세요" : "타임라인의 영상을 순서대로 이어 붙여 renders/final.mp4를 만듭니다. 그다음 완성본 탭에서 소리·자막과 합칩니다."} onClick={() => void makeFilm()}>
            <Film size={14} /> {filming ? "이어 붙이는 중..." : "이어 붙이기"}
          </button>
          <button type="button" className="ed-act ed-apply" disabled={!draft || applying} title={draft ? "영상 길이·순서·쓰는 부분과 오버레이의 변경을 저장합니다. 이어 붙이기와 내보내기에는 저장된 것만 반영됩니다." : "바꾼 것이 없습니다"} onClick={() => void applyDraft()}>
            <Check size={14} /> {applying ? "적용 중..." : "적용"}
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
                style={{ left: item.start * px, width: Math.max(24, (item.end - item.start) * px - 1), top: (overlayRows.rows.get(item.id) ?? 0) * 40, bottom: "auto", height: 38 }}
                title={item.text ?? item.image ?? item.video}
                onPointerDown={(event) => {
                  setSelOverlay(item.id);
                  // A press on the right edge changes the length, a press elsewhere moves the block in time.
                  const grip = (event.target as HTMLElement).closest(".ed-grip") !== null;
                  dragged.current = false;
                  const from = { x: event.clientX, start: item.start, end: item.end };
                  const round = (n: number) => Math.round(n * 10) / 10;
                  dragBlock(event, 3, (dx) => {
                    const dt = dx / px;
                    if (grip) patchOverlay(item.id, { end: round(Math.max(from.start + 0.1, from.end + dt + snapDelta([from.end + dt], item.id))) });
                    else {
                      const shift = Math.max(-from.start, round(dt + snapDelta([from.start + dt, from.end + dt], item.id)));
                      patchOverlay(item.id, { start: round(from.start + shift), end: round(from.end + shift) });
                    }
                  }, () => setOverlayOpen(true));
                }}
                onClick={() => !dragged.current && seek(item.start)}
              >
                <span className="ed-bh">
                  {OVERLAY_KINDS.find((entry) => entry.type === item.type)?.label} {(item.end - item.start).toFixed(1)}s
                </span>
                <span className="ed-bb">{item.image || item.video ? <span className="ed-film" style={strip((item.image ?? item.video) as string)} /> : <span className="ed-txt">{item.text}</span>}</span>
                <i className="ed-grip" title="끌어서 길이 조절" />
              </button>
            )),
          false,
          (event) => setAddMenu({ x: event.clientX, y: event.clientY, time: (event.clientX - event.currentTarget.getBoundingClientRect().left) / px }),
            overlayRows.count > 1 ? overlayRows.count * 40 : undefined,
          )}
          {track(
            "video",
            "V1",
            "ed-video",
            blocks(videoBody, head, (item) => item.file && versionDialog.open(item.file.path, "versions"), true),
            true,
            undefined,
            undefined,
            <button
              type="button"
              className={`ed-link ${linked ? "on" : ""}`}
              aria-pressed={linked}
              aria-label="클립 버전 연결"
              title={linked ? "연결됨: 한 클립의 버전을 바꾸면 모든 클립이 같은 버전으로 바뀝니다 (누르면 해제)" : "연결: 켜면 한 클립의 버전을 바꿀 때 모든 클립이 같은 버전으로 바뀝니다. V1의 영상을 더블 클릭하면 버전별 영상이 보입니다."}
              onClick={() => setLinked(!linked)}
            >
              {linked ? <Link2 size={13} /> : <Link2Off size={13} />}
            </button>,
          )}
          {hasRefVideo && track("ref", "R1", "ed-ref", blocks((item) => (item.recipe?.refVideo ? <span className="ed-film" style={strip(item.recipe.refVideo)} /> : null), head), true)}
          {track("prompt", "T1", "ed-text", blocks((item) => <span className="ed-txt">{promptOf(item) || item.scene.description || ""}</span>, head, () => setEditingPrompt(true)))}
          {track(
            "camera",
            "C1",
            "ed-cam",
            blocks(
              (item) => {
                const entries = asList(opts[item.scene.id]?.camera).map((id) => CAMERAS.find((candidate) => candidate.id === id)).filter((entry): entry is (typeof CAMERAS)[number] => Boolean(entry));
                const phrase = cameraPhrase(opts[item.scene.id]);
                return phrase ? (
                  <span className="ed-camicon" {...bindBubble(<><b>{entries.map((entry) => entry.label).join(" → ") || "카메라"}</b><span>{phrase}</span></>)}>
                    {entries.length > 0 ? entries.map((entry) => <CameraIcon key={entry.id} id={entry.id} size={20} />) : <Camera size={20} aria-hidden />}
                  </span>
                ) : null;
              },
              head,
              () => setEditingCamera(true),
            ),
          )}
          {audio.length === 0
            ? track("audio0", "A1", "ed-audio", <span className="muted ed-none">오디오 없음</span>)
            : audioRows.map((row, i) =>
                track(
                  `audio-${row[0].file.path}`,
                  `A${i + 1}`,
                  "ed-audio",
                  <>
                    {row.map(({ file, at }) => (
                      <div key={file.path} className="ed-block ed-wblock" style={{ left: at * px, width: Math.max(24, Math.min(audioSeconds[file.path] ?? total - at, total - at) * px) }}>
                        <span className="ed-bh">
                          {file.path.replace(/^assets\/audio\//, "")}
                          {audioSeconds[file.path] ? ` ${clock(audioSeconds[file.path])}` : ""}
                        </span>
                        <span className="ed-bb">
                          <Wave projectId={project.id} file={file} pxPerSecond={px} limit={Math.max(0, total - at)} onSeconds={(seconds) => setAudioSeconds((now) => (now[file.path] === seconds ? now : { ...now, [file.path]: seconds }))} />
                        </span>
                      </div>
                    ))}
                  </>,
                  true,
                ),
              )}
          <div className="ed-playhead" style={{ left: LABEL_W + Math.min(time, total) * px }}>
            <i />
          </div>
        </div>
      </div>

      {versionDialog.dialog}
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
          title={picking.kind === "video" ? "참조 영상 추가" : picking.kind === "ref" ? "참조 이미지 추가" : picking.kind === "overlay-image" ? "오버레이 그림 고르기" : picking.kind === "overlay-video" ? "오버레이 영상 고르기" : "이미지 가져오기"}
          accept={picking.kind === "video" || picking.kind === "overlay-video" ? [".mp4", ".mov", ".webm", ".mkv"] : [".png", ".jpg", ".jpeg", ".webp"]}
          projectId={project.id}
          onClose={() => setPicking(null)}
          onPick={(from) => {
            const target = picking;
            setPicking(null);
            if (target.kind === "slot") return void work.importSlot(target.path, from);
            if (target.kind === "overlay-image" || target.kind === "overlay-video") {
              // `path` holds the id of the overlay the file is for.
              (target.kind === "overlay-image" ? importImage(project.id, from) : importVideo(project.id, from))
                .then((path) => {
                  patchOverlay(target.path, target.kind === "overlay-image" ? { image: path } : { video: path });
                  props.onJobsChanged();
                })
                .catch(() => notify("파일을 가져오지 못했습니다."));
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
      {addMenu && (
        <div className="ov-menu-backdrop" onMouseDown={() => setAddMenu(null)}>
          <div className="ov-menu" style={{ left: Math.min(addMenu.x, window.innerWidth - 230), top: Math.min(addMenu.y, window.innerHeight - 200) }} role="menu" aria-label="넣을 오버레이 고르기" onMouseDown={(e) => e.stopPropagation()}>
            <p className="hint">{addMenu.at ? `화면의 이 자리(${Math.round(addMenu.at.x * 100)}%, ${Math.round(addMenu.at.y * 100)}%)에 넣을 것` : `${addMenu.time.toFixed(1)}초에 넣을 것`}</p>
            {OVERLAY_KINDS.map((kind) => (
              <button key={kind.type} type="button" role="menuitem" onClick={() => addOverlay(kind.type, addMenu.time, addMenu.at)}>
                <b>{kind.label}</b>
                <span>{kind.hint}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {overlay && overlayOpen && (
        <OverlayDialog
          projectId={project.id}
          overlay={overlay}
          onPickFile={() => setPicking({ kind: overlay.type === "video" ? "overlay-video" : "overlay-image", path: overlay.id })}
          onChange={(patch) => patchOverlay(overlay.id, patch)}
          onDelete={() => {
            setOverlays(overlays.filter((item) => item.id !== overlay.id));
            setSelOverlay(null);
            setOverlayOpen(false);
          }}
          onClose={() => setOverlayOpen(false)}
        />
      )}
      {bubble}
      {lookAt?.kind === "image" && <Lightbox src={mediaUrl(project.id, lookAt.path, images.find((entry) => entry.path === lookAt.path)?.mtimeMs)} alt={lookAt.path} onClose={() => setLookAt(null)} />}
      {lookAt?.kind === "video" && <VideoPlayer src={mediaUrl(project.id, lookAt.path)} title={lookAt.path} onClose={() => setLookAt(null)} />}
      {editingCamera && (
        <CameraDialog
          title={`${clip.scene.id} 카메라`}
          value={opts[clip.scene.id] ?? {}}
          onChange={(patch) => setOpt(clip.scene.id, patch)}
          presets={presetFile.data?.presets ?? []}
          onSavePreset={(name, setting) => void presetFile.save({ presets: [...(presetFile.data?.presets ?? []), { id: `p-${Date.now()}`, name, setting }] })}
          onDeletePreset={(id) => void presetFile.save({ presets: (presetFile.data?.presets ?? []).filter((preset) => preset.id !== id) })}
          onClose={() => setEditingCamera(false)}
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
