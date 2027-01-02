import { useEffect, useState, type ReactNode } from "react";
import { api } from "../api";

export type RefKind = "pose" | "costume" | "portrait" | "character";
export interface PoseView {
  file: string;
  depth: string | null;
  line?: string;
}
export interface RefItem {
  id: string;
  name: string;
  category: string;
  keywords?: string;
  // English descriptions for prompts: pose name or hair of a portrait; hair and outfit of a character sheet.
  en?: string;
  hair?: string;
  outfit?: string;
  posture?: string;
  adult?: boolean;
  duo?: boolean;
  drawn?: boolean;
  file?: string;
  angles?: Record<string, PoseView>;
}
export type Catalog = Record<RefKind, RefItem[]> & { myFolder?: string };

export const refUrl = (rel: string, kind: "file" | "thumb" = "file") => `/api/database/ref/${kind}?rel=${encodeURIComponent(rel)}`;
/** The picture that stands for an item: a pose shows its front view (or the first it has). */
export const coverOf = (item: RefItem) => item.file ?? item.angles?.front?.file ?? Object.values(item.angles ?? {})[0]?.file ?? "";

export function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  // Read again when the window comes back to the front, so files added or deleted meanwhile show without a reload.
  useEffect(() => {
    const read = () => void api<Catalog>("GET", "/api/reference").then(setCatalog, () => setCatalog((old) => old ?? { pose: [], costume: [], portrait: [], character: [] }));
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, []);
  return catalog;
}

const PAGE = 120;

/** Cards of reference pictures with a category filter and a search box; `card` draws the content of one card. */
export default function ReferenceGrid({ items, extra, only, onShown, card }: { items: RefItem[]; extra?: ReactNode; only?: (item: RefItem) => boolean; onShown?: (items: RefItem[]) => void; card: (item: RefItem) => ReactNode }) {
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const categories = [...new Set(items.map((item) => item.category))].sort((a, b) => a.localeCompare(b, "ko"));
  const needle = query.trim().toLowerCase();
  const shown = items.filter((item) => (!category || item.category === category) && (!needle || `${item.name} ${item.keywords ?? ""}`.toLowerCase().includes(needle)) && (!only || only(item)));
  const key = `${shown.length}|${shown[0]?.id}|${shown.at(-1)?.id}`;
  // The page gets the filtered list (for its slide show); the key keeps this from running on every render.
  useEffect(() => {
    onShown?.(shown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => setLimit(PAGE), [category, needle]);
  // The chosen category can vanish when its last file is deleted.
  useEffect(() => {
    if (category && !items.some((item) => item.category === category)) setCategory("");
  }, [items, category]);

  return (
    <>
      <div className="row" style={{ gap: 8, flexWrap: "wrap", margin: "8px 0" }}>
        <select aria-label="분류" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">전체 분류</option>
          {categories.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <input type="search" placeholder="이름·키워드 검색" value={query} onChange={(event) => setQuery(event.target.value)} />
        {extra}
        <span className="muted">{shown.length}개</span>
      </div>
      {shown.length === 0 ? (
        <p className="muted">{items.length === 0 ? "가져온 자료가 없습니다. scripts/import-pose-gallery.mjs로 가져옵니다." : "조건에 맞는 항목이 없습니다."}</p>
      ) : (
        <div className="thumbs square lib-grid">{shown.slice(0, limit).map((item) => card(item))}</div>
      )}
      {shown.length > limit && (
        <button className="btn" type="button" style={{ margin: "10px 0" }} onClick={() => setLimit(limit + PAGE)}>
          더 보기 ({shown.length - limit}개 남음)
        </button>
      )}
    </>
  );
}
