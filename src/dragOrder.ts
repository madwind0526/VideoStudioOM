import { useState, type CSSProperties, type DragEvent } from "react";

/** Drag and drop to put a list in another order: call it with the list, spread `item(index)` on every row. */
export function useDragOrder<T>(list: T[], onChange: (next: T[]) => void) {
  const [from, setFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const reset = () => {
    setFrom(null);
    setOver(null);
  };
  return (index: number) => ({
    draggable: list.length > 1,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", String(index));
      setFrom(index);
    },
    onDragOver: (event: DragEvent) => {
      if (from === null) return;
      event.preventDefault();
      setOver(index);
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      if (from !== null && from !== index) {
        const next = [...list];
        const [moved] = next.splice(from, 1);
        next.splice(index, 0, moved);
        onChange(next);
      }
      reset();
    },
    onDragEnd: reset,
    style: (over === index && from !== null && from !== index ? { outline: "2px dashed var(--accent, #7c6af7)", outlineOffset: 2 } : list.length > 1 ? { cursor: "grab" } : undefined) as CSSProperties | undefined,
  });
}
