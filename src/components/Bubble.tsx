import { useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";

/**
 * A speech bubble that follows the mouse over an element: `bind(text)` gives the props to spread on the element, `bubble` is rendered once.
 * It floats above everything (fixed position), so a block of the timeline that cuts off its content does not cut it off.
 */
export function useBubble() {
  const [tip, setTip] = useState<{ text: ReactNode; x: number; y: number } | null>(null);
  const bind = (text: ReactNode) => ({
    // An empty title keeps the browser's own tip of an outer element away.
    title: "",
    onMouseEnter: (event: ReactMouseEvent<HTMLElement>) => {
      const box = event.currentTarget.getBoundingClientRect();
      setTip({ text, x: box.left + box.width / 2, y: box.top });
    },
    onMouseLeave: () => setTip(null),
  });
  const bubble = tip && (
    <div className="bubble" style={{ left: tip.x, top: tip.y }} role="tooltip">
      {tip.text}
    </div>
  );
  return { bind, bubble };
}
