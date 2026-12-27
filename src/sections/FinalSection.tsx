import { ArrowDown, ArrowUp, Clock, FileText, HardDrive, Maximize2, Play, Trash2, Type as NameIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { api, ApiError, mediaUrl, posterUrl, type MediaFile } from "../api";
import ExportPanel from "../components/ExportPanel";
import UpscaleDialog from "../components/UpscaleDialog";
import VideoPlayer from "../components/VideoPlayer";
import { isLipSyncDefaults } from "../../shared/scenes.mjs";
import { deleteMedia, makeSubtitles } from "./mediaJobs";
import type { SectionProps } from "./types";

const SRT_FILE = "renders/subtitles.srt";
const FINAL_FILE = "renders/final.mp4";
const SOUND_FILE = "assets/audio/narration.wav";
const NAMES: Record<string, string> = { "final.mp4": "이어 붙인 영상", "export.mp4": "하나로 합친 영상" };
/** The name shown for a finished file; an enlarged copy (<name>-up-<stamp>.mp4) is called after the file it comes from. */
const nameOf = (path: string) => {
  const file = path.replace(/^renders\//, "");
  const up = /^(.*)-up-[a-z0-9]+\.mp4$/i.exec(file);
  return up ? `확대한 ${NAMES[`${up[1]}.mp4`] ?? up[1]}` : (NAMES[file] ?? file);
};

/** When a finished file was made: "2026. 12. 12. 오전 12:11". */
const whenLabel = (ms: number) => new Date(ms).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });
type SortKey = "date" | "name" | "size";
const SORTS: { key: SortKey; label: string; Icon: typeof Clock }[] = [
  { key: "date", label: "만든 날짜·시간", Icon: Clock },
  { key: "name", label: "이름", Icon: NameIcon },
  { key: "size", label: "크기", Icon: HardDrive },
];

const sizeLabel = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`);

/** The finished files of a project: the joined video, the mixed sound and the subtitles, and the one file they are put into. */
export default function FinalSection(props: SectionProps) {
  const { project, detail, notify } = props;
  const [playing, setPlaying] = useState<string | null>(null);
  const [srt, setSrt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [enlarging, setEnlarging] = useState<MediaFile | null>(null);
  // The order of the finished videos: newest first at the start; pressing the active icon again reverses it.
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "date", dir: -1 });
  const renders = (detail?.media.videos ?? []).filter((file) => file.path.startsWith("renders/")).sort((a, b) => {
    const order = sort.key === "date" ? a.mtimeMs - b.mtimeMs : sort.key === "size" ? a.size - b.size : nameOf(a.path).localeCompare(nameOf(b.path), "ko", { numeric: true });
    return order * sort.dir;
  });
  const joined = renders.find((file) => file.path === FINAL_FILE);
  const sound = detail?.media.audio.find((file) => file.path === SOUND_FILE);
  const readSrt = () =>
    api<{ content: string | null }>("GET", `/api/projects/${encodeURIComponent(project.id)}/file?path=${encodeURIComponent(SRT_FILE)}&optional=1`)
      .then((data) => setSrt(data.content))
      .catch(() => setSrt(null));
  useEffect(() => {
    void readSrt();
  }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function makeSrt() {
    setBusy(true);
    try {
      await makeSubtitles(project.id);
      await readSrt();
      notify("자막 파일을 만들었습니다. (renders/subtitles.srt)");
    } catch (e) {
      notify(e instanceof ApiError ? e.message : "자막을 만들지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  /** A finished video goes to the trash (it can be put back from there); the files it was made from stay. */
  async function remove(file: MediaFile) {
    if (!window.confirm(`"${nameOf(file.path)}"을(를) 휴지통으로 보낼까요?
