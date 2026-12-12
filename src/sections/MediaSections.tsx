import { ChevronDown, ChevronRight, ClipboardCheck, Combine, FileText, Layers, Maximize2, Play, Plus, RefreshCw, Star, Trash2 } from "lucide-react";
import { useContext, useState } from "react";
import { FoldContext } from "./fold";
import { clipPathOf, projectOpts } from "../../shared/scenes.mjs";
import { ApiError, mediaUrl, posterUrl, type MediaFile } from "../api";
import UpscaleDialog from "../components/UpscaleDialog";
import VersionDialog from "../components/VersionDialog";
import VideoPlayer from "../components/VideoPlayer";
import GenerateForm from "../components/GenerateForm";
import { peekHandoff } from "../handoff";
import JobList from "../components/JobList";
import JoinDialog from "../components/JoinDialog";
import Lightbox, { stepIn } from "../components/Lightbox";
import { useJsonFile } from "../useFile";
import { BIBLE_FILE, charactersIn, describeReference, referencesFor, type Bible } from "../bible";
import { type ClipCheck, type SceneOpts, SCENE_OPTS_FILE, AUDIO_KINDS_FILE, audioKindOf, baseName, checkClips, deleteMedia, joinMedia, setCover, type JoinOptions, makeItem, mixMedia, recipeOf, refineItem, sentOf, startItems, type MakeItem, type MakeKind, type Recipe } from "./mediaJobs";
import { sceneItems, slotImageItems } from "./sceneJobs";
import type { SectionProps } from "./types";

