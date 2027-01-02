import { useEffect, useState } from "react";
import { api } from "../api";
import type { ImageSize } from "../imageSizes";
import type { SceneLora, UpscaleHow } from "../sections/mediaJobs";

export type StyleKind = "t2i" | "i2i" | "r2i";

/**
 * What a style remembers: the model and its "고급" values (the seed is in `values`) and the LoRAs. A style made on the make screen also has the
 * size, upscale, count and wildcard template; one made from a picture has only what that picture's record knows.
 */
export interface StyleSettings {
  kind?: StyleKind;
  model: string;
  values: Record<string, number | string>;
  loras?: SceneLora[];
  size?: ImageSize;
  upscale?: UpscaleHow | null;
  count?: string;
  template?: string;
  /** The art style phrase put in front of the picture description. */
  prompt?: string;
}
export interface SavedStyle {
  id: string;
  name: string;
  savedAt: number;
  settings: StyleSettings;
}

/** Tells every style list on the screen that the saved styles changed. */
export const STYLES_CHANGED = "styles-changed";

export const loadStyles = () => api<{ styles: SavedStyle[] }>("GET", "/api/images/styles").then((data) => data.styles);

/** The "스타일 고르기" list next to the model: choosing a style puts its model, "고급" values and the rest back. */
export default function StylePick({ kind, onApply, notify }: { kind: StyleKind; onApply: (settings: StyleSettings) => string | void; notify: (text: string) => void }) {
  const [styles, setStyles] = useState<SavedStyle[]>([]);
  const [selected, setSelected] = useState("");

  useEffect(() => {
    const load = () => loadStyles().then(setStyles).catch(() => undefined);
    void load();
    window.addEventListener(STYLES_CHANGED, load);
    return () => window.removeEventListener(STYLES_CHANGED, load);
  }, []);

  const mine = styles.filter((item) => (item.settings.kind ?? "t2i") === kind);

  function choose(id: string) {
    // The list goes back to "스타일 고르기" so the same style can be applied again after changing a value.
    setSelected("");
    const style = mine.find((item) => item.id === id);
    if (!style) return;
    notify(onApply(style.settings) || `"${style.name}" 스타일을 적용했습니다.`);
  }

  return (
    <select aria-label="스타일" value={selected} onChange={(event) => choose(event.target.value)} style={{ width: 170, flex: "none" }} title="저장해 둔 스타일을 고르면 모델과 고급 값(시드 포함)이 그대로 돌아옵니다. 스타일은 이미지 상세 창의 '스타일 추가하기'로 저장합니다.">
      <option value="">{mine.length === 0 ? "저장한 스타일 없음" : "스타일 고르기"}</option>
      {mine.map((item) => (
        <option key={item.id} value={item.id}>
          {item.name}
        </option>
      ))}
    </select>
  );
}
