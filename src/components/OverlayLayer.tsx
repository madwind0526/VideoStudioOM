import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { mediaUrl } from "../api";
import { alphaAt, counterAt, isOn, type Overlay } from "../sections/overlays";

interface Props {
  projectId: string;
  overlays: Overlay[];
  /** Seconds on the timeline (the playhead). */
  time: number;
  /** The timeline is playing: the videos of video overlays play with it. */
  playing: boolean;
  selected: string | null;
  onSelect: (id: string) => void;
  /** The overlay was clicked (pressed and released without a drag): its editor opens. */
  onOpen: (id: string) => void;
  /** The selected overlay was dragged: its new centre (fractions of the picture). */
  onMove: (id: string, x: number, y: number) => void;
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

/**
 * The overlays drawn over the video, in the box of the picture (it has to be exactly as big as the picture). Sizes are fractions of
 * that box (container units), so the preview looks the same at any size, as the export does at any video size.
 * A press on an overlay selects it and can drag it; a press without a drag opens its editor. The selected one is shown with a frame
 * even when it is not on (or faded out).
 */
export default function OverlayLayer({ projectId, overlays, time, playing, selected, onSelect, onOpen, onMove }: Props) {
  const drag = (item: Overlay) => (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    onSelect(item.id);
    const layer = event.currentTarget.parentElement!.getBoundingClientRect();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const first = { x: event.clientX, y: event.clientY };
    const grab = { x: event.clientX / layer.width - item.x, y: event.clientY / layer.height - item.y };
    let moved = false;
    const move = (e: PointerEvent) => {
      if (!moved && Math.hypot(e.clientX - first.x, e.clientY - first.y) < 4) return;
      moved = true;
      onMove(item.id, Math.min(1, Math.max(0, e.clientX / layer.width - grab.x)), Math.min(1, Math.max(0, e.clientY / layer.height - grab.y)));
    };
    const stop = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", stop);
      // A press without a drag is a click: the editor pop-up opens.
      if (!moved) onOpen(item.id);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", stop);
  };

  /** What the overlay shows, and the style of its own look (the position and the opacity are common). */
  const look = (item: Overlay): { style: CSSProperties; body: ReactNode } => {
    const stroke = (factor: number) => ({ WebkitTextStroke: `${item.size * factor * 100}cqh #000` });
    if (item.type === "text") {
      return { style: { fontSize: `${item.size * 100}cqh`, color: item.color, fontWeight: item.bold ? 700 : 400, ...(item.outline ? stroke(0.12) : {}) }, body: item.text };
    }
    if (item.type === "image") return { style: { width: `${item.size * 100}cqw` }, body: item.image && <img src={mediaUrl(projectId, item.image)} alt="" draggable={false} /> };
    if (item.type === "video") {
      const want = (item.from ?? 0) + Math.max(0, time - item.start);
      return { style: { width: `${item.size * 100}cqw` }, body: item.video && <OverlayVideo src={mediaUrl(projectId, item.video)} want={want} playing={playing} /> };
    }
    if (item.style === "lower") {
      const two = Boolean(item.sub?.trim());
      return {
        style: { width: "72cqw", minHeight: `${item.size * (two ? 260 : 170)}cqh`, background: item.accent, color: item.color, fontSize: `${item.size * 100}cqh`, textAlign: "left", display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 2.5cqw", boxSizing: "border-box" },
        body: (
          <>
            <b>{item.text}</b>
            {two && <span style={{ fontSize: "0.5em" }}>{item.sub}</span>}
          </>
        ),
      };
    }
    if (item.style === "counter") {
      return {
        style: { fontSize: `${item.size * 100}cqh`, color: item.color, fontWeight: 800, ...stroke(0.1) },
        body: (
          <>
            {counterAt(item, time)}
            {item.sub?.trim() && <span style={{ fontSize: "0.4em", fontWeight: 400 }}> {item.sub}</span>}
          </>
        ),
      };
    }
    // title: big words with a little room between the letters, and a smaller line under it
    return {
      style: { fontSize: `${item.size * 100}cqh`, color: item.color, fontWeight: 800, letterSpacing: "0.06em", textAlign: "center", ...stroke(0.12) },
      body: (
        <>
          {item.text}
          {item.sub?.trim() && <div style={{ fontSize: "0.4em", fontWeight: 400, letterSpacing: "0.08em", marginTop: "0.2em" }}>{item.sub}</div>}
        </>
      ),
    };
  };

  return (
    <div className="ov-layer">
      {overlays.map((item) => {
        const on = isOn(item, time);
        const isSelected = item.id === selected;
        if (!on && !isSelected) return null;
        const shown = look(item);
        const style: CSSProperties = { left: `${item.x * 100}%`, top: `${item.y * 100}%`, opacity: isSelected ? Math.max(0.35, on ? alphaAt(item, time) : 0) : alphaAt(item, time), pointerEvents: "auto", ...shown.style };
        return (
          <div key={item.id} className={`ov-item ${item.type} ${isSelected ? "sel" : ""}`} style={style} onPointerDown={drag(item)} title="눌러서 고치기, 끌어서 옮기기">
            {shown.body}
          </div>
        );
      })}
    </div>
  );
}
