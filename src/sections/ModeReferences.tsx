import { Film, FolderOpen, ImagePlus, Mic, Music, X } from "lucide-react";
import { useState } from "react";
import { alignScenesToCuts, firstImagePath, lastImagePath, projectOpts } from "../../shared/scenes.mjs";
import { resolveSize } from "../../shared/settings.mjs";
import { api, ApiError, mediaUrl, type MediaFile } from "../api";
import { sheetPath, type Bible, type ProjectRefs } from "../bible";
import AudioPlayer from "../components/AudioPlayer";
import FileNavigator from "../components/FileNavigator";
import ImageChooser from "../components/ImageChooser";
import { useJsonFile } from "../useFile";
import { arrangePictures, importAudio, importImage, importPicture, importVideo, SCENE_OPTS_FILE, type SceneOpts } from "./mediaJobs";
import type { SectionProps } from "./types";
import { projectModeOf, MODE_NAMES } from "./videoWay";

const PICTURE_TYPES = [".png", ".jpg", ".jpeg", ".webp"];
const AUDIO_TYPES = [".wav", ".mp3", ".flac", ".ogg", ".m4a"];
const VIDEO_TYPES = [".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v"];
/** Where the first and the last picture of the whole video are kept (FL2V). */
export const FIRST_FILE = "assets/images/ref-first.png";
export const LAST_FILE = "assets/images/ref-last.png";

interface PickerProps {
  projectId: string;
  images: MediaFile[];
  /** The pictures now chosen (project paths). */
  value: string[];
  max: number;
  onChange: (paths: string[]) => void;
  notify: (text: string) => void;
  onImported?: () => void;
  /** The chosen pictures are shown elsewhere (large, beside the buttons): leave the small chips out. */
  hideChips?: boolean;
}

