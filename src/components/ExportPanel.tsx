import { Upload } from "lucide-react";
import { ascending } from "../sortOptions";
import { useEffect, useState } from "react";
import { ApiError } from "../api";
import { exportFinal, listCodecs } from "../sections/mediaJobs";

interface Props {
  projectId: string;
  /** The joined video (renders/final.mp4) exists. */
  hasFinal: boolean;
  /** The mixed sound track (narration.wav) exists. */
  hasSound: boolean;
  /** The project has music (a song file). */
  hasMusic?: boolean;
  /** Lip sync project: the music is already in the clips. */
  lipSync?: boolean;
  /** The project's video save method; the export starts with it chosen. */
  defaultCodec?: string;
  notify: (text: string) => void;
  onExported: () => void;
}

/** Puts the joined video, the mixed sound track and the subtitles of the script into one file (renders/export.mp4). */
export default function ExportPanel({ projectId, hasFinal, hasSound, hasMusic = false, lipSync = false, defaultCodec, notify, onExported }: Props) {
  const [codecs, setCodecs] = useState<{ id: string; label: string }[]>([]);
  const [codec, setCodec] = useState(defaultCodec ?? "h264");
  useEffect(() => setCodec(defaultCodec ?? "h264"), [defaultCodec]);
  const [burn, setBurn] = useState(false);
  const [sound, setSound] = useState(true);
  const [music, setMusic] = useState(true);
  const [overlays, setOverlays] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listCodecs()
      .then((list) => setCodecs(list))
      .catch(() => setCodecs([]));
  }, []);

  async function start() {
    setBusy(true);
    try {
      const result = await exportFinal(projectId, { codec, burnSubtitles: burn, sound: sound && hasSound, music: music && hasMusic && !lipSync, overlays });
      notify(`하나로 합쳤습니다. (${result.output}${result.subtitles ? ", 자막 포함" : ""}${result.sound ? ", 합친 소리 포함" : ""}${result.music ? ", 노래 포함" : ""}${result.overlays > 0 ? `, 오버레이 ${result.overlays}개 포함` : ""})`);
      onExported();
    } catch (e) {
      notify(e instanceof ApiError ? e.message : "합치지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="gen-card export-panel">
      <h3>하나로 합치기</h3>
      <div className="opts">
        <label title="오디오 화면의 '시간에 맞춰 합치기'로 만든 소리를 영상의 소리로 넣습니다. 체크하지 않으면 영상에 원래 있던 소리를 씁니다.">
          <input type="checkbox" checked={sound && hasSound} disabled={!hasSound} onChange={(event) => setSound(event.target.checked)} /> 합친 소리(narration.wav) 넣기
        </label>
        {hasMusic && !lipSync && (
          <label title="영상을 만들 때는 노래를 쓰지 않았으므로, 내보낼 때 프로젝트의 노래를 영상의 소리 아래에 깝니다(절반 크기, 대사가 나올 때는 더 작아집니다). '합친 소리'를 쓰면 그 소리가 우선합니다.">
            <input type="checkbox" checked={music && !(sound && hasSound)} disabled={sound && hasSound} onChange={(event) => setMusic(event.target.checked)} /> 프로젝트 노래 합치기
          </label>
        )}
        <label title="편집 탭의 P1 줄에 넣은 글자와 그림을 영상 위에 새깁니다. 새긴 뒤에는 뺄 수 없으니, 이 체크를 끄면 오버레이 없이 내보냅니다.">
          <input type="checkbox" checked={overlays} onChange={(event) => setOverlays(event.target.checked)} /> 오버레이(글자·그림) 새기기
        </label>
        <label title="대본의 대화를 시간에 맞춰 영상 화면에 글자로 새깁니다. 새긴 자막은 나중에 끌 수 없습니다.">
          <input type="checkbox" checked={burn} onChange={(event) => setBurn(event.target.checked)} /> 대사를 자막으로 새기기
        </label>
        <label>
          코덱
          <select value={codec} onChange={(event) => setCodec(event.target.value)}>
            {ascending(codecs.length ? codecs : [{ id: "h264", label: "H.264 (CPU)" }], (item) => item.label).map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="btn-row" style={{ marginBottom: 0 }}>
        <button className="btn primary" type="button" disabled={busy || !hasFinal} title={hasFinal ? undefined : "먼저 동영상/편집 화면에서 '이어 붙이기'를 누르세요."} onClick={() => void start()}>
          <Upload size={15} /> {busy ? "합치는 중..." : "하나로 합치기 (renders/export.mp4)"}
        </button>
      </div>
    </section>
  );
}
