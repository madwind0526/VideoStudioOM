import { ArrowLeftRight, Eye, EyeOff, Pause, Play, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { clipPathOf, clipStatus, defaultMode, modeOf, slotImages, withProjectMode } from "../../shared/scenes.mjs";
import { api, mediaUrl, posterUrl, type MediaFile } from "../api";
import { BIBLE_FILE, type Bible } from "../bible";
import { useJsonFile } from "../useFile";
import { recipeOf, SCENE_OPTS_FILE, type Recipe, type SceneOpts } from "./mediaJobs";
import { refsOfScene, sceneSeconds, type SceneInput } from "./sceneJobs";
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
  label: string;
  path: string;
  video?: boolean;
}

/** The pictures and videos a clip is made from: the recipe of the made clip, else the slots the scene still has to fill. */
function inputsOf(clip: Clip, slots: { path: string; index: number; role: string }[], refs: string[], images: MediaFile[]): Input[] {
  const list: Input[] = [];
  const has = (path: string) => images.some((file) => file.path === path);
  const r = clip.recipe;
  const first = r?.first ?? slots.find((slot) => slot.index === clip.index && slot.role === "first")?.path;
  const last = r?.last ?? slots.find((slot) => slot.index === clip.index && slot.role === "last")?.path;
  if (first) list.push({ label: "첫 이미지", path: first });
  if (last) list.push({ label: "끝 이미지", path: last });
  (r?.refs ?? refs).forEach((path, i) => list.push({ label: `참조 ${i + 1}`, path }));
  if (r?.refVideo) list.push({ label: "참조 영상", path: r.refVideo, video: true });
  return list.map((item) => ({ ...item, path: item.video || has(item.path) ? item.path : `!${item.path}` }));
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
  const savedOpts = useJsonFile<SceneOpts>(project.id, SCENE_OPTS_FILE, notify).data;
  const bible = useJsonFile<Bible>(project.id, BIBLE_FILE, notify).data;
  const [picked, setPicked] = useState(0);
  const [pxPerSecond, setPxPerSecond] = useState(40);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [audioSeconds, setAudioSeconds] = useState<Record<string, number>>({});
  const [meta, setMeta] = useState<{ path: string; width: number; height: number; seconds: number } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // What the next video element has to do once it is loaded: go to this second, and go on playing.
  const pending = useRef<{ at: number; play: boolean } | null>(null);

  const images = detail?.media.images ?? [];
  const videos = detail?.media.videos ?? [];
  const audio = (detail?.media.audio ?? []).slice(0, MAX_AUDIO_ROWS);
  const scenes = plan?.scenes ?? [];
  const opts = withProjectMode(savedOpts, defaultMode(view?.effective.defaults)) as SceneOpts;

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

  const slots = slotImages(scenes, opts);
  const inputs = inputsOf(clip, slots, refsOfScene({ bible, images, opts }, clip.scene), images);
  const hasRefVideo = clips.some((item) => item.recipe?.refVideo);
  const camera = (item: Clip) => String((item.recipe as { camera?: string } | null)?.camera ?? "");
  const shown = meta && clip.file && meta.path === clip.file.path ? meta : null;
  const px = pxPerSecond;
  const laneWidth = total * px;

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

  /** One block per clip, as wide as the clip is long, with a header (name and length) like a timeline editor. */
  const blocks = (body: (item: Clip) => ReactNode, header: (item: Clip) => string) =>
    clips.map((item) => (
      <button key={item.index} type="button" className={`ed-block ${item.state} ${item.index === clip.index ? "on" : ""}`} style={{ left: item.start * px, width: Math.max(24, item.seconds * px - 1) }} onClick={() => seek(item.start)} title={item.scene.description}>
        <span className="ed-bh">{header(item)}</span>
        <span className="ed-bb">{body(item)}</span>
      </button>
    ));
  const head = (item: Clip) => `${item.scene.id} ${item.seconds}s`;
  const strip = (path: string) => ({ backgroundImage: `url(${posterUrl(project.id, path)})` });

  return (
    <div className="section editor">
      <div className="ed-top">
        <aside className="ed-side">
          <h3>입력</h3>
          {inputs.length === 0 ? (
            <p className="muted">이 장면은 입력 이미지가 없습니다.</p>
          ) : (
            <ul className="ed-inputs">
              {inputs.map((item) => {
                const missing = item.path.startsWith("!");
                const path = missing ? item.path.slice(1) : item.path;
                return (
                  <li key={`${item.label}/${path}`} title={path}>
                    {missing ? <span className="ed-empty">없음</span> : <img src={item.video ? posterUrl(project.id, path) : mediaUrl(project.id, path)} alt={item.label} loading="lazy" />}
                    <span>{item.label}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        <div className="ed-preview">
          {clip.file ? (
            <video
              ref={video}
              key={clip.file.path + clip.file.mtimeMs}
              src={mediaUrl(project.id, clip.file.path, clip.file.mtimeMs)}
              controls
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                setMeta({ path: clip.file!.path, width: el.videoWidth, height: el.videoHeight, seconds: el.duration });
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
          ) : (
            <p className="muted">아직 영상이 없습니다. ({STATE_LABEL[clip.state]})</p>
          )}
        </div>

        <aside className="ed-side">
          <h3>클립 정보</h3>
          <dl className="ed-info">
            <dt>장면</dt>
            <dd>{clip.scene.id}</dd>
            <dt>방식</dt>
            <dd>{modeOf(opts, clip.scene).toUpperCase()}</dd>
            <dt>계획 길이</dt>
            <dd>{clip.seconds}초</dd>
            <dt>상태</dt>
            <dd>{STATE_LABEL[clip.state]}</dd>
            {clip.reasons.length > 0 && <><dt>이유</dt><dd>{clip.reasons.join(", ")}</dd></>}
            {clip.file && (
              <>
                <dt>영상 크기</dt>
                <dd>{shown ? `${shown.width}×${shown.height}` : "—"}</dd>
                <dt>실제 길이</dt>
                <dd>{shown ? `${shown.seconds.toFixed(1)}초` : "—"}</dd>
                <dt>FPS</dt>
                <dd>—</dd>
                <dt>파일</dt>
                <dd>{sizeLabel(clip.file.size)}</dd>
              </>
            )}
          </dl>
          <p className="hint">{clip.scene.description}</p>
        </aside>
      </div>

      <div className="ed-bar">
        <button type="button" className="ed-play" onClick={togglePlay} disabled={!clip.file} aria-label={playing ? "일시정지" : "재생"} title={playing ? "일시정지" : "재생"}>
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <span className="ed-clock">
          {clock(time, true)} <span className="muted">/ {clock(total)}</span>
        </span>
        <span className="muted">{clips.length}개 클립</span>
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
          {track("over", "P1", "ed-over", null)}
          {track("video", "V1", "ed-video", blocks((item) => (item.file ? <span className="ed-film" style={strip(item.file.path)} /> : <span className="ed-wait">{STATE_LABEL[item.state]}</span>), head), true)}
          {hasRefVideo && track("ref", "R1", "ed-ref", blocks((item) => (item.recipe?.refVideo ? <span className="ed-film" style={strip(item.recipe.refVideo)} /> : null), head), true)}
          {track("prompt", "T1", "ed-text", blocks((item) => <span className="ed-txt">{item.recipe?.prompt ?? item.scene.description ?? ""}</span>, head))}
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
    </div>
  );
}
