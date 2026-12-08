import { useMemo, useState, type ReactNode } from "react";
import { clipPathOf, clipStatus, defaultMode, modeOf, slotImages, withProjectMode } from "../../shared/scenes.mjs";
import { mediaUrl, posterUrl, type MediaFile } from "../api";
import { BIBLE_FILE, type Bible } from "../bible";
import { useJsonFile } from "../useFile";
import { recipeOf, SCENE_OPTS_FILE, type Recipe, type SceneOpts } from "./mediaJobs";
import { refsOfScene, sceneSeconds, type SceneInput } from "./sceneJobs";
import type { SectionProps } from "./types";

const sizeLabel = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`);
const STATE_LABEL: Record<string, string> = { none: "대기", ready: "완료", stale: "수정됨" };
const TRACKS = ["오버레이", "영상", "참조 영상", "프롬프트", "카메라", "오디오"] as const;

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

/** The editor: one block per scene on a timeline (overlay, video, reference video, prompt, camera, audio), the picked clip above it. */
export default function EditorSection(props: SectionProps) {
  const { project, detail, view, notify } = props;
  const plan = useJsonFile<{ scenes?: SceneInput[] }>(project.id, "artifacts/scene_plan.json", notify).data;
  const savedOpts = useJsonFile<SceneOpts>(project.id, SCENE_OPTS_FILE, notify).data;
  const bible = useJsonFile<Bible>(project.id, BIBLE_FILE, notify).data;
  const [picked, setPicked] = useState(0);
  const [pxPerSecond, setPxPerSecond] = useState(40);
  const [meta, setMeta] = useState<{ path: string; width: number; height: number; seconds: number } | null>(null);

  const images = detail?.media.images ?? [];
  const videos = detail?.media.videos ?? [];
  const audio = detail?.media.audio ?? [];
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

  if (!plan) return <div className="section"><p className="muted">시나리오를 불러오는 중입니다...</p></div>;
  if (scenes.length === 0) return <div className="section"><p className="muted">시나리오의 장면이 없습니다. 시나리오와 대본을 먼저 만드세요.</p></div>;

  const total = clips.reduce((sum, clip) => sum + clip.seconds, 0);
  const clip = clips[Math.min(picked, clips.length - 1)];
  const slots = slotImages(scenes, opts);
  const inputs = inputsOf(clip, slots, refsOfScene({ bible, images, opts }, clip.scene), images);
  const hasRefVideo = clips.some((item) => item.recipe?.refVideo);
  const camera = (item: Clip) => String((item.recipe as { camera?: string } | null)?.camera ?? "");
  const shown = meta && clip.file && meta.path === clip.file.path ? meta : null;
  const px = (seconds: number) => Math.max(24, seconds * pxPerSecond);

  /** One row of the timeline: a block per clip, as wide as the clip is long. */
  const row = (name: (typeof TRACKS)[number], body: (item: Clip) => ReactNode) => (
    <div className="ed-row" key={name}>
      <span className="ed-label">{name}</span>
      <div className="ed-lane" style={{ width: total * pxPerSecond }}>
        {clips.map((item) => (
          <button key={item.index} type="button" className={`ed-block ${item.state} ${item.index === clip.index ? "on" : ""}`} style={{ left: item.start * pxPerSecond, width: px(item.seconds) }} onClick={() => setPicked(item.index)}>
            {body(item)}
          </button>
        ))}
      </div>
    </div>
  );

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
            <video key={clip.file.path + clip.file.mtimeMs} src={mediaUrl(project.id, clip.file.path, clip.file.mtimeMs)} controls onLoadedMetadata={(e) => setMeta({ path: clip.file!.path, width: e.currentTarget.videoWidth, height: e.currentTarget.videoHeight, seconds: e.currentTarget.duration })} />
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
        <span className="muted">
          {clips.length}개 클립 · 계획 {total.toFixed(1)}초
        </span>
        <label>
          확대
          <input type="range" min={10} max={120} value={pxPerSecond} onChange={(e) => setPxPerSecond(Number(e.target.value))} />
        </label>
      </div>

      <div className="ed-timeline">
        {row("오버레이", () => null)}
        {row("영상", (item) => (item.file ? <img src={posterUrl(project.id, item.file.path)} alt="" loading="lazy" /> : <span>{item.scene.id}</span>))}
        {hasRefVideo && row("참조 영상", (item) => (item.recipe?.refVideo ? <img src={posterUrl(project.id, item.recipe.refVideo)} alt="" loading="lazy" /> : null))}
        {row("프롬프트", (item) => <span>{item.recipe?.prompt ?? item.scene.description ?? ""}</span>)}
        {row("카메라", (item) => <span>{camera(item)}</span>)}
        <div className="ed-row">
          <span className="ed-label">오디오</span>
          <div className="ed-lane" style={{ width: total * pxPerSecond }}>
            {audio.length === 0 ? <span className="muted ed-none">오디오 없음</span> : <span className="ed-audio">{audio.map((file) => file.path.replace(/^assets\/audio\//, "")).join(" · ")}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