const sizeLabel = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`);
// File names come from scene and section ids, which can hold anything the user typed.
const safeName = (id: string) => id.replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "") || "item";
const message = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

interface Scene {
  id: string;
  description?: string;
  start_seconds?: number;
  end_seconds?: number;
}
interface Part {
  id: string;
  text?: string;
  start_seconds?: number;
  end_seconds?: number;
  speaker_directions?: string;
}

/**
 * The prompt/versions pop-up of images and videos. `open(path)` shows it for one file; render `dialog` once in the section.
 */
export function useVersionDialog(props: SectionProps, kind: "image" | "video", files: MediaFile[], onChose?: (versionId: string, path: string) => Promise<string | void>) {
  const [shown, setShown] = useState<{ path: string; tab: "prompt" | "versions" } | null>(null);
  const file = shown ? files.find((item) => item.path === shown.path) : undefined;
  const dialog =
    shown && file ? (
      <VersionDialog
        projectId={props.project.id}
        file={file}
        kind={kind}
        settings={props.view?.effective}
        running={props.jobs.current !== null}
        startTab={shown.tab}
        notify={props.notify}
        onChanged={props.onJobsChanged}
        onClose={() => setShown(null)}
        onChose={onChose}
      />
    ) : null;
  return { open: (path: string, tab: "prompt" | "versions" = "prompt") => setShown({ path, tab }), dialog };
}

/** The star of a picture or video: it becomes the picture of the project card (press again to go back to the automatic one). */
export function CoverButton({ props, file }: { props: SectionProps; file: MediaFile }) {
  const on = props.project.cover === file.path;
  return (
    <button
      className={`icon-btn ${on ? "on" : ""}`}
      type="button"
      aria-label={on ? "대표 그림 해제" : "대표 그림으로"}
      aria-pressed={on}
      title={on ? "프로젝트 카드의 대표 그림입니다 (누르면 자동으로 돌아갑니다)" : "프로젝트 카드의 대표 그림으로 정합니다"}
      onClick={() => setCover(props.project.id, on ? null : file.path).then(() => { props.onChanged(); props.notify(on ? "대표 그림을 자동으로 돌렸습니다." : "프로젝트 카드의 대표 그림으로 정했습니다."); }).catch((e) => props.notify(message(e, "대표 그림을 정하지 못했습니다.")))}
    >
      <Star size={15} fill={on ? "currentColor" : "none"} />
    </button>
  );
}

/** Re-make and delete icons for one generated file (top right of its tile or row). With `onPrompt` (images, videos) the prompt icon opens the prompt/versions pop-up instead. */
export function ItemTools({ props, file, kind, onPrompt, onEnlarge }: { props: SectionProps; file: MediaFile; kind: MakeKind | null; onPrompt?: (tab: "prompt" | "versions") => void; onEnlarge?: () => void }) {
  const { project, view, jobs, onJobsChanged, notify } = props;
  const recipe = recipeOf(file.record);
  const [mode, setMode] = useState<"edit" | "delete" | "sent" | null>(null);
  const [text, setText] = useState("");
  const [lyrics, setLyrics] = useState("");
  const running = jobs.current !== null;
  // Files made elsewhere have no recipe; images and speech can still be made again from a new description.
  const base: Recipe | null = recipe ?? (kind === "image" || kind === "voice" ? { kind, prompt: "" } : null);

  async function again() {
    if (!view || !base) return;
    const item = makeItem(view.effective, { ...base, prompt: text, lyrics: base.kind === "vocal" ? lyrics : base.lyrics }, file.path);
    if (typeof item === "string") return notify(item);
    try {
      await startItems(project.id, [item]);
      notify("다시 만들기를 시작했습니다.");
      setMode(null);
      onJobsChanged();
    } catch (e) {
      notify(message(e, "다시 만들지 못했습니다."));
    }
  }

  async function remove() {
    try {
      await deleteMedia(project.id, file.path);
      notify("지웠습니다.");
      onJobsChanged();
    } catch (e) {
      notify(message(e, "지우지 못했습니다."));
    }
  }

  return (
    <>
      {onPrompt && (file.versions ?? 0) > 1 && (
        <button className="chip-btn" type="button" style={{ position: "absolute", left: 6, bottom: 6 }} title="이전에 만든 버전과 비교하고 고르기" onClick={() => onPrompt("versions")}>
          <Layers size={13} /> {file.versions}
        </button>
      )}
      <div className="item-tools">
      {/\.(png|jpe?g|webp|gif|mp4|webm|mov)$/i.test(file.path) && <CoverButton props={props} file={file} />}
      {onPrompt && (
        <button className="icon-btn" type="button" aria-label="프롬프트" title="프롬프트 보기·고치기, 다시 만들기" onClick={() => onPrompt("prompt")}>
          <FileText size={15} />
        </button>
      )}
      {onEnlarge && (
        <button className="icon-btn" type="button" aria-label="확대" title={kind === null && !file.path.startsWith("assets/images/") ? "영상 확대 (방법을 고릅니다)" : "그림 확대 (워크플로, 모델, 배율 고르기)"} onClick={onEnlarge}>
          <Maximize2 size={15} />
        </button>
      )}
      {!onPrompt && (
      <button
        className="icon-btn"
        type="button"
        aria-label="다시 만들기"
        title={base ? (running ? "다른 작업이 끝난 뒤에 할 수 있습니다." : "다시 만들기") : "만든 방법이 기록되지 않아 다시 만들 수 없습니다."}
        disabled={!base || running}
        onClick={() => {
          setText(recipe?.prompt ?? "");
          setLyrics(recipe?.lyrics ?? "");
          setMode(mode === "edit" ? null : "edit");
        }}
      >
        <RefreshCw size={15} />
      </button>
      )}
      {!onPrompt && (
      <button className="icon-btn" type="button" aria-label="최종 프롬프트" title="모델에 실제로 보낸 프롬프트" disabled={!recipe} onClick={() => setMode(mode === "sent" ? null : "sent")}>
        <FileText size={15} />
      </button>
      )}
      <button className="icon-btn" type="button" aria-label="지우기" title="지우기" onClick={() => setMode(mode === "delete" ? null : "delete")}>
        <Trash2 size={15} />
      </button>
      </div>
      {mode === "sent" && recipe && (
        <div className="item-pop">
          {sentOf(file.record).length > 0 ? (
            sentOf(file.record).map((entry, index) => (
              <div key={index}>
                <label>{entry.node} · {entry.key}</label>
                <textarea readOnly rows={Math.min(12, Math.max(3, entry.text.split(String.fromCharCode(10)).length + 1))} value={entry.text} />
              </div>
            ))
          ) : (
            <>
              <label>기록된 프롬프트 (이 파일은 보낸 내용이 따로 기록되지 않았습니다)</label>
              <textarea readOnly rows={4} value={recipe.lyrics ? [recipe.prompt, "[가사]", recipe.lyrics].join(String.fromCharCode(10, 10)) : recipe.prompt} />
            </>
          )}
        </div>
      )}
      {mode === "delete" && (
        <div className="item-pop">
          <p>이 파일을 지울까요?</p>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" type="button" onClick={() => setMode(null)}>
              아니요
            </button>
            <button className="btn primary" type="button" onClick={() => void remove()}>
              지우기
            </button>
          </div>
        </div>
      )}
      {mode === "edit" && base && (
        <div className="item-pop">
          <label>{{ voice: "대사", image: "이미지 설명", sheet: "시트 설명", sfx: "소리 설명 (영어)", instrumental: "음악 스타일", vocal: "음악 스타일" }[base.kind as string] ?? "움직임 설명"}</label>
          <textarea rows={4} value={text} maxLength={7000} onChange={(event) => setText(event.target.value)} />
          {base.kind === "vocal" && (
            <>
              <label>가사</label>
              <textarea rows={3} value={lyrics} maxLength={4000} onChange={(event) => setLyrics(event.target.value)} />
            </>
          )}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" type="button" onClick={() => setMode(null)}>
              취소
            </button>
            <button className="btn primary" type="button" onClick={() => void again()}>
              <RefreshCw size={14} /> 다시 만들기
            </button>
          </div>
        </div>
      )}
    </>
  );
}

interface HeaderProps {
  props: SectionProps;
  title: string;
  count: number;
  creating: boolean;
  onCreating: (value: boolean) => void;
  /** Items for "빠진 ... 모두 만들기" (only what is still missing) and how that is described. */
  all: { items: MakeItem[]; note: string } | null;
  /** Items the prompt maker should rewrite first (images, clips); sections that do not need it leave this off. */
  refine?: boolean;
  /** Tells the prompt maker what a reference picture shows (R2V clips). */
  describeRef?: (path: string) => string;
  join?: { count: number; busy: boolean; label: string; name?: string; onJoin: () => void };
}

function Header({ props, title, count, creating, onCreating, all, refine, describeRef, join }: HeaderProps) {
  const { jobs, onJobsChanged, notify, project, view } = props;
  const fold = useContext(FoldContext);
  const [preparing, setPreparing] = useState<string | null>(null);
  const running = jobs.current !== null || preparing !== null;
  async function makeAll() {
    if (!all || all.items.length === 0 || !view) return;
    try {
      // The prompt maker (LLM) writes each prompt first; one that fails keeps the original description.
      const items: MakeItem[] = [];
      let failed = 0;
      for (const [index, item] of all.items.entries()) {
        setPreparing(`${index + 1}/${all.items.length}`);
        try {
          items.push(refine === false || item.final ? item : await refineItem(project.id, view.effective, item, describeRef));
        } catch {
          failed += 1;
          items.push(item);
        }
      }
      setPreparing(null);
      await startItems(project.id, items);
      notify(`${items.length}개를 차례로 만듭니다.${failed ? ` (프롬프트를 못 만든 ${failed}개는 입력한 설명 그대로 만듭니다.)` : ""}`);
      onJobsChanged();
    } catch (e) {
      notify(message(e, "작업을 시작하지 못했습니다."));
    } finally {
      setPreparing(null);
    }
  }
  return (
    <div className="section-head">
      <h2>
        {fold && (
          <button type="button" className="fold-btn" aria-expanded={!fold.folded} aria-label={fold.folded ? `${title} 펼치기` : `${title} 접기`} title={fold.folded ? "펼치기" : "접기"} onClick={fold.toggle}>
            {fold.folded ? <ChevronRight size={18} /> : <ChevronDown size={18} />}
          </button>
        )}
        {title}
        <span className="count">{count}</span>
      </h2>
      <div className="row" style={{ gap: 8 }}>
        {all && (
          <button className="btn" type="button" disabled={running || all.items.length === 0} title={all.note} onClick={() => void makeAll()}>
            <Layers size={15} /> {preparing ? `프롬프트 만드는 중 ${preparing}` : `빠진 ${title} 모두 만들기${all.items.length > 0 ? ` (${all.items.length})` : ""}`}
          </button>
        )}
        {join && (
          <button className="btn" type="button" disabled={join.busy || join.count < 1} title={join.label} onClick={join.onJoin}>
            <Combine size={15} /> {join.busy ? "합치는 중..." : `${join.name ?? "이어 붙이기"} (${join.count})`}
          </button>
        )}
        <button className="btn primary" type="button" aria-pressed={creating} onClick={() => onCreating(!creating)}>
          <Plus size={15} /> 새로 만들기
        </button>
      </div>
    </div>
  );
}

function Top({ props, kinds, outputs, creating, bible }: { props: SectionProps; kinds: Parameters<typeof GenerateForm>[0]["kinds"]; outputs: string[]; creating: boolean; bible?: Bible | null }) {
  const { project, detail, view, jobs, onJobsChanged, notify } = props;
  return (
    <>
      {creating && <GenerateForm projectId={project.id} kinds={kinds} view={view} media={{ images: detail?.media.images ?? [], audio: detail?.media.audio ?? [], videos: detail?.media.videos ?? [] }} bible={bible} running={jobs.current !== null} notify={notify} onStarted={onJobsChanged} />}
      <JobList projectId={project.id} jobs={jobs.history} outputs={outputs} pending={jobs.pending} paused={jobs.paused} onChanged={onJobsChanged} />
    </>
  );
}

/** Checkboxes for what goes into a join; everything is in unless it is switched off. */
function useSelection(paths: string[]) {
  const [off, setOff] = useState<string[]>([]);
  const picked = paths.filter((path) => !off.includes(path));
  const toggle = (path: string) => setOff((list) => (list.includes(path) ? list.filter((item) => item !== path) : [...list, path]));
  return { picked, isOn: (path: string) => !off.includes(path), toggle };
}

/** The project's images: every file of assets/images, plus making new ones (all scenes at once, or one by one). */
export function ImagesSection(props: SectionProps) {
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const plan = useJsonFile<{ scenes?: Scene[] }>(props.project.id, "artifacts/scene_plan.json", props.notify);
  const savedOpts = useJsonFile<SceneOpts>(props.project.id, SCENE_OPTS_FILE, props.notify).data;
  const bible = useJsonFile<Bible>(props.project.id, BIBLE_FILE, props.notify).data;
  const images = props.detail?.media.images ?? [];
  const settings = props.view?.effective;
  const sceneOpts = projectOpts(savedOpts, settings?.defaults) as SceneOpts;
  const versionDialog = useVersionDialog(props, "image", images);

  // The first and last picture of every clip (named clip number-1 and -2, see shared/scenes.mjs); a connected one is shared by two clips.
  const scenes = plan.data?.scenes ?? [];
  const items = settings ? slotImageItems({ settings, scenes, opts: sceneOpts, bible, images, videos: props.detail?.media.videos ?? [] }) : [];

  return (
    <div className="section">
      <Header props={props} title="이미지" count={images.length} creating={creating} onCreating={setCreating} all={{ items, note: "시나리오의 장면마다 필요한 시작·끝 이미지(클립번호-1, 클립번호-2) 중 아직 없는 것을 장면 글로 차례로 만듭니다. 이어지는 장면은 한 이미지를 같이 씁니다." }} />
      <Top props={props} kinds={["image"]} outputs={["assets/images/"]} creating={creating} />
      {images.length === 0 ? (
        <p className="muted">아직 이미지가 없습니다. 시나리오가 있으면 "빠진 이미지 모두 만들기"로 장면마다 만들 수 있어요.</p>
      ) : (
        <div className="thumbs big">
          {images.map((file) => (
            <div key={file.path} className="media-item">
              {/* A picture with several versions opens them side by side; otherwise it is shown large. */}
              <button type="button" title={file.path} onClick={() => ((file.versions ?? 0) > 1 ? versionDialog.open(file.path, "versions") : setOpen(file.path))}>
                <img src={mediaUrl(props.project.id, file.path, file.mtimeMs)} alt={file.path} loading="lazy" />
                <span>{file.path.replace("assets/images/", "")}</span>
              </button>
              <ItemTools props={props} file={file} kind="image" onPrompt={(tab) => versionDialog.open(file.path, tab)} />
            </div>
          ))}
        </div>
      )}
      {open && <Lightbox src={mediaUrl(props.project.id, open, images.find((file) => file.path === open)?.mtimeMs)} alt={open} onClose={() => setOpen(null)} onStep={stepIn(images.map((file) => file.path), open, setOpen)} />}
      {versionDialog.dialog}
    </div>
  );
}

/** The project's audio: one file per script section (dialogue by TTS; effects, music and vocals by SongYUE2), mixed on the script's timeline. */
export function AudioSection(props: SectionProps) {
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  // While someone speaks, the music gets quieter (side-chain compression).
  const [duck, setDuck] = useState(true);
  const script = useJsonFile<{ sections?: Part[] }>(props.project.id, "artifacts/script.json", props.notify);
  const kinds = useJsonFile<Record<string, string>>(props.project.id, AUDIO_KINDS_FILE, props.notify);
  const audio = props.detail?.media.audio ?? [];
  const settings = props.view?.effective;
  const parts = audio.filter((file) => file.path.startsWith("assets/audio/") && file.path !== "assets/audio/narration.wav");
  const selection = useSelection(parts.map((file) => file.path));
  const sections = script.data?.sections ?? [];
  const fileOf = (part: Part) => `assets/audio/${safeName(part.id)}.wav`;

  // What each missing section needs: dialogue is read, the rest is made by SongYUE2.
  const items = settings ? sections.flatMap((part) => {
    const text = part.text?.trim();
    if (!text || audio.some((file) => file.path === fileOf(part))) return [];
    const kind = audioKindOf(kinds.data, part.id);
    const seconds = (part.end_seconds ?? 0) - (part.start_seconds ?? 0);
    const recipe: Recipe =
      kind === "dialogue" ? { kind: "voice", prompt: text, source: part.id }
      : kind === "sfx" ? { kind: "sfx", prompt: text, duration: seconds > 0 ? Math.round(seconds * 2) / 2 : 5, source: part.id }
      : kind === "instrumental" ? { kind: "instrumental", prompt: text, source: part.id }
      : { kind: "vocal", prompt: part.speaker_directions?.trim() || "pop vocal song", lyrics: text, source: part.id };
    const item = makeItem(settings, recipe, fileOf(part));
    return typeof item === "string" ? [] : [item];
  }) : [];

  async function join() {
    setJoining(true);
    try {
      const startOf = (path: string) => sections.find((part) => fileOf(part) === path)?.start_seconds ?? 0;
      const roleOf = (path: string): "dialogue" | "sfx" | "music" => {
        const section = sections.find((part) => fileOf(part) === path);
        if (!section) return path.startsWith("assets/music/") ? "music" : "dialogue";
        const kind = audioKindOf(kinds.data, section.id);
        return kind === "sfx" ? "sfx" : kind === "dialogue" ? "dialogue" : "music";
      };
      await mixMedia(props.project.id, selection.picked.map((path) => ({ path, start: startOf(path), role: roleOf(path) })), duck);
      props.notify("대본 시간에 맞춰 오디오를 합쳤습니다. (narration.wav)");
      props.onJobsChanged();
    } catch (e) {
      props.notify(message(e, "합치지 못했습니다."));
    } finally {
      setJoining(false);
    }
  }

  return (
    <div className="section">
      <Header
        props={props}
        title="오디오"
        count={audio.length}
        creating={creating}
        onCreating={setCreating}
        all={{ items, note: "대본의 구간 중 아직 소리가 없는 구간을 종류에 맞게 차례로 모두 만듭니다. 대화는 TTS, 효과음·연주곡·보컬은 SongYUE2가 만들어요." }}
        join={{ count: selection.picked.length, busy: joining, label: "체크한 소리를 대본의 시작 시간에 맞춰 겹쳐서 narration.wav를 만듭니다.", name: "시간에 맞춰 합치기", onJoin: () => void join() }}
      />
      <div className="opts">
        <label>
          <input type="checkbox" checked={duck} onChange={(event) => setDuck(event.target.checked)} /> 대사가 나올 때 음악 소리를 줄여서 합치기
        </label>
      </div>
      <Top props={props} kinds={["voice", "sfx", "instrumental", "vocal"]} outputs={["assets/audio/", "assets/music/"]} creating={creating} />
      {audio.length === 0 ? (
        <p className="muted">아직 오디오가 없습니다. 대본에서 구간마다 소리 종류를 고른 뒤 "빠진 오디오 모두 만들기"를 눌러 보세요.</p>
      ) : (
        <div className="audio-list">
          {audio.map((file) => {
            const joinable = parts.includes(file);
            const section = sections.find((part) => fileOf(part) === file.path);
            return (
              <div key={file.path} className="audio-row media-item">
                {joinable && <input type="checkbox" aria-label="합칠 파일" checked={selection.isOn(file.path)} onChange={() => selection.toggle(file.path)} />}
                <span className="audio-name" title={file.path}>
                  {file.path.replace(/^assets\//, "")} <span className="muted">· {sizeLabel(file.size)}{section && ` · ${section.start_seconds ?? 0}초부터`}</span>
                </span>
                <audio controls preload="metadata" src={mediaUrl(props.project.id, file.path, file.mtimeMs)} />
                <ItemTools props={props} file={file} kind={file.path.startsWith("assets/audio/") ? "voice" : null} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** The project's videos: clips made from consecutive image pairs, joined into the finished video. */
export function VideosSection(props: SectionProps) {
  const [creating, setCreating] = useState(() => peekHandoff("video") !== null);
  const [joining, setJoining] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const [enlarging, setEnlarging] = useState<MediaFile | null>(null);
  const [checking, setChecking] = useState(false);
  const plan = useJsonFile<{ scenes?: Scene[] }>(props.project.id, "artifacts/scene_plan.json", props.notify);
  const [qa, setQa] = useState<ClipCheck[]>([]);
  const bibleFile = useJsonFile<Bible>(props.project.id, BIBLE_FILE, props.notify);
  const bible = bibleFile.data;
  const savedOpts = useJsonFile<SceneOpts>(props.project.id, SCENE_OPTS_FILE, props.notify).data;
  const videos = props.detail?.media.videos ?? [];
  const images = props.detail?.media.images ?? [];
  const settings = props.view?.effective;
  const sceneOpts = projectOpts(savedOpts, settings?.defaults) as SceneOpts;
  // Clips in scene order (the join and the cards follow it); clips that belong to no scene come after, in name order.
  const scenes = plan.data?.scenes ?? [];
  const sceneOrder = new Map(scenes.map((scene, index) => [clipPathOf(scene.id), index]));
  // Imported reference videos (source-*.mp4) are inputs, not clips of the film: they are never joined.
  const clips = videos.filter((file) => file.path.startsWith("assets/video/") && !file.path.includes("/source-")).sort((a, b) => (sceneOrder.get(a.path) ?? Infinity) - (sceneOrder.get(b.path) ?? Infinity) || 0);
  // The imported reference videos are listed too (below the clips; they have no join check box).
  const inputs = videos.filter((file) => file.path.startsWith("assets/video/") && file.path.includes("/source-"));
  const versionDialog = useVersionDialog(props, "video", clips);
  const selection = useSelection(clips.map((file) => file.path));
  const describeRef = (path: string) => describeReference(bible, path, images);

  // With a scenario: one clip per scene (sceneJobs.ts). Without one: the pictures go two by two (below).
  const sceneImages = scenes.length
    ? scenes.flatMap((scene) => {
        const image = images.find((item) => item.path === `assets/images/${safeName(scene.id)}.png`);
        return image ? [{ image, scene }] : [];
      })
    : images.filter((item) => !/\/(sheet|photo)-/.test(item.path)).map((image) => ({ image, scene: undefined as Scene | undefined }));
  // A scene with people uses their character sheets as references (R2V, one sheet per person, 8 at most) together with its
  // own picture; the clip is its own. Other scenes go from picture to picture (FL2V: 1-2, 2-3, ...); the last one is I2V.
  const items: MakeItem[] = [];
  if (settings && scenes.length > 0) items.push(...sceneItems({ settings, scenes, opts: sceneOpts, bible, images, videos, audio: props.detail?.media.audio }));
  else if (settings) {
    sceneImages.forEach(({ image: a, scene }, i) => {
      const next = sceneImages[i + 1]?.image;
      const seconds = scene?.start_seconds != null && scene.end_seconds != null ? scene.end_seconds - scene.start_seconds : 5;
      const prompt = scene?.description?.trim() || "부드러운 카메라 이동으로 다음 장면으로 이어진다.";
      const duration = Math.min(15, Math.max(2, Math.round(seconds * 2) / 2));
      const sheets = referencesFor(charactersIn(bible, prompt), images, 8);
      const loras = scene ? sceneOpts?.[scene.id]?.loras?.filter((lora) => lora.name) : undefined;
      const name = safeName(baseName(a.path));
      const [recipe, output]: [Recipe, string] =
        sheets.length > 0
          ? [{ kind: "r2v", prompt, refs: [...sheets, a.path], duration, source: scene?.id, loras }, `assets/video/clip-${name}.mp4`]
          : next
            ? [{ kind: "fl2v", prompt, first: a.path, last: next.path, duration, source: scene?.id, loras }, `assets/video/clip-${name}-${safeName(baseName(next.path))}.mp4`]
            : [{ kind: "i2v", prompt, first: a.path, duration, source: scene?.id, loras }, `assets/video/clip-${name}.mp4`];
      if (videos.some((file) => file.path === output)) return;
      const item = makeItem(settings, recipe, output);
      if (typeof item !== "string") items.push(item);
    });
  }

  /** Looks for black and frozen stretches in the project's videos and marks them on the cards. */
  async function check() {
    setChecking(true);
    try {
      const results = await checkClips(props.project.id);
      setQa(results);
      const bad = results.filter((item) => item.issues.length > 0).length;
      props.notify(bad ? `문제가 있는 영상이 ${bad}개 있습니다. 영상 목록의 표시를 확인하세요.` : "검은 화면이나 멈춘 화면이 없습니다.");
    } catch (e) {
      props.notify(message(e, "점검하지 못했습니다."));
    } finally {
      setChecking(false);
    }
  }

  /** Joins the clips in the order of the pop-up (`order` holds their paths) with the options chosen there. */
  async function join(order: string[], options: JoinOptions) {
    setJoining(true);
    try {
      const { resized } = await joinMedia(props.project.id, "video", order, options);
      props.notify(resized > 0 ? `영상을 이어 붙였습니다. 크기가 다른 영상 ${resized}개를 첫 영상 크기에 맞췄습니다. (renders/final.mp4)` : "영상을 이어 붙였습니다. (renders/final.mp4)");
      props.onJobsChanged();
      setJoinOpen(false);
    } catch (e) {
      props.notify(message(e, "이어 붙이지 못했습니다."));
    } finally {
      setJoining(false);
    }
  }

  /** One thumbnail card: a click opens the pop-up player; the check box (clips only) says whether the clip is joined. */
  const videoCard = (file: MediaFile) => (
    <div key={file.path} className="vcard media-item">
      <button className="video-card" type="button" title={file.path} onClick={() => setPlaying(file.path)}>
        <span className="vthumb">
          <img src={posterUrl(props.project.id, file.path)} alt="" loading="lazy" />
          <span className="play">
            <Play size={30} fill="currentColor" />
          </span>
        </span>
        <span className="vname">
          {file.path.replace(/^assets\/video\//, "")} · {sizeLabel(file.size)}
        </span>
      </button>
      {clips.includes(file) && (
        <label className="vcheck" title="이어 붙일 영상에 넣기">
          <input type="checkbox" aria-label="이어 붙일 파일" checked={selection.isOn(file.path)} onChange={() => selection.toggle(file.path)} />
        </label>
      )}
      {qa.find((item) => item.path === file.path)?.issues.map((issue, index) => (
        <span key={index} className="chip warn" title={`${issue.start.toFixed(1)}초부터`}>
          {issue.type === "black" ? "검은 화면" : "멈춘 화면"} {issue.seconds.toFixed(1)}초
        </span>
      ))}
      <ItemTools props={props} file={file} kind={null} onPrompt={clips.includes(file) ? (tab) => versionDialog.open(file.path, tab) : undefined} onEnlarge={() => setEnlarging(file)} />
    </div>
  );

  return (
    <div className="section">
      <Header
        props={props}
        title="동영상"
        count={videos.length}
        creating={creating}
        onCreating={setCreating}
        describeRef={describeRef}
        all={{ items, note: "시나리오의 장면마다 아직 없는 영상을 장면 순서대로 만듭니다. 장면 글에 등장인물 이름이 있고 시트가 있으면 시트를 참조해(R2V) 만들고, 앞 장면 이어받기와 노래 사용이 켜져 있으면 그대로 적용합니다. 시나리오가 없으면 이미지를 1-2, 2-3 ... 두 장씩 짝지어 만듭니다. 한 장면에 약 1분 걸립니다." }}
        join={{ count: selection.picked.length, busy: joining, label: "체크한 구간 영상의 순서를 정하고 이어 붙여 renders/final.mp4를 만듭니다.", onJoin: () => setJoinOpen(true) }}
      />
      <Top props={props} kinds={["auto", "i2v", "fl2v", "s2v", "r2v"]} outputs={["assets/video/"]} creating={creating} bible={bible} />
      <div className="btn-row">
        <button className="btn" type="button" disabled={checking} onClick={() => void check()}>
          <ClipboardCheck size={15} /> {checking ? "점검 중..." : "영상 점검 (검은 화면·멈춤)"}
        </button>
      </div>
      {clips.length === 0 ? (
        <p className="muted">아직 만든 구간 영상이 없습니다. 이미지가 2장 이상이면 "빠진 동영상 모두 만들기"로 구간 영상을 만들 수 있어요.</p>
      ) : (
        <div className="video-cards">{clips.map(videoCard)}</div>
      )}
      {inputs.length > 0 && (
        <>
          <h3 className="sub-head">입력·참조 영상 ({inputs.length})</h3>
          <div className="video-cards">{inputs.map(videoCard)}</div>
        </>
      )}
      {enlarging && <UpscaleDialog projectId={props.project.id} file={enlarging} kind="video" jobs={props.jobs} notify={props.notify} onJobsChanged={props.onJobsChanged} onClose={() => setEnlarging(null)} />}
      {playing && <VideoPlayer src={mediaUrl(props.project.id, playing, videos.find((file) => file.path === playing)?.mtimeMs)} title={playing} onClose={() => setPlaying(null)} />}
      {joinOpen && <JoinDialog projectId={props.project.id} files={clips.filter((file) => selection.isOn(file.path))} busy={joining} onStart={(order, options) => void join(order, options)} onRemove={(path) => selection.isOn(path) && selection.toggle(path)} onClose={() => setJoinOpen(false)} />}
      {versionDialog.dialog}
    </div>
  );
}
