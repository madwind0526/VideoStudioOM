import { Trash2, X } from "lucide-react";
import { useEffect } from "react";
import type { Overlay } from "../sections/overlays";

interface Props {
  overlay: Overlay;
  onChange: (patch: Partial<Overlay>) => void;
  onDelete: () => void;
  onClose: () => void;
}

/**
 * Pop-up to edit one overlay (text or picture). It floats at the right edge without a dimmed backdrop, so the preview and the
 * timeline stay in reach: a change shows at once, and the overlay can still be dragged in the preview while this is open.
 */
export default function OverlayDialog({ overlay, onChange, onDelete, onClose }: Props) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** One number of the editor; values are kept inside their limits. */
  const field = (label: string, value: number, apply: (value: number) => void, min: number, max: number, step: number) => (
    <label key={label}>
      {label}
      <input type="number" min={min} max={max} step={step} value={Math.round(value * 100) / 100} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && apply(Math.min(max, Math.max(min, e.target.valueAsNumber)))} />
    </label>
  );

  return (
    <div className="ov-pop" role="dialog" aria-label="오버레이 편집">
      <div className="ov-pop-head">
        <h3>오버레이 · {overlay.type === "text" ? "글자" : "그림"}</h3>
        <button className="icon-btn" type="button" title="닫기" aria-label="닫기" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      {overlay.type === "text" ? (
        <>
          <textarea rows={3} value={overlay.text ?? ""} aria-label="글자" onChange={(e) => onChange({ text: e.target.value })} />
          <div className="ed-ov-grid">
            {field("크기(%)", overlay.size * 100, (v) => onChange({ size: v / 100 }), 1, 50, 0.5)}
            <label>
              색 <input type="color" value={overlay.color ?? "#ffffff"} onChange={(e) => onChange({ color: e.target.value })} />
            </label>
            <label>
              <input type="checkbox" checked={overlay.bold !== false} onChange={(e) => onChange({ bold: e.target.checked })} /> 굵게
            </label>
            <label>
              <input type="checkbox" checked={overlay.outline !== false} onChange={(e) => onChange({ outline: e.target.checked })} /> 외곽선
            </label>
          </div>
        </>
      ) : (
        <div className="ed-ov-grid">{field("너비(%)", overlay.size * 100, (v) => onChange({ size: v / 100 }), 2, 100, 1)}</div>
      )}
      <div className="ed-ov-grid">
        {field("시작(초)", overlay.start, (v) => onChange({ start: v, end: Math.max(overlay.end, v + 0.1) }), 0, 36000, 0.1)}
        {field("끝(초)", overlay.end, (v) => onChange({ end: Math.max(v, overlay.start + 0.1) }), 0, 36000, 0.1)}
        {field("나타남(초)", overlay.fadeIn, (v) => onChange({ fadeIn: v }), 0, 10, 0.1)}
        {field("사라짐(초)", overlay.fadeOut, (v) => onChange({ fadeOut: v }), 0, 10, 0.1)}
        {field("투명도(%)", overlay.opacity * 100, (v) => onChange({ opacity: v / 100 }), 0, 100, 5)}
        {field("가로 위치(%)", overlay.x * 100, (v) => onChange({ x: v / 100 }), 0, 100, 1)}
        {field("세로 위치(%)", overlay.y * 100, (v) => onChange({ y: v / 100 }), 0, 100, 1)}
      </div>
      <p className="hint">미리보기에서 끌어서 위치를, P1 줄의 블록을 끌어서 시간을 옮깁니다.</p>
      <button type="button" className="btn" onClick={onDelete}>
        <Trash2 size={14} /> 오버레이 지우기
      </button>
    </div>
  );
}
