import { RotateCcw, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { api, ApiError, mediaUrl, type MediaFile } from "../api";
import { BODY_TYPES, EMPTY_DESIGN, LAYOUTS, MIN_AGE, PRESETS, designProblem, designPrompt, type Design } from "../../shared/characterSheet.mjs";
import { startItems, stamp, type MakeItem } from "../sections/mediaJobs";
import type { SectionProps } from "../sections/types";
import ImageSlot from "./ImageSlot";
import type { Favorites, SortOrder } from "./LibraryBrowser";
import { samplingInputs, type ModelChoice } from "./ModelPicker";
import ReferenceGrid, { coverOf, refUrl, useCatalog, type RefItem } from "./ReferenceGrid";

const STORE = "characterDesign";
interface Costume {
  path: string;
  label: string;
}
interface Saved {
  design: Design;
  source: string[];
  costume: Costume | null;
}
const saved = (): Saved => {
  const empty: Saved = { design: EMPTY_DESIGN, source: [], costume: null };
  try {
    const stored = JSON.parse(localStorage.getItem(STORE) ?? "{}") as Partial<Saved>;
    return { ...empty, ...stored, design: { ...EMPTY_DESIGN, ...stored.design } };
  } catch {
    return empty;
  }
};

/** The design way of the character sheet: layout, reference pictures, character and outfit, then the prompt that is built from them. */
export default function DesignSheet({ props, model, images, favorites, order, onOrder }: { props: SectionProps; model: ModelChoice; images: MediaFile[]; favorites: Favorites; order: SortOrder; onOrder: (order: SortOrder) => void }) {
  const { project, jobs, notify, onJobsChanged } = props;
  const catalog = useCatalog();
  const [state, setState] = useState<Saved>(saved);
  /** The prompt as edited by hand; "" follows the choices above it. */
  const [edited, setEdited] = useState("");
  const [picking, setPicking] = useState<"portrait" | "costume" | null>(null);
  const [count, setCount] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { design, source, costume } = state;

  const set = (patch: Partial<Saved>) => {
    setEdited("");
    setState((now) => {
      const next = { ...now, ...patch };
      try {
        localStorage.setItem(STORE, JSON.stringify(next));
      } catch {
        // Only remembered when the browser lets it.
      }
      return next;
    });
  };
  const change = (patch: Partial<Design>) => set({ design: { ...design, ...patch } });

  const layout = LAYOUTS.find((item) => item.id === design.layout) ?? LAYOUTS[0];
  // <image1> is the empty canvas of the edit model.
  const built = designPrompt(design, { portrait: "<image2>", ...(costume ? { costume: "<image3>" } : {}) });
  const prompt = edited || `Fill <image1> with a completely new picture. ${built}`;

  async function pick(item: RefItem) {
    const which = picking;
    setPicking(null);
    try {
      const { path } = await api<{ path: string }>("POST", "/api/reference/use", { rel: coverOf(item) });
      if (which === "portrait") set({ source: [path] });
      else set({ costume: { path, label: item.name } });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "자료를 가져오지 못했습니다.");
    }
  }

  async function make() {
    setError("");
    const problem = designProblem(design, { hasPortrait: Boolean(source[0]), hasCostume: Boolean(costume) });
    if (problem) return setError(problem);
    if (model.tool !== "comfyui_image_edit") return setError("이 방식은 Qwen Image Edit 계열 모델만 씁니다. 모델을 바꾸세요.");
    const number = Number(count);
    if (!Number.isInteger(number) || number < 1 || number > 12) return setError("장수는 1~12 사이로 입력하세요.");
    const id = stamp();
    const refs = [source[0], ...(costume ? [costume.path] : [])];
    const [width, height] = layout.size;
    const title = `캐릭터 시트 · ${layout.label}`;
    const items: MakeItem[] = Array.from({ length: number }, (_, index) => ({
      tool: model.tool,
      label: title,
      record: { kind: "image", prompt, idea: title, editFrom: refs, imageModel: model.id, sheetType: `design-${layout.id}`, ...(Object.keys(model.sampling).length ? { sampling: model.sampling } : {}) } as never,
      inputs: { prompt, blank_canvas: true, reference_image_paths: refs, width, height, ...samplingInputs(model, index), output_path: `assets/images/sheet-${id}-${String(index + 1).padStart(2, "0")}.png` },
    }));
    setBusy(true);
    try {
      await startItems(project.id, items);
      notify(`캐릭터 시트 ${number}장을 차례로 만듭니다.`);
      onJobsChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "작업을 시작하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const running = jobs.current !== null;
  const text = (id: keyof Design, label: string, placeholder: string, wide = false) => (
    <div className={`field${wide ? " wide" : ""}`}>
      <label htmlFor={`design-${id}`}>{label}</label>
      <input id={`design-${id}`} value={String(design[id])} placeholder={placeholder} maxLength={600} onChange={(event) => change({ [id]: event.target.value })} />
    </div>
  );

  return (
    <>
      <h4>1. 레이아웃</h4>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        {LAYOUTS.map((item) => (
          <button key={item.id} className={`btn${item.id === layout.id ? " primary" : ""}`} type="button" aria-pressed={item.id === layout.id} title={item.note} onClick={() => change({ layout: item.id })}>
            {item.label} ({item.ratio})
          </button>
        ))}
      </div>
      <span className="hint">{layout.note}</span>

      <h4>2. 참조 그림</h4>
      <button className="btn" type="button" disabled={!catalog} onClick={() => setPicking("portrait")}>
        초상 라이브러리에서 고르기
      </button>
      <ImageSlot props={props} images={images} favorites={favorites} order={order} onOrder={onOrder} label="초상 (얼굴이 잘 보이는 그림)" value={source} max={1} onChange={(value) => set({ source: value })} />
      <div className="row" style={{ gap: 8, marginTop: 8, alignItems: "center" }}>
        <button className="btn" type="button" disabled={!catalog} onClick={() => setPicking("costume")}>
          의상 라이브러리에서 고르기
        </button>
        {costume ? (
          <>
            <img src={mediaUrl(project.id, costume.path)} alt="" style={{ width: 60, height: 80, objectFit: "contain" }} />
            <span>{costume.label}</span>
            <button className="icon-btn" type="button" title="의상 그림 빼기" aria-label="의상 그림 빼기" onClick={() => set({ costume: null })}>
              <X size={14} />
            </button>
          </>
        ) : (
          <span className="muted">없음 (아래 의상 설명으로 그립니다)</span>
        )}
      </div>

      <h4>3. 캐릭터와 의상</h4>
      <div className="row" style={{ gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        {PRESETS.map((item) => (
          <button key={item.id} className="btn" type="button" onClick={() => change({ gender: item.gender, outfit: item.outfit, palette: item.palette })}>
            {item.label}
          </button>
        ))}
      </div>
      <div className="fields">
        <div className="field">
          <label htmlFor="design-gender">성별</label>
          <select id="design-gender" value={design.gender} onChange={(event) => change({ gender: event.target.value })}>
            <option value="female">여성</option>
            <option value="male">남성</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="design-age">나이</label>
          <input id="design-age" type="number" min={MIN_AGE} max={90} value={design.age} onChange={(event) => change({ age: Number(event.target.value) })} />
        </div>
        {text("height", "키", "168 cm")}
        <div className="field">
          <label htmlFor="design-body">체형</label>
          <select id="design-body" value={design.body} onChange={(event) => change({ body: event.target.value })}>
            {BODY_TYPES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
        {text("appearance", "외모·머리·화장 (선택, 영어)", "natural make-up, soft brown waves", true)}
        {text("outfit", costume ? "의상 설명 (선택, 영어)" : "의상 설명 (영어)", "cream knit top, denim skirt, white sneakers", true)}
        {text("palette", "색상 (선택, 영어)", "cream, denim blue, white", true)}
        {design.layout === "classic" && (
          <>
            {text("name", "이름 (영어)", "MINA")}
            {text("occupation", "직업 (영어)", "STYLIST")}
            {text("personality", "성격 (영어)", "CALM, CURIOUS")}
          </>
        )}
        {text("notes", "덧붙일 요청 (선택, 영어)", "", true)}
      </div>

      <h4>4. 프롬프트</h4>
      <div className="field wide">
        <textarea aria-label="프롬프트" rows={9} value={prompt} maxLength={7000} onChange={(event) => setEdited(event.target.value)} />
        <span className="hint">&lt;image2&gt;는 초상, &lt;image3&gt;는 의상입니다. 직접 고친 뒤 위 항목을 바꾸면 다시 자동으로 만들어집니다.</span>
      </div>
      {edited && (
        <button className="btn" type="button" onClick={() => setEdited("")}>
          <RotateCcw size={14} /> 자동 프롬프트로 되돌리기
        </button>
      )}

      <h4>5. 모델과 장수</h4>
      {model.picker}
      <div className="field">
        <label htmlFor="design-count">장수</label>
        <input id="design-count" type="number" min={1} max={12} value={count} onChange={(event) => setCount(event.target.value)} />
      </div>
      {error && <p className="error" style={{ marginTop: 10 }}>{error}</p>}
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn primary" type="button" disabled={busy || running} onClick={() => void make()} title={running ? "다른 작업이 끝난 뒤에 시작할 수 있습니다." : undefined}>
          <Sparkles size={16} /> {running ? "다른 작업 진행 중" : "시트 만들기"}
        </button>
      </div>

      {picking && catalog && (
        <div className="backdrop" style={{ zIndex: 50 }} onMouseDown={(event) => event.target === event.currentTarget && setPicking(null)}>
          <div className="modal" style={{ width: "min(1100px, 100%)" }} role="dialog" aria-modal="true" aria-label={picking === "portrait" ? "초상 고르기" : "의상 고르기"}>
            <div className="modal-head">
              <h2>{picking === "portrait" ? "초상 고르기" : "의상 고르기"}</h2>
              <button className="icon-btn" type="button" title="닫기" aria-label="닫기" onClick={() => setPicking(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <ReferenceGrid
                items={catalog[picking]}
                card={(item) => (
                  <div className="media-item" key={item.id}>
                    <button type="button" title={item.name} onClick={() => void pick(item)}>
                      <img src={refUrl(coverOf(item), "thumb")} alt={item.name} loading="lazy" decoding="async" style={{ objectFit: "contain" }} />
                    </button>
                    <span className="hint">{item.name}</span>
                  </div>
                )}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
