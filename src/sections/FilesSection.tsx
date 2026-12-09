import { useState } from "react";
import { AudioSection, ImagesSection, VideosSection } from "./MediaSections";
import { FoldContext } from "./fold";
import type { SectionProps } from "./types";

/** The project's working files (pictures, sounds, clips) as three parts that fold: all open at first, a part folds from the button at its title. */
export default function FilesSection(props: SectionProps) {
  const [folded, setFolded] = useState({ images: false, audio: false, videos: false });
  const parts = [
    { id: "images" as const, body: <ImagesSection {...props} /> },
    { id: "audio" as const, body: <AudioSection {...props} /> },
    { id: "videos" as const, body: <VideosSection {...props} /> },
  ];
  return (
    <div className="files">
      {parts.map((part) => (
        <section className={`files-part ${folded[part.id] ? "folded" : ""}`} key={part.id}>
          <FoldContext.Provider value={{ folded: folded[part.id], toggle: () => setFolded({ ...folded, [part.id]: !folded[part.id] }) }}>{part.body}</FoldContext.Provider>
        </section>
      ))}
    </div>
  );
}
