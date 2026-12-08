import { Wand2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface Props {
  title: string;
  /** The scene text, used as the input prompt while none is written. */
  scene: string;
  /** The input prompt the user wrote ("" while there is none). */
  idea: string;
  /** The final prompt the prompt maker wrote from it for the video model ("" while there is none). */
  prompt: string;
  /** The input prompt was changed after the final prompt was written. */
  stale: boolean;
  /** A line under the final prompt (e.g. the sentence that is always added). */
  note?: string;
  /** The names the prompt can use for the inputs of this clip (<Picture 1> ...), with what each one is. */
  tags: { tag: string; label: string; name: string; src: string | null }[];
  /** The prompt maker is working. */
  busy: boolean;
  onSaveIdea: (idea: string) => void;
  onWrite: (idea: string) => void;
  onClose: () => void;
}

/**
 * Pop-up of the prompt of one clip: the input prompt (the only thing edited here) above the final prompt that the prompt maker
 * (LLM, with the guide of the video model) wrote from it. "프롬프트 만들기" saves the input and writes the final prompt again.
 */
export default function ClipPromptDialog({ title, scene, idea, prompt, stale, note, tags, busy, onSaveIdea, onWrite, onClose }: Props) {
  const [text, setText] = useState(idea || scene);
  useEffect(() => setText(idea || scene), [idea, scene]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const box = useRef<HTMLTextAreaElement>(null);
  /** Puts a name like <Picture 1> into the input prompt where the cursor is. */
  const insert = (tag: string) => {
    const el = box.current;
    const at = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? at;
    setText(`${text.slice(0, at)}${tag}${text.slice(end)}`);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + tag.length, at + tag.length);
    });
  };
  const changed = text.trim() !== (idea || scene).trim();

  return (
    <div className="backdrop" style={{ zIndex: 60 }} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal" style={{ width: "min(680px, 100%)" }} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" type="button" title="닫기" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <label className="ed-plabel" htmlFor="clip-idea">
            입력 프롬프트 <span className="muted">(여기만 고칩니다)</span>
          </label>
          {tags.length > 0 && (
            <ul className="ed-tags" aria-label="프롬프트에서 쓸 이름">
              {tags.map((item) => (
                <li key={item.tag}>
                  <button type="button" title={`${item.tag}를 프롬프트에 넣기`} onClick={() => insert(item.tag)}>
                    {item.src ? <img src={item.src} alt="" /> : <span className="ed-empty" />}
                    <code>{item.tag}</code>
                    <span>{item.name ? `${item.label} · ${item.name}` : item.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <textarea id="clip-idea" ref={box} rows={5} value={text} onChange={(e) => setText(e.target.value)} style={{ width: "100%" }} />
          <div className="ed-plabel">
            최종 프롬프트 <span className="muted">(프롬프트 가이드에 따라 LLM이 영상 모델용으로 만든 글, 직접 고치지 않습니다)</span>
            {stale && <span className="chip warn">입력이 바뀌어 다시 만들어야 합니다</span>}
          </div>
          <textarea rows={9} value={prompt} readOnly placeholder="아직 만들지 않았습니다. 영상을 만들 때 자동으로 만들거나, 아래 버튼으로 지금 만들 수 있습니다." style={{ width: "100%" }} />
          {note && <p className="hint">{note}</p>}
        </div>
        <div className="modal-foot">
          <button className="btn" type="button" disabled={busy || !changed} onClick={() => onSaveIdea(text.trim() === scene.trim() ? "" : text.trim())}>
            입력만 저장
          </button>
          <button
            className="btn primary"
            type="button"
            disabled={busy}
            onClick={() => {
              onSaveIdea(text.trim() === scene.trim() ? "" : text.trim());
              onWrite(text);
            }}
          >
            <Wand2 size={15} /> {busy ? "만드는 중..." : "저장하고 프롬프트 만들기"}
          </button>
        </div>
      </div>
    </div>
  );
}
