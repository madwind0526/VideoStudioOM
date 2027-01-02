import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api";

export interface StylePreset {
  id: string;
  category: string;
  name: string;
  /** In the "edit" set: "expression", "hair" or "color". */
  kind?: string;
  prompt: string;
  /** Time of the thumbnail file (0: none yet). */
  thumb: number;
}

/** Presets (art styles, lighting, camera shots, or one kind of the "edit" set) as pictures, one category at a time; without pictures as plain buttons. */
export default function StylePresetDialog({ title = "화풍 고르기", set, kind, onPick, onClose }: { title?: string; set?: "light" | "camera" | "edit"; kind?: string; onPick: (preset: StylePreset) => void; onClose: () => void }) {
  const query = set ? `set=${set}&` : "";
  const [presets, setPresets] = useState<StylePreset[] | null>(null);
  const [category, setCategory] = useState("");

  useEffect(() => {
    api<{ presets: StylePreset[] }>("GET", `/api/images/style-presets?${query}`)
      .then((data) => setPresets(data.presets.filter((item) => !kind || item.kind === kind)))
      .catch(() => setPresets([]));
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, query, kind]);

  const categories = [...new Set((presets ?? []).map((item) => item.category))];
  const shown = category || categories[0];

  return (
    <div className="backdrop" style={{ zIndex: 60 }} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal" style={{ width: "min(900px, 100%)" }} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" type="button" title="닫기" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          {!presets && <p className="muted">읽는 중입니다...</p>}
          {presets?.length === 0 && <p className="muted">프리셋이 없습니다(data/prompts 폴더).</p>}
          <div className="sp-tabs" role="tablist">
            {categories.map((name) => (
              <button key={name} type="button" role="tab" aria-selected={name === shown} className={`cam-level ${name === shown ? "on" : ""}`} onClick={() => setCategory(name)}>
                {name}
              </button>
            ))}
          </div>
          <div className="sp-grid">
            {(presets ?? [])
              .filter((item) => item.category === shown)
              .map((item) => (
                <button key={item.id} type="button" className="sp-item" title={item.prompt} onClick={() => onPick(item)}>
                  {item.thumb ? <img src={`/api/images/style-presets/thumb?${query}id=${item.id}&v=${item.thumb}`} alt="" loading="lazy" /> : null}
                  <span>{item.name}</span>
                </button>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
