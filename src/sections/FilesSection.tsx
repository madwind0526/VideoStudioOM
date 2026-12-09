import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { AudioSection, ImagesSection, VideosSection } from "./MediaSections";
import type { SectionProps } from "./types";

/** The project's working files (pictures, sounds, clips) as three parts that fold: all open at first, a part can be hidden. */
export default function FilesSection(props: SectionProps) {
  const [open, setOpen] = useState({ images: true, audio: true, videos: true });
  const media = props.detail?.media;
  const parts = [
    { id: "images" as const, label: "이미지", count: media?.images.length ?? 0, body: <ImagesSection {...props} /> },
    { id: "audio" as const, label: "오디오", count: media?.audio.length ?? 0, body: <AudioSection {...props} /> },
    { id: "videos" as const, label: "동영상", count: (media?.videos ?? []).filter((file) => file.path.startsWith("assets/video/")).length, body: <VideosSection {...props} /> },
  ];
  return (
    <div className="files">
      {parts.map((part) => (
        <section className="files-part" key={part.id}>
          <button type="button" className="files-head" aria-expanded={open[part.id]} onClick={() => setOpen({ ...open, [part.id]: !open[part.id] })}>
            {open[part.id] ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            <b>{part.label}</b>
            <span className="count">{part.count}</span>
          </button>
          {open[part.id] && part.body}
        </section>
      ))}
    </div>
  );
}
