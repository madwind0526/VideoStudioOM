import { FileText, FolderOpen, Music, RotateCcw, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "../api";
import { notifyTrash, type TrashItem, useTrashChanged } from "../trash";

const KIND_LABELS: Record<TrashItem["kind"], string> = { image: "이미지", video: "동영상", audio: "소리", file: "파일", project: "프로젝트" };

const sizeText = (bytes: number | null) => (bytes === null ? "" : bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`);
const timeText = (ms: number) => new Date(ms).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

function Preview({ item }: { item: TrashItem }) {
  if (item.kind === "image" || item.kind === "video") return <img src={`/api/trash/${item.id}/thumb`} alt="" loading="lazy" />;
  const Icon = item.kind === "project" ? FolderOpen : item.kind === "audio" ? Music : FileText;
  return <Icon size={22} />;
}

/** The trash: everything that was deleted, with its place of origin; each one (or all) can be put back or erased for good. */
export default function TrashDialog({ onClose, notify }: { onClose: () => void; notify: (text: string) => void }) {
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api<{ items: TrashItem[] }>("GET", "/api/trash")
      .then((data) => setItems(data.items))
      .catch((e) => setError(e instanceof ApiError ? e.message : "휴지통을 열지 못했습니다."));
  }, []);
  useEffect(load, [load]);
  useTrashChanged(load);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function run(action: "restore" | "purge", ids: string[] | "all", ask?: string) {
    if (ask && !window.confirm(ask)) return;
    setBusy(true);
    setError("");
    try {
      const body = ids === "all" ? { all: true } : { ids };
      const result = await api<{ restored?: string[]; failed?: { id: string; error: string }[]; purged?: number }>("POST", `/api/trash/${action}`, body);
      if (result.failed?.length) setError(result.failed.map((item) => item.error).join(" / "));
      notify(action === "restore" ? `${result.restored?.length ?? 0}개를 원래 자리로 복원했습니다.` : `${result.purged ?? 0}개를 완전히 지웠습니다.`);
      notifyTrash();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "처리하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const count = items?.length ?? 0;
  return (
    <div className="backdrop" style={{ zIndex: 70 }} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal trash-modal" role="dialog" aria-modal="true" aria-label="휴지통">
        <div className="modal-head">
          <h2>
            휴지통 <span className="count">{count}</span>
          </h2>
          <button className="icon-btn" type="button" title="닫기" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          {error && <p className="error">{error}</p>}
          {items === null ? (
            <p className="muted">불러오는 중입니다...</p>
          ) : count === 0 ? (
            <p className="muted">휴지통이 비어 있습니다.</p>
          ) : (
            <ul className="trash-list">
              {items.map((item) => (
                <li key={item.id}>
                  <span className="trash-thumb">
                    <Preview item={item} />
                  </span>
                  <span className="trash-info">
                    <strong title={item.name}>{item.name}</strong>
                    <span className="muted" title={item.originalPath}>
                      {item.label}
                    </span>
                    <span className="muted">
                      {KIND_LABELS[item.kind]} · {timeText(item.deletedAt)}
                      {item.size !== null ? ` · ${sizeText(item.size)}` : ""}
                    </span>
                  </span>
                  <button className="icon-btn" type="button" disabled={busy} title="원래 자리로 복원" aria-label="복원" onClick={() => void run("restore", [item.id])}>
                    <RotateCcw size={16} />
                  </button>
                  <button className="icon-btn" type="button" disabled={busy} title="완전히 지우기" aria-label="완전히 지우기" onClick={() => void run("purge", [item.id], `"${item.name}"을(를) 완전히 지울까요? 되돌릴 수 없습니다.`)}>
                    <Trash2 size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="modal-foot">
          <button className="btn" type="button" disabled={busy || count === 0} onClick={() => void run("restore", "all")}>
            <RotateCcw size={15} /> 전체 복원
          </button>
          <button className="btn" type="button" disabled={busy || count === 0} onClick={() => void run("purge", "all", `휴지통의 ${count}개를 모두 완전히 지울까요? 되돌릴 수 없습니다.`)}>
            <Trash2 size={15} /> 휴지통 비우기
          </button>
        </div>
      </div>
    </div>
  );
}
