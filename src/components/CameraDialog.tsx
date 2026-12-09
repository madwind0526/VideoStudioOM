import { BookmarkPlus, BookMarked, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { CameraIcon } from "../sections/cameraIcons";
import type { CameraSetting } from "../sections/mediaJobs";
import { BUILTIN_CAMERA_PRESETS, CAMERAS, CAMERA_LEVELS, cameraPhrase } from "../sections/sceneJobs";
import { useBubble } from "./Bubble";

export interface CameraPreset {
  id: string;
  name: string;
  setting: CameraSetting;
}

interface Props {
  title: string;
  /** The camera choices of the clip (movement, speed, amount, lens). */
  value: CameraSetting;
  onChange: (patch: CameraSetting) => void;
  /** The presets this project saved (the built-in ones are always listed first). */
  presets: CameraPreset[];
  onSavePreset: (name: string, setting: CameraSetting) => void;
  onDeletePreset: (id: string) => void;
  onClose: () => void;
}

const CLEARED: CameraSetting = { camera: undefined, cameraSpeed: undefined, cameraAmount: undefined, cameraLens: undefined };

/**
 * Pop-up to choose the camera of one clip: the movement as icons, then speed, amount and lens as three buttons each (one of them),
 * and presets (a movement with its speed, amount and lens under a name) from the bookmark icon. Its English phrase is added to the
 * clip prompt when the video is made.
 */
export default function CameraDialog({ title, value, onChange, presets, onSavePreset, onDeletePreset, onClose }: Props) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const [listing, setListing] = useState(false);
  const [name, setName] = useState("");
  const { bind, bubble } = useBubble();
  const phrase = cameraPhrase(value);
  const any = Boolean(value.camera || value.cameraSpeed || value.cameraAmount || value.cameraLens);

  /** One of three buttons ("normal" is the same as nothing chosen). */
  const levels = (level: keyof typeof CAMERA_LEVELS) => {
    const spec = CAMERA_LEVELS[level];
    const current = value[spec.key] ?? "normal";
    return (
      <div className="cam-levels" key={level}>
        <span>{spec.label}</span>
        {spec.options.map((option) => (
          <button key={option.id} type="button" className={`cam-level ${current === option.id ? "on" : ""}`} aria-pressed={current === option.id} onClick={() => onChange({ [spec.key]: option.id === "normal" ? undefined : option.id })}>
            {option.label}
          </button>
        ))}
      </div>
    );
  };

  const presetRow = (preset: CameraPreset, removable: boolean) => (
    <li key={preset.id}>
      <button type="button" onClick={() => { onChange({ ...CLEARED, ...preset.setting }); setListing(false); }}>
        <b>{preset.name}</b>
        <span>{cameraPhrase(preset.setting)}</span>
      </button>
      {removable && (
        <button type="button" className="icon-btn" title="프리셋 지우기" aria-label={`${preset.name} 지우기`} onClick={() => onDeletePreset(preset.id)}>
          <Trash2 size={14} />
        </button>
      )}
    </li>
  );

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
          <div className="ed-cams icons">
            {CAMERAS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`cam-btn ${value.camera === entry.id ? "on" : ""}`}
                aria-label={entry.label}
                aria-pressed={value.camera === entry.id}
                {...bind(
                  <>
                    <b>{entry.label}</b>
                    <span>{entry.phrase}</span>
                  </>,
                )}
                onClick={() => onChange({ camera: value.camera === entry.id ? undefined : entry.id })}
              >
                <CameraIcon id={entry.id} size={20} />
              </button>
            ))}
            <button type="button" className={`cam-btn ${listing ? "on" : ""}`} aria-label="프리셋" aria-pressed={listing} {...bind(<b>프리셋 목록</b>)} onClick={() => setListing(!listing)}>
              <BookMarked size={20} aria-hidden />
            </button>
          </div>

          {listing && (
            <ul className="cam-presets" aria-label="카메라 프리셋">
              {BUILTIN_CAMERA_PRESETS.map((preset) => presetRow(preset, false))}
              {presets.map((preset) => presetRow(preset, true))}
            </ul>
          )}

          {(["lens", "speed", "amount"] as const).map(levels)}

          <p className="hint">{phrase ? `영상을 만들 때 프롬프트에 "${phrase}"가 들어갑니다. 아이콘을 한 번 더 누르면 해제됩니다.` : "고른 카메라는 다음에 영상을 만들 때 프롬프트에 들어갑니다."}</p>

          <form
            className="cam-save"
            onSubmit={(event) => {
              event.preventDefault();
              if (!name.trim() || !any) return;
              onSavePreset(name.trim(), { camera: value.camera, cameraSpeed: value.cameraSpeed, cameraAmount: value.cameraAmount, cameraLens: value.cameraLens });
              setName("");
            }}
          >
            <input type="text" value={name} maxLength={30} placeholder="프리셋 이름" aria-label="프리셋 이름" onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="btn" disabled={!name.trim() || !any} title="지금 고른 카메라를 프리셋으로 저장합니다.">
              <BookmarkPlus size={14} /> 프리셋으로 저장
            </button>
          </form>
        </div>
      </div>
      {bubble}
    </div>
  );
}
