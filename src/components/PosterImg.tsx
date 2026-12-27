import { useEffect, useState } from "react";

import { posterUrl } from "../api";

/**
 * The first scene of a video file. A video that is still being written (a reference clip just cut) has no picture yet; the browser keeps
 * that failure, so the picture is asked for again a few times, a little later each time.
 */
export default function PosterImg({ projectId, path, alt }: { projectId: string; path: string; alt: string }) {
  const [tries, setTries] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setTries(0);
    setFailed(false);
  }, [projectId, path]);
  useEffect(() => {
    if (!failed || tries >= 4) return;
    const timer = window.setTimeout(() => {
      setTries((now) => now + 1);
      setFailed(false);
    }, 1500 * (tries + 1));
    return () => window.clearTimeout(timer);
  }, [failed, tries]);
  return <img src={`${posterUrl(projectId, path)}${tries ? `&retry=${tries}` : ""}`} alt={alt} loading="lazy" onError={() => setFailed(true)} />;
}
