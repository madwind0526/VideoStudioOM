import { Minus, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export interface Slide {
  /** What the page calls the picture when it deletes it (a path). */
  id: string;
  url: string;
}

/**
 * Full screen slide show of pictures: the next one comes after `seconds` (3 to start, + and - change it, never below 1).
 * Space, → and > show the next picture at once, ← and < the one before; Esc or the X stops. Del sends the shown picture to the trash
 * (`onDelete` does that) and the show goes on without it.
 */
export default function Slideshow({ slides, onDelete, onClose }: { slides: Slide[]; onDelete?: (id: string) => Promise<unknown>; onClose: () => void }) {
  // The list is kept here, so deleted pictures leave it at once whatever the page does meanwhile.
  const [list, setList] = useState(slides);
  const [index, setIndex] = useState(0);
  const [seconds, setSeconds] = useState(3);
  const [note, setNote] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const deleting = useRef(false);
  const count = list.length;
  const latest = useRef({ index, list });
  latest.current = { index, list };
  const step = (by: number) => setIndex((current) => (count === 0 ? 0 : (current + by + count) % count));

  // The picture changes after `seconds`; any change (also by key) starts the wait again.
  useEffect(() => {
    if (count < 2) return;
    const timer = window.setTimeout(() => step(1), seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [index, seconds, count]);

  // The next picture is loaded in advance so the change does not flicker.
  useEffect(() => {
    if (count > 1) new Image().src = list[(index + 1) % count].url;
  }, [index, list, count]);

  useEffect(() => {
    const trashShown = () => {
      const { index: at, list: current } = latest.current;
      const shown = current[at];
      if (!onDelete || !shown || deleting.current) return;
      deleting.current = true;
      onDelete(shown.id)
        .then(() => {
          setList((all) => all.filter((slide) => slide.id !== shown.id));
          setIndex((now) => Math.max(0, Math.min(now, current.length - 2)));
          setNote("휴지통으로 보냈습니다");
          window.setTimeout(() => setNote(""), 1800);
          if (current.length <= 1) onClose();
        })
        .catch(() => setNote("지우지 못했습니다"))
        .finally(() => {
          deleting.current = false;
        });
    };
    const onKey = (event: KeyboardEvent) => {
      const key = event.key;
      if (key === "Escape") onClose();
      else if (key === "Delete") trashShown();
      else if (key === " " || key === "ArrowRight" || key === ">" || key === ".") step(1);
      else if (key === "ArrowLeft" || key === "<" || key === ",") step(-1);
      else if (key === "+" || key === "=") setSeconds((value) => value + 1);
      else if (key === "-" || key === "_") setSeconds((value) => Math.max(1, value - 1));
      else return;
      event.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [count, onClose, onDelete]);

  // Real full screen when the browser allows it; leaving it (Esc) stops the show too.
  useEffect(() => {
    const element = root.current;
    void element?.requestFullscreen?.().catch(() => undefined);
    const onChange = () => {
      if (!document.fullscreenElement) onClose();
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [onClose]);

  return (
    <div className="slideshow" ref={root} role="dialog" aria-modal="true" aria-label="슬라이드 쇼">
      {list[index] && <img src={list[index].url} alt="" />}
      <button className="slideshow-close" type="button" title="닫기 (Esc)" aria-label="닫기" onClick={onClose}>
        <X size={22} />
      </button>
      {note && <div className="slideshow-note">{note}</div>}
      <div className="slideshow-bar">
        <button type="button" title="간격 줄이기 (-)" aria-label="간격 줄이기" disabled={seconds <= 1} onClick={() => setSeconds((value) => Math.max(1, value - 1))}>
          <Minus size={16} />
        </button>
        <span>{seconds}초</span>
        <button type="button" title="간격 늘리기 (+)" aria-label="간격 늘리기" onClick={() => setSeconds((value) => value + 1)}>
          <Plus size={16} />
        </button>
        <span className="slideshow-count">
          {Math.min(index + 1, count)} / {count}
        </span>
        {onDelete && <span className="slideshow-count">Del: 휴지통</span>}
      </div>
    </div>
  );
}
