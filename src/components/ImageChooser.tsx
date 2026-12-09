import { X } from "lucide-react";
import { useEffect } from "react";
import { mediaUrl, type MediaFile } from "../api";

interface Props {
  projectId: string;
  title: string;
  /** The project's pictures to choose from (paths in `hide` are left out). */
  images: MediaFile[];
  hide?: string[];
  onPick: (path: string) => void;
  onClose: () => void;
}

/** A pop-up with the project's pictures as thumbnails; one click chooses a picture. */
export default function ImageChooser({ projectId, title, images, hide = [], onPick, onClose }: Props) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const shown = images.filter((image) => !hide.includes(image.path));
  return (
    <div className="backdrop" style={{ zIndex: 60 }} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal" style={{ width: "min(760px, 100%)" }} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" type="button" title="닫기" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          {shown.length === 0 ? (
            <p className="muted">고를 수 있는 이미지가 없습니다.</p>
          ) : (
            <div className="image-chooser">
              {shown.map((image) => (
                <button key={image.path} type="button" title={image.path.replace("assets/images/", "")} onClick={() => onPick(image.path)}>
                  <img src={mediaUrl(projectId, image.path, image.mtimeMs)} alt={image.path} loading="lazy" />
                  <span>{image.path.replace("assets/images/", "")}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
