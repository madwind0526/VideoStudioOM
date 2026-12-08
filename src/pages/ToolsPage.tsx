import { Download, Pause, Play, Sparkles } from "lucide-react";
import { Children, useEffect, useRef, useState } from "react";
import { api, ApiError, mediaUrl, type MediaFile, type ProjectSettingsView, type ProjectSummary } from "../api";
import { useDragOrder } from "../dragOrder";
import { ascending } from "../sortOptions";
import ImageSlot from "../components/ImageSlot";
import JobList from "../components/JobList";
import MediaCard from "../components/MediaCard";
import UpscaleDialog from "../components/UpscaleDialog";
import Lightbox, { stepIn } from "../components/Lightbox";
import ResetTitle from "../components/ResetTitle";
import { useFavorites, type Favorites, type SortOrder } from "../components/LibraryBrowser";
import { startItems, stamp } from "../sections/mediaJobs";
import type { SectionProps } from "../sections/types";
import { useJobs, useProjectDetail } from "../useProject";
import { VideoSlot } from "./ClipsPage";

export type ToolKind = "image-tools" | "video-tools" | "image-compare" | "video-compare";

const TITLES: Record<ToolKind, { title: string; sub: string }> = {
  "image-tools": { title: "이미지 툴", sub: "그림의 형식을 바꾸고, GIF를 만들고, 이어 붙이고, 크기·회전을 고칩니다." },
  "video-tools": { title: "동영상 툴", sub: "영상의 형식을 바꾸고, 합치고, 자르고, 속도·소리를 고치고, 장면을 뽑습니다." },
  "image-compare": { title: "이미지 비교", sub: "그림 두 장을 나란히 놓거나, 절반씩 맞붙여서 비교합니다." },
  "video-compare": { title: "동영상 비교", sub: "영상 두 편을 같이 재생하며 나란히, 또는 절반씩 맞붙여서 비교합니다." },
};

/** Tools work on the files of the image library (the hidden project), where PC files are taken in first. */
const LIBRARY = "_images";

export default function ToolsPage({ tool, jobTick, notify, onReset }: { tool: ToolKind; jobTick: number; notify: (text: string) => void; onReset: () => void }) {
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [view, setView] = useState<ProjectSettingsView | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    api<{ project: ProjectSummary }>("POST", "/api/images/ensure", {})
      .then(async (made) => {
        const settings = await api<ProjectSettingsView>("GET", `/api/projects/${LIBRARY}/settings`);
        if (alive) {
          setProject(made.project);
          setView(settings);
        }
      })
      .catch((e) => alive && setError(e instanceof ApiError ? e.message : "보관함을 열지 못했습니다."));
    return () => {
      alive = false;
    };
  }, []);

  if (error) return <p className="error" style={{ padding: 24 }}>{error}</p>;
  if (!project) return <p className="muted" style={{ padding: 24 }}>보관함을 여는 중입니다...</p>;
  return <Tool tool={tool} project={project} view={view} jobTick={jobTick} notify={notify} onReset={onReset} />;
}

function Tool({ tool, project, view, jobTick, notify, onReset }: { tool: ToolKind; project: ProjectSummary; view: ProjectSettingsView | null; jobTick: number; notify: (text: string) => void; onReset: () => void }) {
  const { detail, reload } = useProjectDetail(project.id, jobTick);
  const jobs = useJobs(jobTick);
  const favorites = useFavorites(project.id);
  const [order, setOrder] = useState<SortOrder>("time");
  const images = detail?.media.images ?? [];
  const videos = detail?.media.videos ?? [];
  const audios = detail?.media.audio ?? [];
  const [tab, setTab] = useState("convert");
  const props: SectionProps = {
    project,
    detail,
    view,
    jobs: { current: jobs.current, history: jobs.history, pending: jobs.pending, paused: jobs.paused },
    onJobsChanged: () => {
      void jobs.reload();
      void reload();
    },
    onChanged: () => undefined,
    notify,
  };
  const { title, sub } = TITLES[tool];
  return (
    <div className="page">
      <div className="section">
        <ResetTitle onReset={onReset}>{title}</ResetTitle>
        <span className="hint">{sub}</span>
        <div style={{ marginTop: 14 }}>
          {(tool === "image-tools" || tool === "video-tools") && (
            <>
              <div className="tabs" role="tablist">
                {TABS[tool === "image-tools" ? "image" : "video"].map((item) => (
                  <button key={item.id} className="tab" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}>
                    {item.label}
                  </button>
                ))}
              </div>
              <div style={{ marginTop: 14 }}>
                {tab === "convert" ? (
                  <Convert kind={tool === "image-tools" ? "image" : "video"} props={props} files={tool === "image-tools" ? images : videos} images={images} favorites={favorites} order={order} onOrder={setOrder} />
                ) : (
                  <EditTool key={`${tool}-${tab}`} op={tab as EditOp} kind={tool === "image-tools" ? "image" : "video"} props={props} images={images} videos={videos} audios={audios} favorites={favorites} order={order} onOrder={setOrder} />
                )}
              </div>
            </>
          )}
          {tool === "image-compare" && <ImageCompare props={props} images={images} favorites={favorites} order={order} onOrder={setOrder} />}
          {tool === "video-compare" && <VideoCompare props={props} videos={videos} />}
        </div>
        {(tool === "image-tools" || tool === "video-tools") && (
          <JobList projectId={project.id} jobs={jobs.history} outputs={["assets/images/", "assets/video/", "assets/audio/"]} pending={jobs.pending} paused={jobs.paused} onChanged={props.onJobsChanged} />
        )}
      </div>
    </div>
  );
}

