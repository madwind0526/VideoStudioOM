import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { IMAGE_MODELS, modelsFor, SAMPLING_FIELDS } from "../../shared/imageModels.mjs";
import { api, ApiError } from "../api";
import { ascending } from "../sortOptions";
import type { SceneLora } from "../sections/mediaJobs";
import LoraPicker from "./LoraPicker";
import { loadStyles, STYLES_CHANGED, type SavedStyle, type StyleKind } from "./StyleBar";

type Values = Record<string, number | string>;
type Model = (typeof IMAGE_MODELS)[number];

const KIND_LABEL: Record<StyleKind, string> = { t2i: "이미지 생성", i2i: "이미지 편집", r2i: "참조 후 재생성" };

/** Which image menu made a picture, from what its record keeps (edited pictures, then pictures made from references; anything else was drawn from text). */
export function kindOfRecord(record: Record<string, unknown> | null | undefined): StyleKind {
  if (!record) return "t2i";
  if (record.editFrom) return "i2i";
  if (record.editRefs || record.controlFrom || record.sheetFrom) return "r2i";
  return "t2i";
}

/**
 * "스타일 추가하기": shows what the record of a picture knows about how it was made (model, "고급" values, the seed it really used, LoRAs),
 * lets those be changed, and keeps them under a name. The picture's size, upscale and prompt are not part of a style.
 */
