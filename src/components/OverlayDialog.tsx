import { FolderOpen, Trash2, X } from "lucide-react";
import { useEffect } from "react";
import { mediaUrl, posterUrl } from "../api";
import { measureLineFactor, useFonts, type FontEntry } from "../fonts";
import { ANIMS, animIds } from "../../shared/textAnims.mjs";
import { OVERLAY_KINDS, TYPO_LABELS, type Overlay, type TypoStyle } from "../sections/overlays";

interface Props {
  projectId: string;
  overlay: Overlay;
  onChange: (patch: Partial<Overlay>) => void;
  /** The file of a picture or video overlay is picked in the file browser (the editor opens it). */
  onPickFile: () => void;
  onDelete: () => void;
  onClose: () => void;
}

const DEFAULT_FONT = "Malgun Gothic";

/**
 * Pop-up to edit one overlay. What the kind needs comes first (words, font, size, colour, bold and outline; a typography style; a
 * picture or video file), then the place (X, Y) right above the time, the fades and the opacity that all of them have. It floats at the right edge without
 * a dimmed backdrop, so the preview and the timeline stay in reach: a change shows at once, and the overlay can still be dragged
 * in the preview while this is open.
 */
export default function OverlayDialog({ projectId, overlay, onChange, onPickFile, onDelete, onClose }: Props) {
  const fonts = useFonts();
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
  const colorField = (label: string, value: string, apply: (value: string) => void) => (
    <label key={label}>
      {label} <input type="color" value={value} onChange={(e) => apply(e.target.value)} />
    </label>
  );
  /** The font of the words: the favourites first, then every installed family; each one is shown in its own letters. */
  const fontField = () => {
    const current = overlay.font || DEFAULT_FONT;
    const option = (font: FontEntry) => (
      <option key={font.name} value={font.name} style={{ fontFamily: `"${font.name}", sans-serif` }}>
        {font.label === font.name ? font.name : `${font.label} (${font.name})`}
      </option>
    );
    const known = fonts && [...fonts.favourites, ...fonts.others].some((font) => font.name === current);
    return (
      <label className="wide">
        글꼴
        <select value={current} style={{ fontFamily: `"${current}", sans-serif` }} onChange={(e) => onChange({ font: e.target.value, lineFactor: measureLineFactor(e.target.value) })}>
          {!known && <option value={current}>{current}</option>}
          {fonts && fonts.favourites.length > 0 && <optgroup label="자주 쓰는 글꼴">{fonts.favourites.map(option)}</optgroup>}
          {fonts && fonts.others.length > 0 && <optgroup label="설치된 모든 글꼴">{fonts.others.map(option)}</optgroup>}
        </select>
      </label>
    );
  };

  const kind = OVERLAY_KINDS.find((item) => item.type === overlay.type);
  const file = overlay.type === "image" ? overlay.image : overlay.type === "video" ? overlay.video : undefined;
  const counter = overlay.type === "typo" && overlay.style === "counter";

  return (
    <div className="ov-pop" role="dialog" aria-label="오버레이 편집">
      <div className="ov-pop-head">
        <h3>오버레이 · {kind?.label}</h3>
        <button className="icon-btn" type="button" title="닫기" aria-label="닫기" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      {overlay.type === "text" && (
        <>
          <textarea rows={3} value={overlay.text ?? ""} aria-label="글자" onChange={(e) => onChange({ text: e.target.value })} />
          <div className="ed-ov-grid">
            {fontField()}
            {field("크기(%)", overlay.size * 100, (v) => onChange({ size: v / 100 }), 1, 50, 0.5)}
            {colorField("색", overlay.color ?? "#ffffff", (v) => onChange({ color: v }))}
            <label>
              <input type="checkbox" checked={overlay.bold !== false} onChange={(e) => onChange({ bold: e.target.checked })} /> 굵게
            </label>
            <label>
              <input type="checkbox" checked={overlay.outline !== false} onChange={(e) => onChange({ outline: e.target.checked })} /> 외곽선
            </label>
            {(["enter", "exit"] as const).map((direction) => (
              <label className="wide" key={direction}>
                {direction === "enter" ? "등장 효과" : "퇴장 효과"}
                <select value={(direction === "enter" ? overlay.anim : overlay.animOut) ?? ""} onChange={(e) => onChange(direction === "enter" ? { anim: e.target.value || undefined } : { animOut: e.target.value || undefined })}>
                  <option value="">없음 (서서히 {direction === "enter" ? "나타남" : "사라짐"})</option>
                  {animIds(direction).map((id: string) => (
                    <option key={id} value={id}>
                      {(ANIMS as Record<string, { enter?: string; exit?: string }>)[id][direction]}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </>
      )}

      {overlay.type === "typo" && (
        <>
          <div className="ed-ov-grid">
            <label className="wide">
              모양
              <select value={overlay.style ?? "title"} onChange={(e) => onChange({ style: e.target.value as TypoStyle })}>
                {(Object.keys(TYPO_LABELS) as TypoStyle[]).map((style) => (
                  <option key={style} value={style}>
                    {TYPO_LABELS[style]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="ed-ov-text">
            {counter ? "올라갈 숫자" : "글자"}
            <input type="text" value={overlay.text ?? ""} onChange={(e) => onChange({ text: e.target.value })} />
          </label>
          <label className="ed-ov-text">
            {counter ? "단위 (예: KM)" : "둘째 줄 (비워도 됩니다)"}
            <input type="text" value={overlay.sub ?? ""} onChange={(e) => onChange({ sub: e.target.value })} />
          </label>
          <div className="ed-ov-grid">
            {fontField()}
            {field("크기(%)", overlay.size * 100, (v) => onChange({ size: v / 100 }), 1, 50, 0.5)}
            {colorField("글자 색", overlay.color ?? "#ffffff", (v) => onChange({ color: v }))}
            {overlay.style === "lower" && colorField("띠 색", overlay.accent ?? "#e53935", (v) => onChange({ accent: v }))}
          </div>
        </>
      )}

      {(overlay.type === "image" || overlay.type === "video") && (
        <>
          <div className="ov-file">
            {file ? <img src={overlay.type === "video" ? posterUrl(projectId, file) : mediaUrl(projectId, file)} alt="" /> : <span className="ed-empty">파일 없음</span>}
            <div>
              <p className="hint">{file ? file.replace(/^assets\/(images|video)\//, "") : overlay.type === "image" ? "넣을 그림을 고르세요" : "넣을 영상을 고르세요"}</p>
              <button type="button" className="btn" onClick={onPickFile}>
                <FolderOpen size={14} /> {file ? "다른 파일 고르기" : "파일 고르기"}
              </button>
            </div>
          </div>
          <div className="ed-ov-grid">
            {field("너비(%)", overlay.size * 100, (v) => onChange({ size: v / 100 }), 2, 100, 1)}
            {overlay.type === "video" && field("영상 시작(초)", overlay.from ?? 0, (v) => onChange({ from: v }), 0, 36000, 0.1)}
          </div>
          {overlay.type === "video" && <p className="hint">영상의 소리는 쓰지 않습니다. 영상이 구간보다 짧으면 끝나는 곳에서 사라집니다.</p>}
        </>
      )}

      <div className="ed-ov-grid">
        {field("가로 위치 X(%)", overlay.x * 100, (v) => onChange({ x: v / 100 }), 0, 100, 1)}
        {field("세로 위치 Y(%)", overlay.y * 100, (v) => onChange({ y: v / 100 }), 0, 100, 1)}
      </div>
      <div className="ed-ov-grid">
        {field("시작(초)", overlay.start, (v) => onChange({ start: v, end: Math.max(overlay.end, v + 0.1) }), 0, 36000, 0.1)}
        {field("끝(초)", overlay.end, (v) => onChange({ end: Math.max(v, overlay.start + 0.1) }), 0, 36000, 0.1)}
        {field("나타남(초)", overlay.fadeIn, (v) => onChange({ fadeIn: v }), 0, 10, 0.1)}
        {field("사라짐(초)", overlay.fadeOut, (v) => onChange({ fadeOut: v }), 0, 10, 0.1)}
        {field("투명도(%)", overlay.opacity * 100, (v) => onChange({ opacity: v / 100 }), 0, 100, 5)}
      </div>
      <p className="hint">영상 위에서 끌어 위치를, P1 줄의 블록을 끌어 시간을 옮깁니다. 바꾼 것은 오른쪽 위의 "적용"을 눌러야 저장됩니다.</p>
      <button type="button" className="btn" onClick={onDelete}>
        <Trash2 size={14} /> 오버레이 지우기
      </button>
    </div>
  );
}
