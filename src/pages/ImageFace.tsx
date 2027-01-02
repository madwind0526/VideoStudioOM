import { Sparkles, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ApiError, type MediaFile } from "../api";
import ImageSlot from "../components/ImageSlot";
import type { Favorites, SortOrder } from "../components/LibraryBrowser";
import { loraFields } from "../components/LoraPicker";
import { samplingInputs, useModelChoice } from "../components/ModelPicker";
import StylePresetDialog, { type StylePreset } from "../components/StylePresetDialog";
import { startItems, stamp, withUpscale, type MakeItem, type SceneLora, type UpscaleHow } from "../sections/mediaJobs";
import type { SectionProps } from "../sections/types";

const PARTS = [
  { kind: "expression", label: "감정·표정" },
  { kind: "hair", label: "머리 모양" },
  { kind: "color", label: "머리 색" },
] as const;
type Part = (typeof PARTS)[number]["kind"];

/** The edit instruction of the chosen parts: only what was picked is changed. */
function instruction(picked: Partial<Record<Part, StylePreset>>, person: string): string {
  const changes = [
    picked.hair && `change the hairstyle of ${person} to ${picked.hair.prompt}`,
    picked.color && `change the hair colour of ${person} to ${picked.color.prompt}`,
    picked.expression && `change the facial expression of ${person} to ${picked.expression.prompt}`,
  ].filter(Boolean) as string[];
  if (changes.length === 0) return "";
  const text = changes.join(", and ");
  return `${text[0].toUpperCase()}${text.slice(1)}. Keep the face identity, clothes, pose, background and lighting the same.`;
}

/** One picture, and what to change on the person in it: expression, hairstyle, hair colour. */
export default function ImageFace({ props, images, loras, upscale, count, options, favorites, order, onOrder }: { props: SectionProps; images: MediaFile[]; loras: SceneLora[]; upscale: UpscaleHow | null; count: string; options: ReactNode; favorites: Favorites; order: SortOrder; onOrder: (order: SortOrder) => void }) {
  const { project, jobs, notify, onJobsChanged } = props;
  const model = useModelChoice("i2i", undefined, { notify });
  const [sources, setSources] = useState<string[]>([]);
  const [picked, setPicked] = useState<Partial<Record<Part, StylePreset>>>({});
  const [choosing, setChoosing] = useState<(typeof PARTS)[number] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = jobs.current !== null;
  const text = instruction(picked, model.naming === "tokens" ? "the person in <image1>" : "the person in the picture");

  async function make() {
    setError("");
    const number = Number(count);
    if (!Number.isInteger(number) || number < 1 || number > 24) return setError("장수는 1~24 사이로 입력하세요.");
    const id = stamp();
    const label = PARTS.map((part) => picked[part.kind]?.name).filter(Boolean).join(" · ");
    const extra = loraFields(loras).recipe;
    const items: MakeItem[] = Array.from({ length: number }, (_, index) => ({
      tool: model.tool,
      label,
      record: { kind: "image", prompt: text, idea: label, editFrom: sources, imageModel: model.id, ...extra, ...(Object.keys(model.sampling).length ? { sampling: model.sampling } : {}) },
      inputs: { prompt: text, reference_image_path: sources[0], reference_image_paths: [], ...(extra.loras ? { loras: extra.loras } : {}), ...samplingInputs(model, index), output_path: `assets/images/face-${id}-${String(index + 1).padStart(2, "0")}.png` },
    }));
    setBusy(true);
    try {
      await startItems(project.id, withUpscale(items, upscale));
      notify(`${number}장을 차례로 만듭니다.`);
      onJobsChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "작업을 시작하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="gen-card">
      <h3>표정·머리 바꾸기</h3>
      <span className="hint">인물 그림 한 장을 고르고 바꿀 것만 고릅니다. 고르지 않은 것은 그대로 둡니다. 결과는 원래 그림과 같은 크기입니다.</span>
      {model.picker}
      <ImageSlot props={props} images={images} favorites={favorites} order={order} onOrder={onOrder} label="1. 그림 고르기" value={sources} max={1} onChange={setSources} />
      <div className="fields" style={{ marginTop: 14 }}>
        {PARTS.map((part) => (
          <div className="field wide" key={part.kind}>
            <label>{part.label}</label>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn" type="button" style={{ flex: 1, justifyContent: "flex-start" }} onClick={() => setChoosing(part)}>
                {picked[part.kind]?.name ?? "그대로"}
              </button>
              <button className="icon-btn" type="button" title="그대로 두기" aria-label={`${part.label} 그대로 두기`} disabled={!picked[part.kind]} onClick={() => setPicked({ ...picked, [part.kind]: undefined })}>
                <X size={16} />
              </button>
            </div>
          </div>
        ))}
      </div>
      {text && <p className="hint">모델에 보내는 지시문: {text}</p>}
      {error && <p className="error" style={{ marginTop: 10 }}>{error}</p>}
      {options}
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn primary" type="button" disabled={busy || running || sources.length === 0 || !text} onClick={() => void make()} title={running ? "다른 작업이 끝난 뒤에 시작할 수 있습니다." : undefined}>
          <Sparkles size={16} /> {running ? "다른 작업 진행 중" : "만들기"}
        </button>
      </div>
      {choosing && (
        <StylePresetDialog
          title={`${choosing.label} 고르기`}
          set="edit"
          kind={choosing.kind}
          onPick={(preset) => {
            setPicked({ ...picked, [choosing.kind]: preset });
            setChoosing(null);
          }}
          onClose={() => setChoosing(null)}
        />
      )}
    </section>
  );
}