/** Pictures of a reference: the chosen ones as chips, a button to bring one from this PC, and a list of the project's pictures. */
export function PicturePicker({ projectId, images, value, max, onChange, notify, onImported, hideChips }: PickerProps) {
  const [browsing, setBrowsing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  return (
    <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      {!hideChips && value.map((path) => (
        <span key={path} className="photo-chip">
          <img src={mediaUrl(projectId, path, images.find((image) => image.path === path)?.mtimeMs)} alt="" />
          <button type="button" aria-label="빼기" title="빼기 (파일은 그대로)" onClick={() => onChange(value.filter((item) => item !== path))}>
            <X size={12} />
          </button>
        </span>
      ))}
      <button className="btn" type="button" disabled={value.length >= max} onClick={() => setBrowsing(true)}>
        <ImagePlus size={15} /> 내 사진 가져오기
      </button>
      <button className="btn" type="button" disabled={value.length >= max} onClick={() => setChoosing(true)}>
        <FolderOpen size={15} /> 작업 파일에서 고르기
      </button>
      {choosing && (
        <ImageChooser
          projectId={projectId}
          title="작업 파일에서 이미지 고르기"
          images={images}
          hide={[...value, ...images.filter((image) => image.path.includes("/sheet-")).map((image) => image.path)]}
          onClose={() => setChoosing(false)}
          onPick={(path) => {
            setChoosing(false);
            onChange([...value, path].slice(0, max));
          }}
        />
      )}
      {browsing && (
        <FileNavigator
          title="사진 가져오기"
          projectId={projectId}
          accept={PICTURE_TYPES}
          onClose={() => setBrowsing(false)}
          onPick={(from) => {
            setBrowsing(false);
            importImage(projectId, from)
              .then((path) => {
                onChange([...value, path].slice(0, max));
                onImported?.();
              })
              .catch((e) => notify(e instanceof ApiError ? e.message : "사진을 가져오지 못했습니다."));
          }}
        />
      )}
    </div>
  );
}

/** One picture shown large (a 3:4 black box, the picture whole inside); a click on it (`onOpen`) enlarges it, `onRemove` takes it out of the list. */
export function BigPicture({ projectId, images, path, label, empty = "없음", onOpen, onRemove }: { projectId: string; images: MediaFile[]; path?: string; label: string; empty?: string; onOpen?: () => void; onRemove?: () => void }) {
  const picture = path ? <img src={mediaUrl(projectId, path, images.find((image) => image.path === path)?.mtimeMs)} alt={label} /> : <span className="muted">{empty}</span>;
  return (
    <figure className="ref-big">
      <div className="ref-big-box">
        {onOpen && path ? (
          <button type="button" className="ref-big-open" title="크게 보기" onClick={onOpen}>
            {picture}
          </button>
        ) : (
          picture
        )}
        {onRemove && (
          <button type="button" className="ref-big-remove" aria-label="빼기" title="빼기 (파일은 그대로)" onClick={onRemove}>
            <X size={14} />
          </button>
        )}
      </div>
      <figcaption>{label}</figcaption>
    </figure>
  );
}

/**
 * The references the project's video way needs, on top of the reference tab: FL2V the first and the last picture of the whole video,
 * I2V common reference pictures, S2V (and the rest) what sound it takes, R2V the pictures of people, places, props and poses (below),
 * lip sync the music, every other way a background sound.
 */
export default function ModeReferences({ props, bible, set }: { props: SectionProps; bible: Bible; set: (patch: Partial<Bible>) => void }) {
  const { project, detail, view, notify, onJobsChanged, onUpdateSettings } = props;
  const planFile = useJsonFile<{ scenes?: { id: string; start_seconds: number; end_seconds: number }[] }>(project.id, "artifacts/scene_plan.json", notify);
  const plan = planFile.data;
  const optsFile = useJsonFile<SceneOpts>(project.id, SCENE_OPTS_FILE, notify).data;
  const [choosingSong, setChoosingSong] = useState(false);
  const [choosingDialogue, setChoosingDialogue] = useState(false);
  const [choosingVideo, setChoosingVideo] = useState(false);
  const [placing, setPlacing] = useState<"first" | "last" | null>(null);
  // The file browsers of the first and last picture (a hook must come before the early return below).
  const [endFrom, setEndFrom] = useState<"first" | "last" | null>(null);
  const [endFromProject, setEndFromProject] = useState<"first" | "last" | null>(null);
  if (!view) return null;
  const images = detail?.media.images ?? [];
  const audio = detail?.media.audio ?? [];
  const mode = projectModeOf(view.effective.defaults);
  const refs: ProjectRefs = bible.refs ?? {};
  const setRefs = (patch: Partial<ProjectRefs>) => set({ refs: { ...refs, ...patch } });
  const imageSize = resolveSize(view.effective).image as [number, number];
  const songFile = view.effective.defaults.songFile as string;

  /** The first or last picture of the video: cut to the picture size, kept as a file of its own, and put where the first/last scene takes it when the scenario exists. */
  async function placeEnd(which: "first" | "last", from: string, inProject = false) {
    setPlacing(which);
    try {
      const own = which === "first" ? FIRST_FILE : LAST_FILE;
      // A picture of the project is copied as it is; one from this PC is cut to the picture size.
      if (inProject) await arrangePictures(project.id, { moves: [{ from, to: own, copy: true }], clips: [] });
      else await importPicture(project.id, from, own, imageSize);
      setRefs({ [which]: own });
      const scenes = (plan?.scenes ?? []) as Parameters<typeof lastImagePath>[0];
      if (scenes.length > 0) {
        const opts = projectOpts(optsFile, view?.effective.defaults);
        const to = which === "first" ? firstImagePath(0) : lastImagePath(scenes, opts, scenes.length - 1);
        await arrangePictures(project.id, { moves: [{ from: own, to, copy: true }], clips: [] });
      }
      notify(`${which === "first" ? "첫" : "끝"} 이미지를 넣었습니다.`);
      onJobsChanged();
    } catch (e) {
      notify(e instanceof ApiError ? e.message : "이미지를 넣지 못했습니다.");
    } finally {
      setPlacing(null);
    }
  }

  /** The server reads how long the song is quiet at its start; the video then begins where the sound begins. */
  async function findSongStart() {
    try {
      const { seconds } = await api<{ seconds: number }>("POST", "/api/song-start", { project: project.id, audio: songFile });
      const error = await onUpdateSettings?.({ set: { defaults: { songStart: seconds } } });
      notify(error ?? (seconds > 0 ? `노래는 ${seconds}초부터 나옵니다. 영상이 그곳부터 시작합니다.` : "노래가 처음부터 나옵니다."));
    } catch (e) {
      notify(e instanceof ApiError ? e.message : "노래 시작 위치를 찾지 못했습니다.");
    }
  }

  const soundLabel = mode === "lipsync" ? "음악 (입 모양을 맞출 노래)" : "배경 오디오 (완성본에 깔리는 음악이나 소리)";
  const dialogues = audio.filter((file) => file.path.startsWith("assets/audio/") && file.path !== "assets/audio/narration.wav" && file.path !== songFile);
  /** The pictures of this video way shown large beside the buttons. */
  const has = (path: string | undefined): path is string => path !== undefined && images.some((image) => image.path === path);
  const pictures: { key: string; path?: string; label: string; remove?: () => void }[] =
    mode === "fl2v"
      ? [
          { key: "first", path: refs.first, label: "F 첫 이미지" },
          { key: "last", path: refs.last, label: "L 끝 이미지" },
        ]
      : mode === "i2v"
        ? (refs.common ?? []).map((path) => ({ key: path, path, label: "공통 참고", remove: () => setRefs({ common: (refs.common ?? []).filter((item) => item !== path) }) }))
        : mode === "r2v"
          ? [
              ...bible.characters.flatMap((character) => [sheetPath(character), ...(character.photos ?? [])].filter(has).map((path) => ({ key: path, path, label: character.name || "인물" }))),
              ...[...bible.places, ...(bible.props ?? []), ...(bible.poses ?? [])].filter((item) => has(item.image)).map((item) => ({ key: item.image as string, path: item.image, label: item.name || "이미지" })),
            ]
          : [];
  const songs = audio.filter((file) => file.path.startsWith("assets/music/") || file.path.startsWith("assets/audio/"));

  return (
    <div className="gen-card">
      <h3 className="sub-head" style={{ marginTop: 0 }}>
        영상 방식별 레퍼런스 · {MODE_NAMES[mode]}
      </h3>
      <p className="hint">영상 방식은 제목 탭에서 정했고 바꿀 수 없습니다. 이 방식이 쓰는 레퍼런스만 아래에 나옵니다.</p>

      <div className={`mode-ref ${pictures.length === 0 ? "single" : ""}`}>
        <div className="mode-ref-main">
      {mode === "fl2v" && (
        <div className="field wide">
          <span className="hint">전체 영상의 첫 이미지(F)와 끝 이미지(L). 첫 이미지는 첫 장면의 시작, 끝 이미지는 마지막 장면의 끝이 됩니다. 가운데 장면의 그림은 시나리오 뒤에 장면별로 만들거나 넣습니다.</span>
          {(["first", "last"] as const).map((which) => (
            <div key={which} className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <b style={{ minWidth: 96 }}>{which === "first" ? "F 첫 이미지" : "L 끝 이미지"}</b>
              <button className="btn" type="button" disabled={placing !== null} onClick={() => setEndFrom(which)}>
                <ImagePlus size={15} /> {refs[which] ? "다른 이미지로 (내 PC)" : "이미지 넣기 (내 PC)"}
              </button>
              <button className="btn" type="button" disabled={placing !== null} onClick={() => setEndFromProject(which)}>
                <FolderOpen size={15} /> 작업 파일에서 고르기
              </button>
            </div>
          ))}
        </div>
      )}

      {mode === "i2v" && (
        <div className="field wide">
          <span className="hint">모든 장면의 첫 이미지를 만들 때 공통으로 참고하는 이미지 (인물이나 분위기, 최대 3장)</span>
          <PicturePicker projectId={project.id} images={images} value={refs.common ?? []} max={3} hideChips onChange={(paths) => setRefs({ common: paths })} notify={notify} onImported={onJobsChanged} />
        </div>
      )}

      {mode === "s2v" && (
        <div className="field wide">
          <span className="hint">대사 오디오: 영상은 이 소리에 맞춰 입을 움직입니다. 대본 구간마다 만든 음성이 그 장면의 소리가 되고, 가져온 오디오는 편집 탭에서 장면마다 고릅니다.</span>
          {dialogues.map((file) => (
            <div className="row" key={file.path} style={{ gap: 8, alignItems: "center" }}>
              <span style={{ minWidth: 120 }}>{file.path.replace("assets/audio/", "")}</span>
              <div style={{ flex: 1 }}>
                <AudioPlayer src={mediaUrl(project.id, file.path, file.mtimeMs)} />
              </div>
            </div>
          ))}
          {dialogues.length === 0 && <span className="muted">아직 대사 오디오가 없습니다. 대본에서 만들거나 아래에서 가져오세요.</span>}
          <div>
            <button className="btn" type="button" onClick={() => setChoosingDialogue(true)}>
              <Mic size={15} /> 대사 오디오 가져오기
            </button>
          </div>
        </div>
      )}

      {mode === "r2v" && (
        <div className="field wide">
          <span className="hint">인물 시트와 참고 사진, 아래 장소·소품·포즈의 이미지가 참조 이미지로 쓰입니다. 장면 설명에 이름이 나오는 것만 그 장면의 영상에 들어갑니다.</span>
          <span className="hint">참조 영상(선택): 모든 장면이 이 영상의 움직임과 카메라를 따라 만들어집니다. 장면마다 다른 영상은 편집 탭에서 고릅니다.</span>
          <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button className="btn" type="button" onClick={() => setChoosingVideo(true)}>
              <Film size={15} /> {refs.video ? "다른 영상으로 (내 PC)" : "참조 영상 가져오기"}
            </button>
            {refs.video && (
              <>
                <span>{refs.video.replace("assets/video/", "")}</span>
                <button className="btn" type="button" aria-label="참조 영상 빼기" title="참조 영상 빼기" onClick={() => setRefs({ video: undefined })}>
                  <X size={14} />
                </button>
              </>
            )}
          </div>
          {refs.video && <video controls preload="metadata" src={mediaUrl(project.id, refs.video)} style={{ maxWidth: 260, maxHeight: 200, background: "#000" }} />}
        </div>
      )}

      {mode === "lipsync" && (
        <div className="field wide">
          <span className="hint">노래 시작 위치: 영상은 노래가 나오는 곳부터 시작하고, 그 앞의 소리 없는 부분은 쓰지 않습니다.</span>
          <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <input
              type="number"
              aria-label="노래 시작(초)"
              min={0}
              step={0.1}
              value={Number(view.effective.defaults.songStart) || 0}
              style={{ width: 110 }}
              onChange={async (event) => {
                const error = await onUpdateSettings?.({ set: { defaults: { songStart: Math.max(0, Number(event.target.value) || 0) } } });
                if (error) notify(error);
              }}
            />
            <span className="hint">초</span>
            <button className="btn" type="button" disabled={!songFile || !onUpdateSettings} onClick={() => void findSongStart()}>
              노래가 나오는 곳 찾기
            </button>
          </div>
        </div>
      )}
      <div className="field wide">
        <span className="hint">{soundLabel}</span>
        <div className="row song-row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <Music size={16} />
          <select
            aria-label={mode === "lipsync" ? "음악" : "배경 오디오"}
            value={songFile}
            disabled={!onUpdateSettings}
            onChange={async (event) => {
              const error = await onUpdateSettings?.({ set: { defaults: { songFile: event.target.value } } });
              if (error) notify(error);
            }}
          >
            <option value="">(없음)</option>
            {songFile && !songs.some((file) => file.path === songFile) && <option value={songFile}>{songFile}</option>}
            {songs.map((file) => (
              <option key={file.path} value={file.path}>
                {file.path.replace("assets/", "")}
              </option>
            ))}
          </select>
          <button className="btn" type="button" onClick={() => setChoosingSong(true)}>
            오디오 가져오기
          </button>
        </div>
        {songFile && (
          <AudioPlayer
            src={mediaUrl(project.id, songFile, audio.find((file) => file.path === songFile)?.mtimeMs)}
            mark={mode === "lipsync" ? Number(view.effective.defaults.songStart) || 0 : undefined}
            onMarkHere={
              mode === "lipsync" && onUpdateSettings
                ? async (seconds) => {
                    const error = await onUpdateSettings({ set: { defaults: { songStart: seconds } } });
                    notify(error ?? `영상이 노래의 ${seconds}초부터 시작합니다.`);
                  }
                : undefined
            }
          />
        )}
      </div>
        </div>
        {pictures.length > 0 && (
          <div className="mode-ref-pics" aria-label="등록한 이미지">
            {pictures.map((picture) => (
              <BigPicture key={picture.key} projectId={project.id} images={images} path={picture.path} label={picture.label} onRemove={picture.remove} />
            ))}
          </div>
        )}
      </div>

      {endFrom && (
        <FileNavigator
          title={endFrom === "first" ? "첫 이미지 고르기" : "끝 이미지 고르기"}
          projectId={project.id}
          accept={PICTURE_TYPES}
          onClose={() => setEndFrom(null)}
          onPick={(from) => {
            const which = endFrom;
            setEndFrom(null);
            void placeEnd(which, from);
          }}
        />
      )}
      {endFromProject && (
        <ImageChooser
          projectId={project.id}
          title={endFromProject === "first" ? "첫 이미지 고르기 (작업 파일)" : "끝 이미지 고르기 (작업 파일)"}
          images={images}
          hide={[FIRST_FILE, LAST_FILE]}
          onClose={() => setEndFromProject(null)}
          onPick={(path) => {
            const which = endFromProject;
            setEndFromProject(null);
            void placeEnd(which, path, true);
          }}
        />
      )}
      {choosingVideo && (
        <FileNavigator
          title="참조 영상 가져오기"
          projectId={project.id}
          accept={VIDEO_TYPES}
          onClose={() => setChoosingVideo(false)}
          onPick={(from) => {
            setChoosingVideo(false);
            importVideo(project.id, from)
              .then((path) => {
                setRefs({ video: path, videoCuts: undefined });
                notify("참조 영상을 넣었습니다. R2V 영상이 이 영상의 움직임을 따라 만들어집니다.");
                onJobsChanged();
                // A clip follows one shot only (it is cut at the first cut), so the scene boundaries are put on the cuts of the video.
                api<{ cuts?: number[] }>("GET", `/api/projects/${encodeURIComponent(project.id)}/info?path=${encodeURIComponent(path)}&cuts=1`)
                  .then(async (data) => {
                    const cuts = data.cuts ?? [];
                    if (cuts.length === 0) return;
                    setRefs({ video: path, videoCuts: cuts });
                    if (!plan?.scenes?.length) return notify(`참조 영상에서 장면이 바뀌는 곳: ${cuts.map((time) => `${time}초`).join(", ")}. 시나리오를 만들면 장면 경계를 이 시간에 자동으로 맞춥니다.`);
                    const done = alignScenesToCuts(plan.scenes, cuts);
                    if (done.moved.length > 0) await planFile.save({ ...plan, scenes: done.scenes });
                    notify(`참조 영상의 컷(${cuts.map((time) => `${time}초`).join(", ")})에 맞춰 장면 경계를 옮겼습니다${done.moved.length > 0 ? `: ${done.moved.map((item) => `${item.from}초 → ${item.to}초`).join(", ")}` : " (옮길 경계가 없었습니다)"}.${done.loose.length > 0 ? ` 장면 안에 남은 컷: ${done.loose.map((time) => `${time}초`).join(", ")} (그 장면은 첫 컷까지만 따라 합니다. 장면을 나누면 좋습니다.)` : ""}`);
                  })
                  .catch(() => undefined);
              })
              .catch((e) => notify(e instanceof ApiError ? e.message : "영상을 가져오지 못했습니다."));
          }}
        />
      )}
      {choosingDialogue && (
        <FileNavigator
          title="대사 오디오 가져오기"
          projectId={project.id}
          accept={AUDIO_TYPES}
          onClose={() => setChoosingDialogue(false)}
          onPick={(from) => {
            setChoosingDialogue(false);
            importAudio(project.id, from)
              .then(() => {
                notify("대사 오디오를 가져왔습니다. 편집 탭에서 장면마다 고를 수 있습니다.");
                onJobsChanged();
              })
              .catch((e) => notify(e instanceof ApiError ? e.message : "오디오를 가져오지 못했습니다."));
          }}
        />
      )}
      {choosingSong && (
        <FileNavigator
          title="오디오 가져오기"
          projectId={project.id}
          accept={AUDIO_TYPES}
          onClose={() => setChoosingSong(false)}
          onPick={(from) => {
            setChoosingSong(false);
            importAudio(project.id, from)
              .then(async (path) => {
                const error = await onUpdateSettings?.({ set: { defaults: { songFile: path } } });
                if (error) notify(error);
                onJobsChanged();
              })
              .catch((e) => notify(e instanceof ApiError ? e.message : "오디오를 가져오지 못했습니다."));
          }}
        />
      )}
    </div>
  );
}