이것을 만든 영상과 오디오는 그대로 있고, 휴지통에서 되돌릴 수 있습니다.`)) return;
    try {
      await deleteMedia(project.id, file.path);
      notify("휴지통으로 보냈습니다.");
      props.onJobsChanged();
    } catch (e) {
      notify(e instanceof ApiError ? e.message : "지우지 못했습니다.");
    }
  }

  const status = (ok: boolean, text: string) => <span className={ok ? "chip" : "chip warn"}>{ok ? text : "없음"}</span>;

  return (
    <div className="section">
      <div className="section-head">
        <h2>
          완성본<span className="count">{renders.length}</span>
        </h2>
      </div>
      <p className="muted section-note">동영상/편집 화면에서 이어 붙인 영상, 오디오 화면에서 합친 소리, 대본의 자막을 여기서 하나의 파일로 합칩니다.</p>

      <section className="gen-card">
        <h3>합칠 재료</h3>
        <div className="final-parts">
          <div className="final-part">
            <strong>영상</strong>
            {status(Boolean(joined), joined ? `${sizeLabel(joined.size)} · 이어 붙인 영상` : "")}
            <span className="muted">{FINAL_FILE} · 동영상/편집 화면의 "이어 붙이기"로 만듭니다.</span>
            {joined && (
              <button className="btn" type="button" onClick={() => setPlaying(joined.path)}>
                <Play size={14} /> 보기
              </button>
            )}
          </div>
          <div className="final-part">
            <strong>오디오</strong>
            {status(Boolean(sound), sound ? sizeLabel(sound.size) : "")}
            <span className="muted">{SOUND_FILE} · 오디오 화면의 "시간에 맞춰 합치기"로 만듭니다.</span>
            {sound && <audio controls preload="metadata" src={mediaUrl(project.id, sound.path, sound.mtimeMs)} />}
          </div>
          <div className="final-part">
            <strong>자막</strong>
            {status(srt !== null, "SRT 있음")}
            <span className="muted">{SRT_FILE} · 대본의 대화로 만듭니다.</span>
            <button className="btn" type="button" disabled={busy} onClick={() => void makeSrt()}>
              <FileText size={14} /> {busy ? "만드는 중..." : srt === null ? "자막 파일(SRT) 만들기" : "자막 파일 다시 만들기"}
            </button>
          </div>
        </div>
        {srt && (
          <details style={{ marginTop: 10 }}>
            <summary className="muted">자막 내용 보기</summary>
            <pre className="final-srt">{srt}</pre>
          </details>
        )}
      </section>

      <ExportPanel projectId={project.id} hasFinal={Boolean(joined)} hasSound={Boolean(sound)} hasMusic={Boolean(props.view?.effective.defaults.songFile)} lipSync={isLipSyncDefaults(props.view?.effective.defaults)} defaultCodec={props.view?.effective.video.codec} notify={notify} onExported={props.onJobsChanged} />

      <div className="sub-head-row">
        <h3 className="sub-head">완성된 영상 ({renders.length})</h3>
        <span className="sort-icons" role="group" aria-label="정렬">
          {SORTS.map(({ key, label, Icon }) => {
            const on = sort.key === key;
            const title = `${label} 순${on ? (sort.dir === -1 ? " (큰 것·최신이 먼저, 누르면 반대로)" : " (작은 것·오래된 것이 먼저, 누르면 반대로)") : ""}`;
            return (
              <button key={key} type="button" className={`icon-btn ${on ? "on" : ""}`} aria-label={title} aria-pressed={on} title={title} onClick={() => setSort(on ? { key, dir: sort.dir === 1 ? -1 : 1 } : { key, dir: key === "name" ? 1 : -1 })}>
                <Icon size={15} />
                {on && (sort.dir === -1 ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
              </button>
            );
          })}
        </span>
      </div>
      {renders.length === 0 ? (
        <p className="muted">아직 완성본이 없습니다. 동영상/편집 화면에서 "이어 붙이기"를 누르면 여기에 나타납니다.</p>
      ) : (
        <div className="video-cards square-cards">
          {renders.map((file) => (
            <div key={file.path} className="vcard media-item">
              <button className="video-card" type="button" title={file.path} onClick={() => setPlaying(file.path)}>
                <span className="vthumb">
                  <img src={posterUrl(project.id, file.path)} alt="" loading="lazy" />
                  <span className="play">
                    <Play size={30} fill="currentColor" />
                  </span>
                </span>
                <span className="vname">
                  {nameOf(file.path)} · {sizeLabel(file.size)}
                </span>
                <span className="vwhen">{whenLabel(file.mtimeMs)}</span>
              </button>
              <div className="item-tools">
                <button className="icon-btn" type="button" aria-label="확대" title="영상 확대 (방법을 고릅니다)" onClick={() => setEnlarging(file)}>
                  <Maximize2 size={15} />
                </button>
                <button className="icon-btn" type="button" aria-label="삭제" title="휴지통으로 보내기" onClick={() => void remove(file)}>
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {enlarging && <UpscaleDialog projectId={project.id} file={enlarging} kind="video" jobs={props.jobs} notify={notify} onJobsChanged={props.onJobsChanged} onClose={() => setEnlarging(null)} />}
      {playing && <VideoPlayer src={mediaUrl(project.id, playing, renders.find((file) => file.path === playing)?.mtimeMs)} title={playing} onClose={() => setPlaying(null)} />}
    </div>
  );
}