export default function StyleDialog({ record: given, thumb, editing, onClose, notify }: { record?: Record<string, unknown> | null; thumb?: string; editing?: SavedStyle; onClose: () => void; notify: (text: string) => void }) {
  // Changing a saved style starts from what it holds, shown the way a picture's record would be.
  const record = editing ? ({ imageModel: editing.settings.model, sampling: Object.fromEntries(Object.entries(editing.settings.values).filter(([key]) => key !== "seed")), ...(typeof editing.settings.values.seed === "number" ? { seed: editing.settings.values.seed } : {}), loras: editing.settings.loras ?? [], stylePrompt: editing.settings.prompt ?? "" } as Record<string, unknown>) : given;
  const kind = editing?.settings.kind ?? kindOfRecord(record);
  const models = modelsFor(kind) as unknown as Model[];
  const recorded = typeof record?.imageModel === "string" ? record.imageModel : "";
  const [modelId, setModelId] = useState(models.some((item) => item.id === recorded) ? recorded : models[0]?.id ?? "");
  const [values, setValues] = useState<Values>(() => ({ ...(record?.sampling && typeof record.sampling === "object" ? (record.sampling as Values) : {}), ...(typeof record?.seed === "number" ? { seed: record.seed } : {}) }));
  const [loras, setLoras] = useState<SceneLora[]>(() => (Array.isArray(record?.loras) ? (record.loras as SceneLora[]) : []));
  const [name, setName] = useState(editing?.name ?? "");
  const [stylePrompt, setStylePrompt] = useState(() => (typeof record?.stylePrompt === "string" ? record.stylePrompt : ""));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const model = models.find((item) => item.id === modelId);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const defaults = (model?.defaults ?? {}) as Values;
  const set = (key: string, value: string) => {
    const next = { ...values };
    if (value === "") delete next[key];
    else next[key] = key === "sampler_name" || key === "scheduler" ? value : Number(value);
    setValues(next);
  };

  async function save() {
    const trimmed = name.trim();
    if (!trimmed) return setError("스타일 이름을 적어 주세요.");
    if (!model) return setError("모델을 고르세요.");
    setBusy(true);
    setError("");
    try {
      const styles = await loadStyles();
      const others = editing ? styles.filter((item) => item.id !== editing.id) : styles;
      const same = others.find((item) => item.name === trimmed);
      if (same && !window.confirm(`"${trimmed}" 스타일이 이미 있습니다. 덮어쓸까요?`)) return;
      // A style that is changed keeps what this screen does not show (size, upscale, count, template).
      const settings = { ...(editing?.settings ?? {}), kind, model: model.id, values, loras: loras.filter((lora) => lora.name.trim()), prompt: stylePrompt.trim() };
      const entry = { id: editing?.id ?? same?.id ?? "", name: trimmed, savedAt: Date.now(), settings };
      const next: SavedStyle[] = editing ? styles.map((item) => (item.id === editing.id ? entry : item)).filter((item) => item === entry || item !== same) : same ? styles.map((item) => (item === same ? entry : item)) : [...styles, entry];
      await api("PUT", "/api/images/styles", { styles: next });
      window.dispatchEvent(new Event(STYLES_CHANGED));
      notify(`"${trimmed}" 스타일을 저장했습니다.`);
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "스타일을 저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="backdrop" style={{ zIndex: 80 }} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal" style={{ width: "min(560px, 100%)" }} role="dialog" aria-modal="true" aria-label={editing ? "스타일 고치기" : "스타일 추가하기"}>
        <div className="modal-head">
          <h2>{editing ? "스타일 고치기" : "스타일 추가하기"}</h2>
          <button className="icon-btn" type="button" title="닫기" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
            {thumb && <img src={thumb} alt="" style={{ width: 88, height: 88, objectFit: "cover", borderRadius: 6, flex: "none" }} />}
            <span className="hint">{editing ? "저장된 설정입니다." : "이 그림에서 읽은 설정입니다."} 고쳐서 저장할 수 있습니다. {KIND_LABEL[kind]}의 모델 줄에서 고를 수 있는 스타일이 됩니다.</span>
          </div>
          <div className="fields" style={{ marginTop: 12 }}>
            <div className="field wide">
              <label htmlFor="style-name">스타일 이름</label>
              <input id="style-name" type="text" value={name} maxLength={40} autoFocus onChange={(event) => setName(event.target.value)} placeholder="예: 필름 느낌 인물" />
            </div>
            <div className="field wide">
              <label htmlFor="style-prompt">화풍 프롬프트</label>
              <textarea id="style-prompt" rows={3} value={stylePrompt} maxLength={1000} onChange={(event) => setStylePrompt(event.target.value)} placeholder="예: watercolor painting, translucent washes" />
            </div>
            <div className="field wide">
              <label htmlFor="style-model">
                모델 {!recorded && <span className="muted">(이 그림의 기록에 모델이 없어 첫 모델을 골라 두었습니다)</span>}
              </label>
              <select
                id="style-model"
                value={modelId}
                onChange={(event) => {
                  // The sampling values belong to a model; only the seed carries over to another one.
                  setModelId(event.target.value);
                  setValues(values.seed === undefined ? {} : { seed: values.seed });
                }}
              >
                {ascending(models, (item) => item.label).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            {model &&
              SAMPLING_FIELDS.filter((field) => model.fields.includes(field.key)).map((field) => (
                <div className="field" key={field.key}>
                  <label htmlFor={`style-${field.key}`}>
                    {field.label} <span className="muted">(기본 {String(defaults[field.key])})</span>
                  </label>
                  <input
                    id={`style-${field.key}`}
                    type={field.type === "int" || field.type === "float" ? "number" : "text"}
                    step={field.step}
                    placeholder={String(defaults[field.key])}
                    value={values[field.key] ?? ""}
                    onChange={(event) => set(field.key, event.target.value)}
                  />
                </div>
              ))}
            <div className="field">
              <label htmlFor="style-seed">
                시드 <span className="muted">{editing ? "(비우면 장마다 무작위)" : typeof record?.seed === "number" ? "(이 그림의 시드)" : "(이 그림에는 시드 기록이 없습니다)"}</span>
              </label>
              <input id="style-seed" type="number" min={0} step={1} placeholder="무작위" value={values.seed ?? ""} onChange={(event) => set("seed", event.target.value === "" ? "" : String(Math.floor(Math.abs(Number(event.target.value)))))} />
            </div>
            <div className="field wide">
              <label>LoRA</label>
              <LoraPicker value={loras} onChange={setLoras} />
            </div>
          </div>
          {error && <span className="error">{error}</span>}
        </div>
        <div className="modal-foot">
          <button className="btn" type="button" onClick={onClose}>
            취소
          </button>
          <button className="btn primary" type="button" disabled={busy} onClick={() => void save()}>
            저장
          </button>
        </div>
      </div>
    </div>
  );
}
