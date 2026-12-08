import { useEffect, useState } from "react";
import { api } from "./api";

export interface TrashItem {
  id: string;
  kind: "image" | "video" | "audio" | "file" | "project";
  /** Where it was ("project · assets/images/a.png"). */
  label: string;
  name: string;
  originalPath: string;
  deletedAt: number;
  size: number | null;
}

const EVENT = "vsom-trash";

/** Tells the screens that the trash changed (something was sent to it, restored or erased): the badge and the shelves read again. */
export const notifyTrash = () => window.dispatchEvent(new Event(EVENT));

/** Runs `callback` whenever the trash changed. */
export function useTrashChanged(callback: () => void) {
  useEffect(() => {
    window.addEventListener(EVENT, callback);
    return () => window.removeEventListener(EVENT, callback);
  }, [callback]);
}

/** How many things are in the trash (read at start, after every change and when the window gets the focus again). */
export function useTrashCount(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const read = () => api<{ count: number }>("GET", "/api/trash").then((data) => setCount(data.count)).catch(() => undefined);
    read();
    window.addEventListener(EVENT, read);
    window.addEventListener("focus", read);
    return () => {
      window.removeEventListener(EVENT, read);
      window.removeEventListener("focus", read);
    };
  }, []);
  return count;
}
