import { Bold, Minus, Plus, Settings2, Trash2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { mediaUrl } from "../api";
import { animStyle } from "../../shared/textAnims.mjs";
import { alphaAt, counterAt, isFileOverlay, isOn, type Overlay } from "../sections/overlays";

interface Props {
  projectId: string;
  overlays: Overlay[];
  /** Seconds on the timeline (the playhead). */
  time: number;
  /** The timeline is playing: the videos of video overlays play with it. */
  playing: boolean;
  selected: string | null;
  /** An overlay that was just added on the picture: its words are typed right away. */
  autoEdit: string | null;
  onEditStarted: () => void;
  onSelect: (id: string) => void;
  /** The settings pop-up of the overlay (the gear of its tool bar). */
  onOpen: (id: string) => void;
  /** Any change made on the picture itself: the place (dragging), the size (the corner), the words, the colour. */
  onPatch: (id: string, patch: Partial<Overlay>) => void;
  onDelete: (id: string) => void;
}

/** The small video of a video overlay: it shows the second of its video that belongs to the playhead (muted). */
function OverlayVideo({ src, want, playing }: { src: string; want: number; playing: boolean }) {
  const el = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = el.current;
    if (!video) return;
    if (Math.abs(video.currentTime - want) > (playing ? 0.35 : 0.04)) video.currentTime = Math.max(0, want);
    if (playing && video.paused) void video.play().catch(() => undefined);
    if (!playing && !video.paused) video.pause();
  }, [want, playing]);
  return <video ref={el} src={src} muted playsInline preload="auto" draggable={false} />;
}

/** The words of an overlay, edited where they stand: Enter keeps them, Shift+Enter breaks the line, Esc drops the change. */
function InlineEdit({ text, onDone }: { text: string; onDone: (text: string | null) => void }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    node.textContent = text;
    node.focus();
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = () => onDone(el.current?.innerText.replace(/\n+$/, "") ?? null);
  return (
    <div
      ref={el}
      className="ov-inline"
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={keep}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          keep();
        } else if (e.key === "Escape") {
          e.preventDefault();
          onDone(null);
        }
      }}
    />
  );
}

/**
 * The overlays drawn over the video, in the box of the picture (it has to be exactly as big as the picture). Sizes are fractions of
 * that box (container units), so the preview looks the same at any size, as the export does at any video size.
 * They are edited on the picture: a press selects an overlay and drags it, a double click on words edits them in place, the selected
 * one has a tool bar (colour, size, bold, settings, delete) and a handle in its corner that changes the size.
 * The selected one is shown with a frame even when it is not on (or faded out).
 */