interface CommonProps {
  props: SectionProps;
  images: MediaFile[];
  favorites: Favorites;
  order: SortOrder;
  onOrder: (order: SortOrder) => void;
}

const FORMATS = { image: ["png", "jpg", "webp"], video: ["mp4", "webm", "mov"] } as const;

/** One file in, the same file in another type out (saved next to the others in the library, with a download link). */
function Convert({ kind, props, files, images, favorites, order, onOrder }: CommonProps & { kind: "image" | "video"; files: MediaFile[] }) {
  const { project, jobs, notify, onJobsChanged } = props;
  const formats = FORMATS[kind];
  const [source, setSource] = useState<string[]>([]);
  const [format, setFormat] = useState<string>(formats[0]);
  const [quality, setQuality] = useState("90");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const converted = files.filter((file) => file.path.includes("/conv-")).sort((a, b) => b.mtimeMs - a.mtimeMs);
  const viewer = usePictureViewer(project, converted);
  const [enlarging, setEnlarging] = useState<MediaFile | null>(null);
  const lossless = kind === "image" && format === "png";

  async function make() {
    setError("");
    if (!source[0]) return setError(kind === "image" ? "그림을 고르세요." : "영상을 고르세요.");
    const number = Number(quality);
    if (!(number >= 1 && number <= 100)) return setError("품질은 1~100 사이로 입력하세요.");
    const output = `assets/${kind === "image" ? "images" : "video"}/conv-${stamp()}.${format}`;
    setBusy(true);
    try {
      await startItems(project.id, [{ tool: "media_convert", label: `${kind === "image" ? "그림" : "영상"} ${format.toUpperCase()} 변환`, record: { kind, prompt: `${format} 변환` } as never, inputs: { kind, format, quality: number, input_path: source[0], output_path: output } }]);
      notify("변환을 시작했습니다.");
      onJobsChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "작업을 시작하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="gen-card">
      {viewer.node}
      {enlarging && <UpscaleDialog projectId={project.id} file={enlarging} kind={kind} jobs={props.jobs} notify={notify} onJobsChanged={onJobsChanged} onClose={() => setEnlarging(null)} />}
      {kind === "image" ? (
        <ImageSlot gif props={props} images={images} favorites={favorites} order={order} onOrder={onOrder} label="1. 바꿀 그림" value={source} max={1} onChange={setSource} />
      ) : (
        <VideoSlot props={props} sources={files.filter((file) => !file.path.includes("/conv-"))} value={source[0] ?? ""} onChange={(path) => setSource(path ? [path] : [])} label="1. 바꿀 영상" />
      )}
      <div className="fields" style={{ marginTop: 14 }}>
        <div className="field">
          <label htmlFor="conv-format">2. 바꿀 형식</label>
          <select id="conv-format" value={format} onChange={(event) => setFormat(event.target.value)}>
            {ascending(formats, (item) => item).map((item) => (
              <option key={item} value={item}>
                {item.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="conv-quality">품질 (1~100)</label>
          <input id="conv-quality" type="number" min={1} max={100} step={1} value={quality} disabled={lossless} onChange={(event) => setQuality(event.target.value)} />
          {lossless && <span className="hint">이 형식은 품질 설정이 없습니다.</span>}
        </div>
      </div>
      {error && <p className="error" style={{ marginTop: 10 }}>{error}</p>}
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn primary" type="button" disabled={busy || jobs.current !== null} onClick={() => void make()} title={jobs.current ? "다른 작업이 끝난 뒤에 시작할 수 있습니다." : undefined}>
          <Sparkles size={16} /> {jobs.current ? "다른 작업 진행 중" : "변환하기"}
        </button>
      </div>
      <h3 style={{ margin: "18px 0 8px" }}>
        변환한 파일 <span className="count">{converted.length}</span>
      </h3>
      {converted.length === 0 ? (
        <p className="muted">아직 변환한 파일이 없습니다.</p>
      ) : (
        <div className="pl-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
          {converted.map((file) => (
            <MediaCard key={file.path} props={props} file={file} favorites={favorites} onEnlarge={() => setEnlarging(file)} media={kind === "image" ? <PictureButton project={project} file={file} viewer={viewer} /> : <video src={mediaUrl(project.id, file.path, file.mtimeMs)} controls preload="metadata" style={{ width: "100%", borderRadius: 8, background: "#000" }} />}>
              <div className="row" style={{ justifyContent: "space-between", marginTop: 6 }}>
                <span className="muted" style={{ fontSize: 12 }}>
                  {file.path.split(".").pop()?.toUpperCase()} · {file.size >= 1048576 ? `${(file.size / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(file.size / 1024))}KB`}
                </span>
                <a className="btn" href={mediaUrl(project.id, file.path, file.mtimeMs)} download={file.path.split("/").pop()} title="내려받기">
                  <Download size={15} /> 내려받기
                </a>
              </div>
            </MediaCard>
          ))}
        </div>
      )}
    </section>
  );
}

const TRANSITION_LABELS: [string, string][] = [
  ["none", "없음 (바로 넘김)"],
  ["fade", "페이드"],
  ["dissolve", "디졸브"],
  ["wipeleft", "와이프 ←"],
  ["wiperight", "와이프 →"],
  ["slideleft", "슬라이드 ←"],
  ["slideright", "슬라이드 →"],
  ["circleopen", "원형으로 열기"],
  ["zoomin", "줌인"],
  ["pixelize", "픽셀화"],
];

type EditOp = "gif" | "stitch" | "adjust" | "join" | "trim" | "speed" | "audio" | "frame";
const EDIT_HELP: Record<EditOp, string> = {
  gif: "고른 그림을 차례로 보여 주는 GIF를 만듭니다. 장당 시간과 화면 전환 효과를 고를 수 있습니다.",
  stitch: "고른 그림을 가로 또는 세로로 이어 붙여 한 장으로 만듭니다.",
  adjust: "크기, 회전, 뒤집기, 흑백·선명하게·흐리게 같은 효과를 한 번에 적용합니다.",
  join: "고른 영상을 차례로 이어 붙입니다. 영상 사이에 화면 전환 효과를 넣을 수 있습니다.",
  trim: "영상의 필요한 구간만 잘라 냅니다.",
  speed: "영상의 재생 속도를 바꿉니다 (소리 높이는 그대로).",
  audio: "영상에서 소리만 mp3로 뽑거나, 영상의 소리를 없앱니다.",
  frame: "영상의 원하는 시점을 그림(PNG) 한 장으로 뽑습니다.",
};

/** A list of videos chosen one after the other (from the library or a file), with up / down / remove. */
function VideoList({ props, sources, value, onChange, label }: { props: SectionProps; sources: MediaFile[]; value: string[]; onChange: (paths: string[]) => void; label: string }) {
  const dragItem = useDragOrder(value, onChange);
  return (
    <div>
      <VideoSlot props={props} sources={sources} value="" onChange={(path) => path && !value.includes(path) && onChange([...value, path])} label={label} />
      {value.length > 0 && (
        <ol style={{ margin: "10px 0 0", paddingLeft: 22 }}>
          {value.map((path, index) => (
            <li key={path} {...dragItem(index)} style={{ marginBottom: 4, padding: "2px 4px", borderRadius: 6, ...dragItem(index).style }} title={value.length > 1 ? "끌어서 순서를 바꿉니다" : undefined}>
              <span title={path}>{path.slice(path.lastIndexOf("/") + 1)}</span>{" "}
              <button className="btn" type="button" onClick={() => onChange(value.filter((item) => item !== path))} aria-label="빼기" title="빼기">
                빼기
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Click a picture to see it large (wheel zooms, < > show the others of the list). */
function usePictureViewer(project: ProjectSummary, files: MediaFile[]) {
  const [open, setOpen] = useState<string | null>(null);
  const pictures = files.filter((file) => /\.(png|jpe?g|webp|gif)$/i.test(file.path));
  const current = pictures.find((file) => file.path === open);
  return {
    open: setOpen,
    node: current ? <Lightbox src={mediaUrl(project.id, current.path, current.mtimeMs)} alt={current.path} onClose={() => setOpen(null)} onStep={stepIn(pictures.map((file) => file.path), current.path, setOpen)} /> : null,
  };
}

function PictureButton({ project, file, viewer }: { project: ProjectSummary; file: MediaFile; viewer: { open: (path: string) => void } }) {
  return (
    <button type="button" title="크게 보기" onClick={() => viewer.open(file.path)} style={{ display: "block", width: "100%", padding: 0, border: 0, background: "none", cursor: "zoom-in" }}>
      <img src={mediaUrl(project.id, file.path, file.mtimeMs)} alt="" style={{ width: "100%", borderRadius: 8 }} />
    </button>
  );
}

/** The files the edit tools made (named tool-…), newest first. */
function MadeFiles({ props, files, favorites }: { props: SectionProps; files: MediaFile[]; favorites: Favorites }) {
  const { project } = props;
  const made = files.filter((file) => file.path.includes("/tool-")).sort((a, b) => b.mtimeMs - a.mtimeMs);
  const viewer = usePictureViewer(project, made);
  const [enlarging, setEnlarging] = useState<MediaFile | null>(null);
  return (
    <>
      {viewer.node}
      {enlarging && <UpscaleDialog projectId={project.id} file={enlarging} kind={/\.(mp4|webm|mov)$/i.test(enlarging.path) ? "video" : "image"} jobs={props.jobs} notify={props.notify} onJobsChanged={props.onJobsChanged} onClose={() => setEnlarging(null)} />}
      <h3 style={{ margin: "18px 0 8px" }}>
        만든 파일 <span className="count">{made.length}</span>
      </h3>
      <span className="hint">영상은 영상 clip 메뉴의 "만든 영상"과 라이브러리의 "영상 clip"에도 올라갑니다.</span>
      {made.length === 0 ? (
        <p className="muted">아직 만든 파일이 없습니다.</p>
      ) : (
        <div className="pl-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", marginTop: 8 }}>
          {made.map((file) => {
            const url = mediaUrl(project.id, file.path, file.mtimeMs);
            const ext = file.path.split(".").pop()?.toLowerCase() ?? "";
            const video = ["mp4", "webm", "mov"].includes(ext);
            return (
              <MediaCard key={file.path} props={props} file={file} favorites={favorites} onEnlarge={video || ["png", "jpg", "jpeg", "webp"].includes(ext) ? () => setEnlarging(file) : undefined} media={video ? <video src={url} controls preload="metadata" style={{ width: "100%", borderRadius: 8, background: "#000" }} /> : ext === "mp3" ? <audio src={url} controls style={{ width: "100%" }} /> : <PictureButton project={project} file={file} viewer={viewer} />}>
                <div className="row" style={{ justifyContent: "space-between", marginTop: 6 }}>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {ext.toUpperCase()} · {file.size >= 1048576 ? `${(file.size / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(file.size / 1024))}KB`}
                  </span>
                  <a className="btn" href={url} download={file.path.split("/").pop()} title="내려받기">
                    <Download size={15} /> 내려받기
                  </a>
                </div>
              </MediaCard>
            );
          })}
        </div>
      )}
    </>
  );
}

/** One edit tool (an `op` of server/engine/edit.mjs): choose the files, set the options, start the job. */
function EditTool({ op, kind, props, images, videos, audios, favorites, order, onOrder }: CommonProps & { op: EditOp; kind: "image" | "video"; videos: MediaFile[]; audios: MediaFile[] }) {
  const { project, jobs, notify, onJobsChanged } = props;
  const [pictures, setPictures] = useState<string[]>([]);
  const [clips, setClips] = useState<string[]>([]);
  const [opt, setOpt] = useState<Record<string, string>>({ delay: "1", effect: "fade", transition: "0.5", width: "", fps: "15", loops: "0", direction: "h", rotate: "0", flip: "none", look: "none", start: "0", end: "0", factor: "1.5", mode: "mp3", time: "0", audio: "yes" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key: string) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setOpt((now) => ({ ...now, [key]: event.target.value }));
  const multi = op === "gif" || op === "stitch";
  const joining = op === "join";
  const picked = kind === "image" ? pictures : clips;
  // "장면 뽑기": the player and the time box follow each other.
  const player = useRef<HTMLVideoElement>(null);
  const typedAt = useRef(0);
  const follow = () => player.current && Date.now() - typedAt.current > 600 && setOpt((now) => ({ ...now, time: player.current!.currentTime.toFixed(2) }));

  const field = (key: string, label: string, o: { min?: number; max?: number; step?: number; hint?: string; placeholder?: string } = {}) => (
    <div className="field">
      <label htmlFor={`ed-${key}`}>{label}</label>
      <input id={`ed-${key}`} type="number" min={o.min} max={o.max} step={o.step} placeholder={o.placeholder} value={opt[key]} onChange={set(key)} />
      {o.hint && <span className="hint">{o.hint}</span>}
    </div>
  );
  const choice = (key: string, label: string, list: [string, string][]) => (
    <div className="field">
      <label htmlFor={`ed-${key}`}>{label}</label>
      <select id={`ed-${key}`} value={opt[key]} onChange={set(key)}>
        {list.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );

  async function make() {
    setError("");
    const count = picked.length;
    if (count === 0) return setError(kind === "image" ? "그림을 고르세요." : "영상을 고르세요.");
    if ((multi || joining) && count < 2) return setError(`${kind === "image" ? "그림" : "영상"}을 2${kind === "image" ? "장" : "개"} 이상 고르세요.`);
    const n = (key: string) => Number(opt[key]);
    const inputsBase: Record<string, unknown> = { op };
    const ext = op === "gif" ? "gif" : op === "stitch" || op === "frame" ? "png" : op === "audio" ? (opt.mode === "mp3" ? "mp3" : "mp4") : kind === "image" ? (/\.(jpe?g|webp)$/i.test(pictures[0] ?? "") ? (pictures[0].split(".").pop() as string).toLowerCase() : "png") : "mp4";
    const folder = ext === "mp3" ? "audio" : ["mp4", "webm", "mov"].includes(ext) ? "video" : "images";
    const output = `assets/${folder}/tool-${op}-${stamp()}.${ext}`;
    if (multi || joining) inputsBase.input_paths = picked;
    else inputsBase.input_path = picked[0];
    if (op === "gif") Object.assign(inputsBase, { delay: n("delay"), effect: opt.effect, transition: n("transition"), width: n("width") || 640, fps: n("fps"), loops: n("loops") });
    if (op === "stitch") inputsBase.direction = opt.direction;
    if (op === "adjust") Object.assign(inputsBase, { kind, width: n("width") || 0, rotate: n("rotate"), flip: opt.flip, look: opt.look });
    if (op === "join") Object.assign(inputsBase, { effect: opt.effect, transition: n("transition"), width: n("width") || 0, audio: opt.audio === "yes" });
    if (op === "trim") Object.assign(inputsBase, { start: n("start"), end: n("end") });
    if (op === "speed") inputsBase.factor = n("factor");
    if (op === "audio") inputsBase.mode = opt.mode;
    if (op === "frame") inputsBase.time = n("time");
    setBusy(true);
    try {
      await startItems(project.id, [{ tool: "media_edit", label: EDIT_LABEL[op], record: { kind, prompt: EDIT_LABEL[op] } as never, inputs: { ...inputsBase, output_path: output } }]);
      notify("작업을 시작했습니다. 끝나면 아래 '만든 파일'에 나타납니다.");
      onJobsChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "작업을 시작하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const transitions = TRANSITION_LABELS;
  return (
    <section className="gen-card">
      <p className="hint">{EDIT_HELP[op]}</p>
      {kind === "image" ? (
        <ImageSlot gif props={props} images={images} favorites={favorites} order={order} onOrder={onOrder} label={multi ? "1. 그림 (끌어서 순서 바꾸기)" : "1. 그림"} value={pictures} max={multi ? 30 : 1} numbered={multi} onChange={setPictures} />
      ) : joining ? (
        <VideoList props={props} sources={videos} value={clips} onChange={setClips} label="1. 합칠 영상 (끌어서 순서 바꾸기)" />
      ) : (
        <VideoSlot props={props} sources={videos} value={clips[0] ?? ""} onChange={(path) => setClips(path ? [path] : [])} label="1. 영상" player={op === "frame" ? { ref: player, onTime: follow } : undefined} />
      )}
      <div className="fields" style={{ marginTop: 14 }}>
        {op === "gif" && (
          <>
            {field("delay", "장당 시간 (초)", { min: 0.1, max: 10, step: 0.1 })}
            {choice("effect", "화면 전환 효과", transitions)}
            {opt.effect !== "none" && field("transition", "전환 시간 (초)", { min: 0.1, max: 2, step: 0.1, hint: "장당 시간보다 짧아야 합니다." })}
            {field("width", "가로 크기 (px)", { min: 120, max: 1920, step: 10, placeholder: "640" })}
            {field("fps", "초당 프레임", { min: 5, max: 30, step: 1 })}
            {field("loops", "반복 횟수", { min: 0, max: 100, step: 1, hint: "0은 계속 반복합니다." })}
          </>
        )}
        {op === "stitch" &&
          choice("direction", "이어 붙이는 방향", [
            ["h", "가로로 (옆으로)"],
            ["v", "세로로 (아래로)"],
          ])}
        {op === "adjust" && (
          <>
            {field("width", "가로 크기 (px)", { min: 16, max: 7680, step: 10, placeholder: "그대로", hint: "비워 두면 크기를 바꾸지 않습니다. 비율은 유지됩니다." })}
            {choice("rotate", "회전", [
              ["0", "안 돌림"],
              ["90", "오른쪽으로 90°"],
              ["180", "180°"],
              ["270", "왼쪽으로 90°"],
            ])}
            {choice("flip", "뒤집기", [
              ["none", "안 뒤집음"],
              ["h", "좌우"],
              ["v", "위아래"],
              ["both", "좌우 + 위아래"],
            ])}
            {choice("look", "효과", [
              ["none", "없음"],
              ["gray", "흑백"],
              ["sharpen", "선명하게"],
              ["blur", "흐리게"],
            ])}
          </>
        )}
        {op === "join" && (
          <>
            {choice("effect", "화면 전환 효과", transitions)}
            {opt.effect !== "none" && field("transition", "전환 시간 (초)", { min: 0.1, max: 3, step: 0.1, hint: "가장 짧은 영상의 절반보다 짧아야 합니다." })}
            {field("width", "가로 크기 (px)", { min: 160, max: 3840, step: 10, placeholder: "첫 영상 크기", hint: "다른 크기의 영상은 이 크기에 맞춰(검은 여백) 넣습니다." })}
            {choice("audio", "소리", [
              ["yes", "넣기 (모든 영상에 소리가 있을 때)"],
              ["no", "뺀다"],
            ])}
          </>
        )}
        {op === "trim" && (
          <>
            {field("start", "시작 (초)", { min: 0, step: 0.1 })}
            {field("end", "끝 (초)", { min: 0, step: 0.1, hint: "0이면 영상 끝까지." })}
          </>
        )}
        {op === "speed" && field("factor", "배속", { min: 0.25, max: 4, step: 0.25, hint: "0.25 (느리게) ~ 4 (빠르게). 1.5면 1.5배 빠릅니다." })}
        {op === "audio" &&
          choice("mode", "작업", [
            ["mp3", "소리만 mp3로 뽑기"],
            ["remove", "영상에서 소리 없애기"],
          ])}
        {op === "frame" && (
          <div className="field">
            <label htmlFor="ed-time">시점 (초)</label>
            <input
              id="ed-time"
              type="number"
              min={0}
              step={0.01}
              value={opt.time}
              onChange={(event) => {
                set("time")(event);
                // Typing a time moves the player to it (the box is then left alone for a moment, so what is typed is not rewritten).
                typedAt.current = Date.now();
                if (player.current && Number.isFinite(Number(event.target.value))) player.current.currentTime = Number(event.target.value);
              }}
            />
          </div>
        )}
      </div>
      {error && <p className="error" style={{ marginTop: 10 }}>{error}</p>}
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn primary" type="button" disabled={busy || jobs.current !== null} onClick={() => void make()} title={jobs.current ? "다른 작업이 끝난 뒤에 시작할 수 있습니다." : undefined}>
          <Sparkles size={16} /> {jobs.current ? "다른 작업 진행 중" : "만들기"}
        </button>
      </div>
      <MadeFiles props={props} favorites={favorites} files={op === "audio" && opt.mode === "mp3" ? audios : op === "gif" || op === "stitch" || op === "frame" || kind === "image" ? images : videos} />
    </section>
  );
}

const EDIT_LABEL: Record<EditOp, string> = { gif: "GIF 만들기", stitch: "그림 이어 붙이기", adjust: "크기·회전·효과", join: "영상 합하기", trim: "영상 자르기", speed: "영상 속도", audio: "소리 처리", frame: "장면 뽑기" };
const TABS: Record<"image" | "video", { id: string; label: string }[]> = {
  image: [
    { id: "convert", label: "Type 변경" },
    { id: "gif", label: "GIF 만들기" },
    { id: "stitch", label: "이어 붙이기" },
    { id: "adjust", label: "크기·회전·효과" },
  ],
  video: [
    { id: "convert", label: "Type 변경" },
    { id: "join", label: "합하기" },
    { id: "trim", label: "자르기" },
    { id: "speed", label: "속도" },
    { id: "audio", label: "소리" },
    { id: "frame", label: "장면 뽑기" },
    { id: "adjust", label: "크기·회전·효과" },
  ],
};

type Mode = "side" | "split";

/** The two ways of looking at a pair: both whole next to each other, or one half of each joined at a movable line. */
function ModeButtons({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  return (
    <div className="row" style={{ gap: 8, margin: "14px 0" }} role="group" aria-label="비교 방식">
      <button className={`btn${mode === "side" ? " primary" : ""}`} type="button" aria-pressed={mode === "side"} onClick={() => onChange("side")} title="둘을 나란히 놓고 전체를 비교합니다.">
        나란히 (전체 비교)
      </button>
      <button className={`btn${mode === "split" ? " primary" : ""}`} type="button" aria-pressed={mode === "split"} onClick={() => onChange("split")} title="하나의 절반과 다른 하나의 절반을 한 화면에 이어 붙여 비교합니다.">
        반반 (절반씩 비교)
      </button>
    </div>
  );
}

/** Two stacked pictures of the same box; the second one shows only right of `at` percent, with a line between them. */
function Split({ at, onAt, children }: { at: number; onAt: (value: number) => void; children: [React.ReactNode, React.ReactNode] }) {
  return (
    <div>
      <div style={{ position: "relative", display: "grid", maxWidth: 1100, background: "#000", borderRadius: 8, overflow: "hidden" }}>
        <div style={{ gridArea: "1 / 1" }}>{children[0]}</div>
        <div style={{ gridArea: "1 / 1", clipPath: `inset(0 0 0 ${at}%)` }}>{children[1]}</div>
        <div style={{ position: "absolute", top: 0, bottom: 0, left: `${at}%`, width: 1, background: "rgba(255,255,255,0.9)", boxShadow: "0 0 1px rgba(0,0,0,0.6)", pointerEvents: "none" }} />
        <span style={{ position: "absolute", top: 8, left: 8, padding: "2px 8px", borderRadius: 6, background: "rgba(0,0,0,0.6)", color: "#fff", fontSize: 12 }}>A</span>
        <span style={{ position: "absolute", top: 8, right: 8, padding: "2px 8px", borderRadius: 6, background: "rgba(0,0,0,0.6)", color: "#fff", fontSize: 12 }}>B</span>
      </div>
      <input type="range" min={0} max={100} value={at} aria-label="나누는 위치" onChange={(event) => onAt(Number(event.target.value))} style={{ width: "100%", maxWidth: 1100, marginTop: 8 }} />
      <span className="hint">선 위치를 끌면 A와 B가 나뉘는 곳이 움직입니다 (가운데: 절반씩).</span>
    </div>
  );
}

interface View {
  scale: number;
  x: number;
  y: number;
}
const FIT: View = { scale: 1, x: 0, y: 0 };
const PANE_STYLE: React.CSSProperties = { position: "relative", height: "68vh", minHeight: 320, overflow: "hidden", background: "#000", borderRadius: 8, touchAction: "none" };
const TAG: React.CSSProperties = { position: "absolute", top: 8, padding: "2px 8px", borderRadius: 6, background: "rgba(0,0,0,0.6)", color: "#fff", fontSize: 12, pointerEvents: "none" };

/** A box that zooms (wheel) and pans (drag) its content; the view is owned by the caller so several boxes move together. */
function ZoomPane({ view, onView, children, label, split }: { view: View; onView: (view: View) => void; children: React.ReactNode; label?: string; split?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const live = useRef({ view, onView });
  live.current = { view, onView };
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { view: now, onView: set } = live.current;
      const rect = element.getBoundingClientRect();
      const scale = Math.min(32, Math.max(1, now.scale * (event.deltaY < 0 ? 1.15 : 1 / 1.15)));
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      // Keep the point under the cursor where it is.
      const k = scale / now.scale;
      set(scale === 1 ? FIT : { scale, x: px - (px - now.x) * k, y: py - (py - now.y) * k });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);
  function down(event: React.PointerEvent) {
    if (view.scale === 1) return;
    const start = { x: event.clientX - view.x, y: event.clientY - view.y };
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => live.current.onView({ ...live.current.view, x: e.clientX - start.x, y: e.clientY - start.y });
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  }
  const layer = (node: React.ReactNode) => (
    <div style={{ position: "absolute", inset: 0, transformOrigin: "0 0", transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, imageRendering: view.scale >= 4 ? "pixelated" : "auto" }}>{node}</div>
  );
  return (
    <div ref={box} data-pane="" style={{ ...PANE_STYLE, cursor: view.scale > 1 ? "grab" : "zoom-in" }} onPointerDown={down} onDoubleClick={() => onView(FIT)}>
      {split === undefined ? (
        layer(children)
      ) : (
        // The cut is made outside the zoomed layer, so the line and the picture edge stay together while zooming.
        <>
          <div style={{ position: "absolute", inset: 0 }}>{layer(Children.toArray(children)[0])}</div>
          <div style={{ position: "absolute", inset: 0, clipPath: `inset(0 0 0 ${split}%)` }}>{layer(Children.toArray(children)[1])}</div>
        </>
      )}
      {label && <span style={{ ...TAG, left: 8 }}>{label}</span>}
    </div>
  );
}

const fillImage = (src: string, onSize?: (width: number, height: number) => void): React.ReactNode => <img src={src} alt="" draggable={false} onLoad={(event) => onSize?.(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} style={{ width: "100%", height: "100%", objectFit: "contain", display: "block", userSelect: "none" }} />;

function ImageCompare({ props, images, favorites, order, onOrder }: CommonProps) {
  const { project } = props;
  const [a, setA] = useState<string[]>([]);
  const [b, setB] = useState<string[]>([]);
  const [mode, setMode] = useState<Mode>("side");
  const [at, setAt] = useState(50);
  const [view, setView] = useState<View>(FIT);
  const root = useRef<HTMLDivElement>(null);
  const sizes = useRef<{ a?: [number, number]; b?: [number, number] }>({});
  const url = (path: string) => mediaUrl(project.id, path, images.find((file) => file.path === path)?.mtimeMs);
  const [pathA, pathB] = [a[0], b[0]];
  const zoom = (factor: number) => setView((now) => (now.scale * factor <= 1 ? FIT : { scale: Math.min(32, now.scale * factor), x: now.x, y: now.y }));

  useEffect(() => {
    setView(FIT);
  }, [pathA, pathB]);

  // 1:1: the bigger picture is shown with one screen pixel per picture pixel (the smaller one is stretched to the same place).
  const actualSize = () => {
    const pane = root.current?.querySelector("[data-pane]");
    const fits = [sizes.current.a, sizes.current.b].filter((size): size is [number, number] => Boolean(size));
    if (!pane || fits.length === 0) return;
    const box = pane.getBoundingClientRect();
    const fit = Math.min(...fits.map(([w, h]) => Math.min(box.width / w, box.height / h)));
    const scale = Math.min(32, Math.max(1, 1 / fit));
    setView({ scale, x: (box.width * (1 - scale)) / 2, y: (box.height * (1 - scale)) / 2 });
  };
  const labelA = "A";
  const labelB = "B";
  return (
    <section className="gen-card" ref={root}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignItems: "start" }}>
        <div style={{ minWidth: 0 }}>
          <ImageSlot gif props={props} images={images} favorites={favorites} order={order} onOrder={onOrder} label="A 그림 (왼쪽)" value={a} max={1} onChange={setA} />
        </div>
        <div style={{ minWidth: 0 }}>
          <ImageSlot gif props={props} images={images} favorites={favorites} order={order} onOrder={onOrder} label="B 그림 (오른쪽)" value={b} max={1} onChange={setB} />
        </div>
      </div>
      <div className="row" style={{ gap: 16, alignItems: "center", flexWrap: "wrap" }}>
        <ModeButtons mode={mode} onChange={setMode} />
        <div className="row" style={{ gap: 6, alignItems: "center" }} role="group" aria-label="확대/축소">
          <button className="btn" type="button" onClick={() => zoom(1 / 1.5)} title="축소" aria-label="축소">
            −
          </button>
          <button className="btn" type="button" onClick={() => zoom(1.5)} title="확대" aria-label="확대">
            +
          </button>
          <button className="btn" type="button" onClick={() => setView(FIT)} title="화면에 맞춤 (더블클릭)">
            맞춤
          </button>
          <button className="btn" type="button" onClick={actualSize} title="큰 쪽 그림의 실제 픽셀 크기(1:1)로 보여 줍니다. 확대 전후의 선명함은 이 크기에서 비교하세요.">
            1:1
          </button>
          <span className="muted">{Math.round(view.scale * 100)}%</span>
        </div>
      </div>
      {!pathA || !pathB ? (
        <p className="muted">비교할 그림 두 장을 고르세요.</p>
      ) : mode === "side" ? (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <ZoomPane view={view} onView={setView} label={labelA}>
            {fillImage(url(pathA), (w, h) => (sizes.current.a = [w, h]))}
          </ZoomPane>
          <ZoomPane view={view} onView={setView} label={labelB}>
            {fillImage(url(pathB), (w, h) => (sizes.current.b = [w, h]))}
          </ZoomPane>
        </div>
      ) : (
        <div>
          <div style={{ position: "relative" }}>
            <ZoomPane view={view} onView={setView} split={at}>
              {fillImage(url(pathA), (w, h) => (sizes.current.a = [w, h]))}
              {fillImage(url(pathB), (w, h) => (sizes.current.b = [w, h]))}
            </ZoomPane>
            <div style={{ position: "absolute", top: 0, bottom: 0, left: `${at}%`, width: 1, background: "rgba(255,255,255,0.9)", pointerEvents: "none" }} />
            <span style={{ ...TAG, left: 8 }}>{labelA}</span>
            <span style={{ ...TAG, right: 8 }}>{labelB}</span>
          </div>
          <input type="range" min={0} max={100} value={at} aria-label="나누는 위치" onChange={(event) => setAt(Number(event.target.value))} style={{ width: "100%", marginTop: 8 }} />
          <span className="hint">슬라이더로 A와 B가 나뉘는 곳을 옮깁니다 (가운데: 절반씩).</span>
        </div>
      )}
      <span className="hint">마우스 휠: 확대/축소 · 끌기: 이동 · 더블클릭: 맞춤. 두 그림이 함께 움직입니다.</span>
    </section>
  );
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

function VideoCompare({ props, videos }: { props: SectionProps; videos: MediaFile[] }) {
  const { project } = props;
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [mode, setMode] = useState<Mode>("side");
  const [at, setAt] = useState(50);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [view, setView] = useState<View>(FIT);
  const zoom = (factor: number) => setView((now) => (now.scale * factor <= 1 ? FIT : { scale: Math.min(32, now.scale * factor), x: now.x, y: now.y }));
  const refs = useRef<(HTMLVideoElement | null)[]>([null, null]);
  const url = (path: string) => mediaUrl(project.id, path, videos.find((file) => file.path === path)?.mtimeMs);
  const all = () => refs.current.filter((video): video is HTMLVideoElement => Boolean(video));

  // The two videos start and stop together; A leads, B is pulled to its time.
  const toggle = () => {
    if (all().every((video) => video.paused)) {
      all().forEach((video) => void video.play());
      setPlaying(true);
    } else {
      all().forEach((video) => video.pause());
      setPlaying(false);
    }
  };
  const seek = (seconds: number) => {
    all().forEach((video) => (video.currentTime = seconds));
    setTime(seconds);
  };
  useEffect(() => {
    setPlaying(false);
    setTime(0);
    setView(FIT);
  }, [a, b, mode]);

  const video = (path: string, index: number) => (
    <video
      key={`${path}-${mode}`}
      ref={(element) => {
        refs.current[index] = element;
      }}
      src={url(path)}
      muted={index === 1}
      playsInline
      preload="auto"
      style={{ display: "block", width: "100%", height: "100%", objectFit: "contain", background: "#000" }}
      onLoadedMetadata={(event) => index === 0 && setLength(event.currentTarget.duration)}
      onTimeUpdate={(event) => {
        if (index !== 0) return;
        setTime(event.currentTarget.currentTime);
        const other = refs.current[1];
        // B follows A when it drifts by more than a tenth of a second.
        if (other && Math.abs(other.currentTime - event.currentTarget.currentTime) > 0.1) other.currentTime = event.currentTarget.currentTime;
      }}
      onEnded={() => setPlaying(false)}
    />
  );
  const ready = a && b;
  return (
    <section className="gen-card">
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignItems: "start" }}>
        <div style={{ minWidth: 0 }}>
          <VideoSlot props={props} sources={videos} value={a} onChange={setA} label="A 영상 (왼쪽)" infoOnly />
        </div>
        <div style={{ minWidth: 0 }}>
          <VideoSlot props={props} sources={videos} value={b} onChange={setB} label="B 영상 (오른쪽)" infoOnly />
        </div>
      </div>
      <div className="row" style={{ gap: 16, alignItems: "center", flexWrap: "wrap" }}>
        <ModeButtons mode={mode} onChange={setMode} />
        <div className="row" style={{ gap: 6, alignItems: "center" }} role="group" aria-label="확대/축소">
          <button className="btn" type="button" onClick={() => zoom(1 / 1.5)} title="축소" aria-label="축소">
            −
          </button>
          <button className="btn" type="button" onClick={() => zoom(1.5)} title="확대" aria-label="확대">
            +
          </button>
          <button className="btn" type="button" onClick={() => setView(FIT)} title="화면에 맞춤 (더블클릭)">
            맞춤
          </button>
          <span className="muted">{Math.round(view.scale * 100)}%</span>
        </div>
      </div>
      {!ready ? (
        <p className="muted">비교할 영상 두 편을 고르세요.</p>
      ) : (
        <>
          {mode === "side" ? (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {[a, b].map((path, index) => (
                <ZoomPane key={index} view={view} onView={setView} label={index === 0 ? "A (소리는 A만)" : "B"}>
                  {video(path, index)}
                </ZoomPane>
              ))}
            </div>
          ) : (
            <>
            <div style={{ position: "relative" }}>
              <ZoomPane view={view} onView={setView} split={at}>
                {video(a, 0)}
                {video(b, 1)}
              </ZoomPane>
              <div style={{ position: "absolute", top: 0, bottom: 0, left: `${at}%`, width: 1, background: "rgba(255,255,255,0.9)", pointerEvents: "none" }} />
            </div>
            <input type="range" min={0} max={100} value={at} aria-label="나누는 위치" onChange={(event) => setAt(Number(event.target.value))} style={{ width: "100%", marginTop: 8 }} />
            </>
          )}
          <span className="hint">마우스 휠: 확대/축소 · 끌기: 이동 · 더블클릭: 맞춤. 두 영상이 함께 움직입니다.</span>
          <div className="row" style={{ gap: 10, marginTop: 10 }}>
            <button className="btn primary" type="button" onClick={toggle} aria-label={playing ? "멈춤" : "재생"}>
              {playing ? <Pause size={15} /> : <Play size={15} />} {playing ? "멈춤" : "같이 재생"}
            </button>
            <input type="range" min={0} max={length || 1} step={0.01} value={Math.min(time, length || 1)} aria-label="재생 위치" onChange={(event) => seek(Number(event.target.value))} style={{ flex: 1 }} />
            <span className="muted" style={{ fontVariantNumeric: "tabular-nums" }}>
              {clock(time)} / {clock(length)}
            </span>
          </div>
        </>
      )}
    </section>
  );
}
