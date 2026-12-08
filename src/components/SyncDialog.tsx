import { RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "../api";
import { notifyTrash } from "../trash";

interface SyncState {
  lastRun: number;
  seconds: number;
  checked: number;
  added: number;
  failed: number;
  ok: boolean;
  note: string;
}
interface SyncSource {
  id: string;
  label: string;
  /** auto: the server asks the site itself; browser: the Chrome of this PC (an own profile of this app) collects the list. */
  mode: "auto" | "browser";
  enabled: boolean;
  adult?: boolean;
  url: string;
  intervalHours: number;
  saves: { id: string; label: string; path: string }[];
  state: SyncState | null;
  dueAt: number;
}
interface SyncStatus {
  config: { enabled: boolean; browserAuto: boolean };
  running: string | null;
  loginOpen: boolean;
  sources: SyncSource[];
}

const whenText = (ms: number) => new Date(ms).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** One site: on/off, address, how often, where its files are saved, and what the last check did. */
function SiteRow({ source, busy, loginOpen, onSave, onRun, onLogin }: { source: SyncSource; busy: boolean; loginOpen: boolean; onSave: (patch: Record<string, unknown>) => void; onRun: () => void; onLogin: () => void }) {
  const [url, setUrl] = useState(source.url);
  const [hours, setHours] = useState(String(source.intervalHours));
  useEffect(() => {
    setUrl(source.url);
    setHours(String(source.intervalHours));
  }, [source.url, source.intervalHours]);
  const state = source.state;
  const overdue = source.enabled && Date.now() >= source.dueAt;
  return (
    <li className="sync-site">
      <div className="row" style={{ gap: 8, alignItems: "center" }}>
        <label className="row" style={{ gap: 6, flex: 1 }}>
          <input type="checkbox" checked={source.enabled} onChange={(event) => onSave({ enabled: event.target.checked })} />
          <strong>{source.label}</strong>
          <span className="chip">{source.mode === "auto" ? "자동" : "브라우저로 수집"}</span>
        </label>
        {source.mode === "browser" && (
          <button className="btn" type="button" disabled={busy || loginOpen} onClick={onLogin} title="앱 전용 Chrome 창이 열립니다. 이 창에서 구글로 로그인해 두면 이후 수집에 그 로그인이 쓰입니다. 로그인한 뒤 창을 닫으세요.">
            로그인 창 열기
          </button>
        )}
        <button className="btn" type="button" disabled={busy || loginOpen} onClick={onRun} title={source.mode === "browser" ? "Chrome 창이 잠깐 열렸다 닫힙니다(1~3분)." : undefined}>
          <RefreshCw size={14} /> {source.mode === "browser" ? "지금 수집" : "지금 확인"}
        </button>
      </div>
      <div className="row" style={{ gap: 8, marginTop: 6 }}>
        <input type="text" style={{ flex: 1, minWidth: 0 }} value={url} aria-label={`${source.label} 사이트 주소`} placeholder="사이트 주소 (https://…)" onChange={(event) => setUrl(event.target.value)} onBlur={() => url !== source.url && onSave({ url })} />
        <label className="row" style={{ gap: 6 }}>
          <input type="number" min={1} max={720} style={{ width: 70 }} value={hours} aria-label={`${source.label} 확인 간격(시간)`} onChange={(event) => setHours(event.target.value)} onBlur={() => Number(hours) !== source.intervalHours && onSave({ intervalHours: Number(hours) })} />
          시간마다
        </label>
      </div>
      <div className="muted" style={{ marginTop: 6, fontSize: 12 }}>
        {source.saves.map((save) => (
          <div key={save.id} title={save.path}>
            저장 위치 · {save.label}: <code>{save.path}</code>
          </div>
        ))}
        <div>
          {state ? `마지막 ${whenText(state.lastRun)} · 확인 ${state.checked}개 · 새로 받음 ${state.added}개${state.failed ? ` · 실패 ${state.failed}개` : ""}${state.note ? ` · ${state.note}` : ""}` : "아직 확인한 적이 없습니다."}
        </div>
        {source.enabled && (
          <div>
            {source.mode === "browser" && overdue ? "수집할 때가 되었습니다. '지금 수집'을 누르세요." : `다음 확인 예정 ${whenText(Math.max(source.dueAt, Date.now()))}`}
          </div>
        )}
        {source.mode === "browser" && <div>이 사이트는 프로그램이 직접 접속하면 거절하므로 이 앱 전용 Chrome 프로필로 사이트를 열어 목록을 모읍니다. 처음 한 번 '로그인 창 열기'에서 로그인하세요.</div>}
        {source.id === "civitai" && (
          <label className="row" style={{ gap: 6, marginTop: 4 }}>
            <input type="checkbox" checked={source.adult === true} onChange={(event) => onSave({ adult: event.target.checked })} /> 성인 등급도 받기 (CivitAI 계정에서 성인 콘텐츠를 켜 둔 로그인이 필요합니다)
          </label>
        )}
      </div>
    </li>
  );
}

/** The update settings of all sites (used in the settings page and in the pop-up of the DataBase pages). */
export function SyncPanel({ notify }: { notify: (text: string) => void }) {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api<SyncStatus>("GET", "/api/sync")
      .then(setStatus)
      .catch((e) => setError(e instanceof ApiError ? e.message : "상태를 읽지 못했습니다."));
  }, []);
  useEffect(load, [load]);

  async function save(patch: Record<string, unknown>) {
    setError("");
    try {
      setStatus(await api<SyncStatus>("PUT", "/api/sync", patch));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "저장하지 못했습니다.");
      load();
    }
  }

  async function openLogin(source: string) {
    setError("");
    try {
      setStatus(await api<SyncStatus>("POST", "/api/sync/login", { source }));
      notify("로그인 창을 열었습니다. 로그인한 뒤 창을 닫으세요.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "로그인 창을 열지 못했습니다.");
    }
  }

  async function runNow(source?: string) {
    setBusy(true);
    setError("");
    try {
      setStatus(await api<SyncStatus>("POST", "/api/sync/run", { source }));
      notify("확인을 마쳤습니다.");
      notifyTrash(); // the shelves read their folders again
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "확인하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  if (!status) return error ? <p className="error">{error}</p> : <p className="muted">불러오는 중입니다...</p>;
  return (
    <div>
      {error && <p className="error">{error}</p>}
      <p className="muted">프로그램이 켜져 있는 동안 사이트를 주기적으로 확인해서, 새로 생긴 것만 받아 DataBase에 넣습니다. 받은 적 있는 것은(지운 것도) 다시 받지 않습니다.</p>
      <div className="row" style={{ gap: 14, margin: "10px 0", alignItems: "center" }}>
        <label className="row" style={{ gap: 6 }}>
          <input type="checkbox" checked={status.config.enabled} onChange={(event) => void save({ enabled: event.target.checked })} /> 자동 확인 켜기
        </label>
        <button className="btn primary" type="button" disabled={busy || Boolean(status.running)} onClick={() => void runNow()}>
          <RefreshCw size={15} /> {busy || status.running ? "확인하는 중..." : "자동 사이트 모두 지금 확인"}
        </button>
      </div>
      <label className="row" style={{ gap: 6, margin: "0 0 10px" }}>
        <input type="checkbox" checked={status.config.browserAuto} onChange={(event) => void save({ browserAuto: event.target.checked })} /> Chrome으로 수집하는 사이트(HiggsField, CivitAI)도 간격마다 자동으로 수집 (Chrome 창이 1~3분 열렸다 닫힙니다)
      </label>
      <ul className="sync-sites">
        {status.sources.map((source) => (
          <SiteRow key={source.id} source={source} busy={busy || Boolean(status.running)} loginOpen={status.loginOpen} onSave={(patch) => void save({ sources: { [source.id]: patch } })} onRun={() => void runNow(source.id)} onLogin={() => void openLogin(source.id)} />
        ))}
      </ul>
    </div>
  );
}

/** The pop-up of the DataBase pages. */
export default function SyncDialog({ onClose, notify }: { onClose: () => void; notify: (text: string) => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="backdrop" style={{ zIndex: 70 }} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal" style={{ width: "min(780px, 100%)" }} role="dialog" aria-modal="true" aria-label="자동 업데이트">
        <div className="modal-head">
          <h2>자동 업데이트</h2>
          <button className="icon-btn" type="button" title="닫기" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <SyncPanel notify={notify} />
        </div>
      </div>
    </div>
  );
}
