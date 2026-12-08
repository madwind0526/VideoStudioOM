import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** The step function of a lightbox over a list of paths (wraps around); undefined when there is nothing to step to. */
export const stepIn = (paths: string[], current: string, set: (path: string) => void) =>
  paths.length > 1 && paths.includes(current) ? (delta: -1 | 1) => set(paths[(paths.indexOf(current) + delta + paths.length) % paths.length]) : undefined;

/** A full-size image over the page: wheel zooms, drag moves it, < > (or the arrow keys) show the previous / next one, Escape or a click beside the image closes. */
export default function Lightbox({ src, alt, onClose, onStep }: { src: string; alt: string; onClose: () => void; onStep?: (delta: -1 | 1) => void }) {
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  useEffect(() => setView({ scale: 1, x: 0, y: 0 }), [src]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowLeft") onStep?.(-1);
      else if (event.key === "ArrowRight") onStep?.(1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, onStep]);

  // Not a React onWheel: that one is passive and could not stop the page from scrolling.
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      // Zoom around the pointer: the point under it stays under it.
      const px = event.clientX - rect.left - rect.width / 2;
      const py = event.clientY - rect.top - rect.height / 2;
      setView((now) => {
        const scale = Math.min(12, Math.max(1, now.scale * (event.deltaY < 0 ? 1.15 : 1 / 1.15)));
        if (scale === 1) return { scale: 1, x: 0, y: 0 };
        const ratio = scale / now.scale;
        return { scale, x: px - (px - now.x) * ratio, y: py - (py - now.y) * ratio };
      });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div
      ref={box}
      className="lightbox"
      role="dialog"
      aria-label="이미지 크게 보기"
      onClick={(event) => {
        if (drag.current?.moved) return;
        if (event.target === event.currentTarget) onClose();
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (!start || event.buttons === 0) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) start.moved = true;
        drag.current = { ...start, x: event.clientX, y: event.clientY };
        setView((now) => (now.scale > 1 ? { ...now, x: now.x + dx, y: now.y + dy } : now));
      }}
      onPointerUp={() => setTimeout(() => (drag.current = null))}
    >
      <img
        src={src}
        alt={alt}
        draggable={false}
        onPointerDown={(event) => (drag.current = { x: event.clientX, y: event.clientY, moved: false })}
        onDoubleClick={() => setView({ scale: 1, x: 0, y: 0 })}
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, cursor: view.scale > 1 ? "grab" : "default" }}
      />
      {onStep && (
        <>
          <button className="lightbox-step prev" type="button" aria-label="이전 그림" title="이전 그림 (←)" onClick={() => onStep(-1)}>
            <ChevronLeft size={28} />
          </button>
          <button className="lightbox-step next" type="button" aria-label="다음 그림" title="다음 그림 (→)" onClick={() => onStep(1)}>
            <ChevronRight size={28} />
          </button>
        </>
      )}
    </div>
  );
}
