import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { mediaUrl } from "../api";
import { alphaAt, isOn, type Overlay } from "../sections/overlays";

interface Props {
  projectId: string;
  overlays: Overlay[];
  /** Seconds on the timeline (the playhead). */
  time: number;
  selected: string | null;
  onSelect: (id: string) => void;
  /** The selected overlay was dragged: its new centre (fractions of the picture). */
  onMove: (id: string, x: number, y: number) => void;
}

/**
 * The overlays drawn over the video, in the box of the picture (it has to be exactly as big as the picture). Sizes are fractions of
 * that box (container units), so the preview looks the same at any size, as the export does at any video size.
 * An overlay that is on can be clicked; the selected one is shown with a frame even when it is not on (or faded out), and can be dragged.
 */
export default function OverlayLayer({ projectId, overlays, time, selected, onSelect, onMove }: Props) {
  const drag = (item: Overlay) => (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (selected !== item.id) return onSelect(item.id);
    const layer = event.currentTarget.parentElement!.getBoundingClientRect();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const grab = { x: event.clientX / layer.width - item.x, y: event.clientY / layer.height - item.y };
    const move = (e: PointerEvent) => onMove(item.id, Math.min(1, Math.max(0, e.clientX / layer.width - grab.x)), Math.min(1, Math.max(0, e.clientY / layer.height - grab.y)));
    const stop = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", stop);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", stop);
  };

  return (
    <div className="ov-layer">
      {overlays.map((item) => {
        const on = isOn(item, time);
        const isSelected = item.id === selected;
        if (!on && !isSelected) return null;
        const style: CSSProperties = { left: `${item.x * 100}%`, top: `${item.y * 100}%`, opacity: isSelected ? Math.max(0.35, on ? alphaAt(item, time) : 0) : alphaAt(item, time), pointerEvents: "auto" };
        if (item.type === "text") {
          Object.assign(style, { fontSize: `${item.size * 100}cqh`, color: item.color, fontWeight: item.bold ? 700 : 400, WebkitTextStroke: item.outline ? `${item.size * 12}cqh #000` : undefined });
        } else Object.assign(style, { width: `${item.size * 100}cqw` });
        return (
          <div key={item.id} className={`ov-item ${item.type} ${isSelected ? "sel" : ""}`} style={style} onPointerDown={drag(item)} title={isSelected ? "끌어서 옮기기" : "눌러서 고르기"}>
            {item.type === "text" ? item.text : item.image && <img src={mediaUrl(projectId, item.image)} alt="" draggable={false} />}
          </div>
        );
      })}
    </div>
  );
}