export default function OverlayLayer({ projectId, overlays, time, playing, selected, autoEdit, onEditStarted, onSelect, onOpen, onPatch, onDelete }: Props) {
  const layerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef(new Map<string, HTMLDivElement>());
  const [editing, setEditing] = useState<string | null>(null);
  // Where the selected overlay is, in pixels of the layer: the tool bar and the corner handle are put there.
  const [box, setBox] = useState<{ left: number; top: number; right: number; bottom: number } | null>(null);

  useEffect(() => {
    if (autoEdit) {
      setEditing(autoEdit);
      onEditStarted();
    }
  }, [autoEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = overlays.find((item) => item.id === selected) ?? null;
  useLayoutEffect(() => {
    const layer = layerRef.current;
    const el = current ? itemRefs.current.get(current.id) : null;
    if (!layer || !el) return setBox((now) => (now === null ? now : null));
    const a = layer.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    const next = { left: Math.round(b.left - a.left), top: Math.round(b.top - a.top), right: Math.round(b.right - a.left), bottom: Math.round(b.bottom - a.top) };
    setBox((now) => (now && now.left === next.left && now.top === next.top && now.right === next.right && now.bottom === next.bottom ? now : next));
  });

  const round3 = (n: number) => Math.round(n * 1000) / 1000;

  const drag = (item: Overlay) => (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    onSelect(item.id);
    const layer = layerRef.current!.getBoundingClientRect();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const first = { x: event.clientX, y: event.clientY };
    const grab = { x: event.clientX / layer.width - item.x, y: event.clientY / layer.height - item.y };
    let moved = false;
    const move = (e: PointerEvent) => {
      if (!moved && Math.hypot(e.clientX - first.x, e.clientY - first.y) < 4) return;
      moved = true;
      onPatch(item.id, { x: round3(Math.min(1, Math.max(0, e.clientX / layer.width - grab.x))), y: round3(Math.min(1, Math.max(0, e.clientY / layer.height - grab.y))) });
    };
    const stop = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", stop);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", stop);
  };

  /** The corner handle: the size follows how far the pointer is from the centre of the overlay. */
  const resize = (item: Overlay) => (event: ReactPointerEvent<HTMLElement>) => {
    event.stopPropagation();
    const layer = layerRef.current!.getBoundingClientRect();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const centre = { x: layer.left + item.x * layer.width, y: layer.top + item.y * layer.height };
    const start = Math.max(8, Math.hypot(event.clientX - centre.x, event.clientY - centre.y));
    const size0 = item.size;
    const [min, max] = isFileOverlay(item) ? [0.02, 1] : [0.01, 0.5];
    const move = (e: PointerEvent) => onPatch(item.id, { size: round3(Math.min(max, Math.max(min, (size0 * Math.hypot(e.clientX - centre.x, e.clientY - centre.y)) / start))) });
    const stop = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", stop);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", stop);
  };

  /** What the overlay shows, and the style of its own look (the position and the opacity are common). */
  const look = (item: Overlay): { style: CSSProperties; body: ReactNode } => {
    const fontFamily = item.font ? `"${item.font}", "Malgun Gothic", sans-serif` : undefined;
    const stroke = (factor: number) => ({ WebkitTextStroke: `${item.size * factor * 100}cqh #000` });
    const words = (text: string | undefined) => (editing === item.id ? <InlineEdit text={text ?? ""} onDone={(next) => { setEditing(null); if (next !== null && next.trim()) onPatch(item.id, { text: next }); }} /> : text);
    if (item.type === "text") {
      return { style: { fontFamily, fontSize: `${item.size * 100}cqh`, color: item.color, fontWeight: item.bold ? 700 : 400, ...(item.outline ? stroke(0.12) : {}) }, body: words(item.text) };
    }
    if (item.type === "image") return { style: { width: `${item.size * 100}cqw` }, body: item.image ? <img src={mediaUrl(projectId, item.image)} alt="" draggable={false} /> : <span className="ov-nofile">그림 없음</span> };
    if (item.type === "video") {
      const want = (item.from ?? 0) + Math.max(0, time - item.start);
      return { style: { width: `${item.size * 100}cqw` }, body: item.video ? <OverlayVideo src={mediaUrl(projectId, item.video)} want={want} playing={playing} /> : <span className="ov-nofile">영상 없음</span> };
    }
    if (item.style === "lower") {
      const two = Boolean(item.sub?.trim());
      return {
        style: { fontFamily, width: "72cqw", minHeight: `${item.size * (two ? 260 : 170)}cqh`, background: item.accent, color: item.color, fontSize: `${item.size * 100}cqh`, textAlign: "left", display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 2.5cqw", boxSizing: "border-box" },
        body: (
          <>
            <b>{words(item.text)}</b>
            {two && <span style={{ fontSize: "0.5em" }}>{item.sub}</span>}
          </>
        ),
      };
    }
    if (item.style === "counter") {
      return {
        style: { fontFamily, fontSize: `${item.size * 100}cqh`, color: item.color, fontWeight: 800, ...stroke(0.1) },
        body: (
          <>
            {editing === item.id ? words(item.text) : counterAt(item, time)}
            {item.sub?.trim() && <span style={{ fontSize: "0.4em", fontWeight: 400 }}> {item.sub}</span>}
          </>
        ),
      };
    }
    // title: big words with a little room between the letters, and a smaller line under it
    return {
      style: { fontFamily, fontSize: `${item.size * 100}cqh`, color: item.color, fontWeight: 800, letterSpacing: "0.06em", textAlign: "center", ...stroke(0.12) },
      body: (
        <>
          {words(item.text)}
          {item.sub?.trim() && <div style={{ fontSize: "0.4em", fontWeight: 400, letterSpacing: "0.08em", marginTop: "0.2em" }}>{item.sub}</div>}
        </>
      ),
    };
  };

  const hasWords = (item: Overlay) => item.type === "text" || item.type === "typo";
  const step = (item: Overlay, factor: number) => {
    const [min, max] = isFileOverlay(item) ? [0.02, 1] : [0.01, 0.5];
    onPatch(item.id, { size: round3(Math.min(max, Math.max(min, item.size * factor))) });
  };

  return (
    <div className="ov-layer" ref={layerRef}>
      {overlays.map((item) => {
        const on = isOn(item, time);
        const isSelected = item.id === selected;
        if (!on && !isSelected) return null;
        const shown = look(item);
        const style: CSSProperties = { left: `${item.x * 100}%`, top: `${item.y * 100}%`, opacity: isSelected ? Math.max(0.35, on ? alphaAt(item, time) : 0) : alphaAt(item, time), pointerEvents: "auto", ...(item.type === "text" ? animStyle(item, time) : {}), ...shown.style };
        return (
          <div
            key={item.id}
            ref={(node) => {
              if (node) itemRefs.current.set(item.id, node);
              else itemRefs.current.delete(item.id);
            }}
            className={`ov-item ${item.type} ${isSelected ? "sel" : ""}`}
            style={style}
            onPointerDown={editing === item.id ? undefined : drag(item)}
            onDoubleClick={() => hasWords(item) && setEditing(item.id)}
            title="눌러서 고르기, 끌어서 옮기기, 더블클릭하면 글자를 바로 고칩니다"
          >
            {shown.body}
          </div>
        );
      })}

      {current && box && editing !== current.id && (
        <>
          <div className="ov-tools" style={{ left: (box.left + box.right) / 2, top: Math.max(4, box.top - 8) }} onPointerDown={(e) => e.stopPropagation()}>
            {hasWords(current) && (
              <input type="color" value={current.color ?? "#ffffff"} aria-label="글자 색" title="글자 색" onChange={(e) => onPatch(current.id, { color: e.target.value })} />
            )}
            {current.type === "typo" && current.style === "lower" && <input type="color" value={current.accent ?? "#e53935"} aria-label="띠 색" title="띠 색" onChange={(e) => onPatch(current.id, { accent: e.target.value })} />}
            <button type="button" aria-label="작게" title="작게" onClick={() => step(current, 0.9)}>
              <Minus size={13} />
            </button>
            <button type="button" aria-label="크게" title="크게" onClick={() => step(current, 1.1)}>
              <Plus size={13} />
            </button>
            {current.type === "text" && (
              <button type="button" className={current.bold !== false ? "on" : ""} aria-label="굵게" title="굵게" onClick={() => onPatch(current.id, { bold: current.bold === false })}>
                <Bold size={13} />
              </button>
            )}
            <button type="button" aria-label="설정 열기" title="시간, 페이드, 투명도 등 설정" onClick={() => onOpen(current.id)}>
              <Settings2 size={13} />
            </button>
            <button type="button" aria-label="지우기" title="지우기" onClick={() => onDelete(current.id)}>
              <Trash2 size={13} />
            </button>
          </div>
          <i className="ov-handle" style={{ left: box.right, top: box.bottom }} title="끌어서 크기 조절" onPointerDown={resize(current)} />
        </>
      )}
    </div>
  );
}
