import { useEffect, useState } from "react";
import { mediaUrl } from "../api";
import { getVersions } from "../sections/mediaJobs";

/** Pop-up that shows every version of a picture (v1 = the original, later ones = enlarged / made again) to choose one from. */
export default function VersionChooser({ projectId, path, onChoose, onClose }: { projectId: string; path: string; onChoose: (file: string, label: string) => void; onClose: () => void }) {
  const [list, setList] = useState<{ id: string; file: string; createdAt: number }[]>([]);
  useEffect(() => {
    getVersions(projectId, path)
      .then((entry) => setList(entry.versions))
      .catch(() => undefined);
  }, [projectId, path]);
  return (
    <div className="backdrop" style={{ zIndex: 70 }} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal" style={{ width: "min(900px, 100%)" }} role="dialog" aria-modal="true" aria-label="버전 고르기">
        <div className="modal-head">
          <h2>버전 고르기</h2>
        </div>
        <div className="modal-body">
          <p className="muted">이 그림에는 여러 버전(확대한 것 등)이 있습니다. 비교할 것을 고르세요.</p>
          <div className="version-grid">
            {list.map((version) => (
              <article key={version.id} className="version-card">
                <div className="version-media">
                  <img src={mediaUrl(projectId, version.file, version.createdAt)} alt={version.id} loading="lazy" />
                </div>
                <button className="btn primary" type="button" onClick={() => onChoose(version.file, version.id)}>
                  {version.id.toUpperCase()} 고르기
                </button>
              </article>
            ))}
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn" type="button" onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
