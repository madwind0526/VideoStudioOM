import { X } from "lucide-react";
import { useEffect } from "react";
import { CAMERAS } from "../sections/sceneJobs";

interface Props {
  title: string;
  /** The id of the camera movement chosen for the clip (see CAMERAS), or undefined. */
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  onClose: () => void;
}

/** Pop-up to choose the camera movement of one clip; its English phrase is added to the clip prompt when the video is made. */
export default function CameraDialog({ title, value, onChange, onClose }: Props) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const chosen = CAMERAS.find((entry) => entry.id === value);

  return (
    <div className="backdrop" style={{ zIndex: 60 }} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal" style={{ width: "min(460px, 100%)" }} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" type="button" title="닫기" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div className="ed-cams">
            {CAMERAS.map((entry) => (
              <button key={entry.id} type="button" className={`chip-btn ${value === entry.id ? "on" : ""}`} title={entry.phrase} onClick={() => onChange(value === entry.id ? undefined : entry.id)}>
                {entry.label}
              </button>
            ))}
          </div>
          <p className="hint">{chosen ? `영상을 만들 때 프롬프트에 "${chosen.phrase}"가 들어갑니다. 한 번 더 누르면 해제됩니다.` : "고른 움직임은 다음에 영상을 만들 때 프롬프트에 들어갑니다."}</p>
        </div>
      </div>
    </div>
  );
}
