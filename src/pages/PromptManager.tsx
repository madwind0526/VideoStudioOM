import { ChevronLeft, ChevronRight, Pencil, Plus, Save, Star, Trash2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../api";
import StyleDialog from "../components/StyleDialog";
import { loadStyles, STYLES_CHANGED, type SavedStyle } from "../components/StyleBar";

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
const PAGE = 30;

type Order = "length" | "alpha" | "new" | "favorite" | "file";
const ORDERS: { value: Order; label: string }[] = [
  { value: "length", label: "짧은 것부터" },
  { value: "alpha", label: "알파벳순" },
  { value: "new", label: "최신순" },
  { value: "favorite", label: "즐겨찾기 먼저" },
  { value: "file", label: "저장된 순서" },
];

/** The favorite texts (kept on the server by text, so a phrase is a favorite wherever it shows) and a way to mark one. */
function useFavorites(notify: (text: string) => void) {
  const [texts, setTexts] = useState<Set<string>>(new Set());
  useEffect(() => {
    api<{ texts: string[] }>("GET", "/api/prompts/favorites").then((data) => setTexts(new Set(data.texts))).catch(() => undefined);
  }, []);
  const toggle = useCallback(
    (text: string) => {
      const key = text.replace(/\s+/g, " ").trim();
      const on = !texts.has(key);
      setTexts((now) => { const next = new Set(now); if (on) next.add(key); else next.delete(key); return next; });
      api("POST", "/api/prompts/favorites", { text: key, on }).catch((e) => notify(errorText(e, "즐겨찾기를 바꾸지 못했습니다.")));
    },
    [texts, notify],
  );
  const has = useCallback((text: string) => texts.has(text.replace(/\s+/g, " ").trim()), [texts]);
  return { has, toggle };
}

function FavButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button className={`icon-btn fav${on ? " on" : ""}`} type="button" title={on ? "즐겨찾기 해제" : "즐겨찾기"} aria-label="즐겨찾기" aria-pressed={on} onClick={onClick}>
      <Star size={14} fill={on ? "currentColor" : "none"} />
    </button>
  );
}

function OrderSelect({ value, onChange }: { value: Order; onChange: (next: Order) => void }) {
  return (
    <select aria-label="정렬" value={value} onChange={(event) => onChange(event.target.value as Order)}>
      {ORDERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
    </select>
  );
}

/** The prompt management screens: every collected prompt, the phrases of the random categories, the wildcard files and the saved styles. */
export const PROMPT_GROUPS = [
  { id: "all", label: "전체 프롬프트" },
  { id: "random", label: "랜덤 카테고리" },
  { id: "wildcard", label: "와일드카드" },
  { id: "style", label: "스타일" },
];

const INFO: Record<string, { kicker: string; title: string; sub: string }> = {
  all: { kicker: "Deep-F에서 모은 프롬프트", title: "전체 프롬프트", sub: "그림의 설정에서 뽑아 모은 완성된 프롬프트입니다. 고치거나 지울 수 있습니다. 와일드카드 scene은 이 목록에서 다시 만들지 않으므로, 바꾼 내용이 scene에 반영되려면 scene 쪽도 고쳐야 합니다." },
  random: { kicker: "랜덤으로 만들기에 쓰는 문구", title: "랜덤 카테고리", sub: "카테고리를 추가, 이름 바꾸기, 지우기 하고 문구와 가중치를 고칩니다. 가중치가 클수록 자주 뽑히고 0이면 뽑히지 않습니다. 고친 뒤 위의 저장을 눌러야 반영됩니다." },
  wildcard: { kicker: "__이름__으로 쓰는 문구 파일", title: "와일드카드", sub: "한 줄이 문구 하나입니다. 줄 앞에 2:: 처럼 숫자를 붙이면 가중치입니다. 랜덤 카테고리의 이름(outfit 등)도 와일드카드로 쓸 수 있고, 그쪽은 랜덤 카테고리에서 고칩니다." },
  style: { kicker: "이미지 메뉴의 모델 줄에서 고르는 설정", title: "스타일", sub: "그림 상세 창의 '스타일 추가하기'로 저장한 설정입니다. 이름을 바꾸고, 값을 고치고, 지울 수 있습니다." },
};

export default function PromptManager({ group, notify }: { group: string; notify: (text: string) => void }) {
  const info = INFO[group] ?? INFO.all;
  return (
    <div className="page">
      <div className="page-head tight">
        <div>
          <div className="kicker">{info.kicker}</div>
          <h1>{info.title}</h1>
        </div>
      </div>
      <p className="muted" style={{ margin: "0 0 14px", fontSize: 13 }}>{info.sub}</p>
      {group === "all" && <EntryList kind="all" notify={notify} />}
      {group === "random" && <PoolEditor notify={notify} />}
      {group === "wildcard" && <WildcardFiles notify={notify} />}
      {group === "style" && <StyleManager notify={notify} />}
    </div>
  );
}

interface Entry {
  index: number;
  text: string;
  fav?: boolean;
  /** How many equal entries this one stands for (a copy of a category writes a weight as repeated lines). */
  count?: number;
}

interface Listing {
  total: number;
  matched: number;
  items: Entry[];
}

function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (next: number) => void }) {
  return (
    <div className="row" style={{ gap: 8, alignItems: "center" }}>
      <button className="icon-btn" type="button" aria-label="이전" disabled={page <= 0} onClick={() => onPage(page - 1)}>
        <ChevronLeft size={16} />
      </button>
      <span className="muted">
        {page + 1} / {Math.max(1, pages)}
      </span>
      <button className="icon-btn" type="button" aria-label="다음" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

/** A searchable, paged list of text entries kept in a file on the server (the collected prompts, or one wildcard file), each editable. */
function EntryList({ kind, name, readOnly = false, notify }: { kind: "all" | "wildcard"; name?: string; readOnly?: boolean; notify: (text: string) => void }) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Listing | null>(null);
  const favs = useFavorites(notify);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useState<Order>("length");

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(query);
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    setPage(0);
    setQuery("");
    setSearch("");
    setEditing(null);
  }, [kind, name]);

  const load = useCallback(() => {
    const params = new URLSearchParams({ kind, q: search, offset: String(page * PAGE), limit: String(PAGE), ...(order !== "file" ? { sort: order } : {}), ...(readOnly ? { unique: "1" } : {}), ...(name ? { name } : {}) });
    return api<Listing>("GET", `/api/prompts/store?${params}`)
      .then((result) => {
        setData(result);
        setError("");
      })
      .catch((e) => setError(errorText(e, "목록을 읽지 못했습니다.")));
  }, [kind, name, search, page, order, readOnly]);
  useEffect(() => {
    void load();
  }, [load]);

  async function change(body: Record<string, unknown>, done: string) {
    setBusy(true);
    try {
      await api("POST", "/api/prompts/store", { kind, ...(name ? { name } : {}), ...body });
      notify(done);
      setEditing(null);
      await load();
      return true;
    } catch (e) {
      notify(errorText(e, "저장하지 못했습니다."));
      await load();
      return false;
    } finally {
      setBusy(false);
    }
  }

  const pages = data ? Math.ceil(data.matched / PAGE) : 0;
  return (
    <>
      <div className="row" style={{ gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <input type="search" aria-label="검색" placeholder="내용 검색" value={query} onChange={(event) => setQuery(event.target.value)} style={{ width: 280 }} />
        {data && (
          <span className="muted">
            {search ? `${data.matched}개 찾음 · ` : ""}전체 {data.total}개
          </span>
        )}
        <OrderSelect value={order} onChange={(next) => { setOrder(next); setPage(0); }} />
        <span style={{ flex: 1 }} />
        <Pager page={page} pages={pages} onPage={setPage} />
      </div>
      {!readOnly && <div className="field wide" style={{ marginBottom: 12 }}>
        <textarea aria-label="새 항목" rows={2} value={adding} placeholder={kind === "all" ? "새 프롬프트를 적어 추가합니다." : "새 문구를 적어 추가합니다. (한 줄)"} onChange={(event) => setAdding(event.target.value)} />
        <div>
          <button
            className="btn"
            type="button"
            disabled={busy || !adding.trim()}
            onClick={() =>
              void change({ op: "add", to: adding }, "추가했습니다.").then((ok) => {
                if (ok) setAdding("");
              })
            }
          >
            <Plus size={15} /> 추가
          </button>
        </div>
      </div>}
      {error && <p className="error">{error}</p>}
      {data && data.items.length === 0 && <p className="muted">{search ? "조건에 맞는 항목이 없습니다." : "항목이 없습니다."}</p>}
      <div className={`pm-list fit${kind === "all" ? " tall" : ""}`}>
        {data?.items.map((entry) => (
          <div className="pm-row" style={editing === entry.index ? { gridColumn: "1 / -1" } : undefined} key={entry.index}>
            {editing === entry.index ? (
              <div className="pm-edit">
                <textarea aria-label="내용 고치기" rows={Math.min(14, Math.max(4, Math.ceil(draft.length / 110)))} value={draft} onChange={(event) => setDraft(event.target.value)} />
                <div className="row" style={{ gap: 8 }}>
                  <button className="btn primary" type="button" disabled={busy || !draft.trim() || draft === entry.text} onClick={() => void change({ op: "edit", index: entry.index, from: entry.text, to: draft }, "저장했습니다.")}>
                    <Save size={15} /> 저장
                  </button>
                  <button className="btn" type="button" onClick={() => setEditing(null)}>
                    취소
                  </button>
                </div>
              </div>
            ) : (
              <>
                <span className="pm-no">{entry.index + 1}</span>
                <p className="pm-text" title={entry.text}>{entry.text}</p>
                {entry.count && entry.count > 1 && <span className="chip" title="같은 문구가 여러 줄로 적혀 있습니다(가중치)">×{entry.count}</span>}
                <FavButton on={favs.has(entry.text)} onClick={() => favs.toggle(entry.text)} />
                {!readOnly && <div className="pm-tools">
                  <button
                    className="icon-btn"
                    type="button"
                    title="고치기"
                    aria-label="고치기"
                    onClick={() => {
                      setEditing(entry.index);
                      setDraft(entry.text);
                    }}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    className="icon-btn"
                    type="button"
                    title="지우기"
                    aria-label="지우기"
                    disabled={busy}
                    onClick={() => window.confirm("이 항목을 지울까요? (처음 고칠 때 만든 백업 파일이 있습니다.)") && void change({ op: "remove", index: entry.index, from: entry.text }, "지웠습니다.")}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>}
              </>
            )}
          </div>
        ))}
      </div>
      {data && pages > 1 && (
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 10 }}>
          <Pager page={page} pages={pages} onPage={setPage} />
        </div>
      )}
    </>
  );
}

interface WildcardInfo {
  name: string;
  label: string;
  kind: "pool" | "file";
  count: number;
  auto?: boolean;
}

const FILE_NOTE: Record<string, string> = {
  scene: "메인 목록입니다. 그림에서 모은 통째 프롬프트 한 줄이 한 장면이고, 서버의 krea2-wildcard와 같은 역할입니다. 톤, 카메라, 표정이 이미 들어 있어서 __tone__ 같은 항목과 겹칠 수 있습니다.",
};

function WildcardFiles({ notify }: { notify: (text: string) => void }) {
  const [files, setFiles] = useState<WildcardInfo[]>([]);
  const [current, setCurrent] = useState("");
  const [fresh, setFresh] = useState("");
  const [pool, setPool] = useState<WildcardInfo[]>([]);
  const [folder, setFolder] = useState("");
  const [serial, setSerial] = useState(0);
  const currentInfo = files.find((item) => item.name === current);

  useEffect(() => {
    api<{ wildcards: WildcardInfo[]; folder: string }>("GET", "/api/images/wildcards")
      .then((data) => {
        const list = data.wildcards.filter((item) => item.kind === "file");
        setFiles(list);
        setPool(data.wildcards.filter((item) => item.kind === "pool"));
        setFolder(data.folder);
        setCurrent((now) => now || list[0]?.name || "");
      })
      .catch(() => undefined);
  }, [serial]);

  return (
    <>
      <div className="row" style={{ gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <select aria-label="와일드카드 파일" value={current} onChange={(event) => setCurrent(event.target.value)} style={{ minWidth: 220 }}>
          {files.length === 0 && <option value="">파일 없음</option>}
          {files.map((item) => (
            <option key={item.name} value={item.name}>
              {item.name} · {item.count}줄{item.auto ? " · 자동" : ""}
            </option>
          ))}
          {current && !files.some((item) => item.name === current) && <option value={current}>{current} (새 파일)</option>}
        </select>
        <input type="text" aria-label="새 와일드카드 이름" placeholder="새 와일드카드 이름 (예: mood)" value={fresh} maxLength={40} onChange={(event) => setFresh(event.target.value.trim())} style={{ width: 240 }} />
        <button
          className="btn"
          type="button"
          disabled={!fresh}
          onClick={() => {
            if (!/^[\p{L}\p{N}_-]{1,40}$/u.test(fresh)) return notify("이름은 글자, 숫자, _ , - 만 쓸 수 있습니다.");
            if (files.some((item) => item.name === fresh) || pool.some((item) => item.name === fresh)) return notify("이미 있는 이름입니다.");
            setCurrent(fresh);
            setFresh("");
            notify("아래에서 첫 문구를 추가하면 파일이 만들어집니다.");
          }}
        >
          <Plus size={15} /> 새로 만들기
        </button>
        <button
          className="btn"
          type="button"
          disabled={!currentInfo || currentInfo.auto}
          title="파일을 휴지통 폴더(wildcards/_deleted)로 옮깁니다. 거기서 꺼내 오면 되살릴 수 있습니다."
          onClick={() => {
            if (!window.confirm(`와일드카드 "${current}" 파일을 지웁니다. 이 이름을 쓰는 템플릿(__${current}__)은 동작하지 않게 됩니다. 파일은 wildcards/_deleted 폴더로 옮겨집니다. 계속할까요?`)) return;
            api("POST", "/api/prompts/store", { kind: "wildcard", name: current, op: "delete-file" })
              .then(() => {
                notify("지웠습니다. wildcards/_deleted 폴더에 남아 있습니다.");
                setCurrent("");
                setSerial((n) => n + 1);
              })
              .catch((e) => notify(errorText(e, "지우지 못했습니다.")));
          }}
        >
          <Trash2 size={15} /> 파일 지우기
        </button>
      </div>
      <span className="hint" style={{ display: "block", marginBottom: 12 }}>
        파일 위치: {folder} · 템플릿에서는 <code>__{current || "이름"}__</code> 으로 씁니다. 랜덤 카테고리: {pool.map((item) => item.name).join(", ")}
      </span>
      {currentInfo?.auto && <p className="hint" style={{ marginBottom: 8 }}>랜덤 카테고리에서 자동으로 만든 복사본입니다(ComfyUI에서 쓰도록). 읽기만 할 수 있습니다. 랜덤 카테고리를 저장할 때 다시 만들어집니다.{" "}
        <button className="btn" type="button" onClick={() => {
          // The copy of a category is named by the category id, with a gender suffix; the tone copy comes from the palette.
          const id = current.replace(/_(woman|man|noperson)$/, "");
          sessionStorage.setItem("pmCategory", id === "tone" ? "palette" : id);
          window.location.hash = "#/library/prompts/random";
        }}>랜덤 카테고리에서 고치기</button></p>}
      {FILE_NOTE[current] && <p className="hint" style={{ marginBottom: 8 }}>{FILE_NOTE[current]}</p>}
      {current ? <EntryList key={current} kind="wildcard" name={current} readOnly={Boolean(currentInfo?.auto)} notify={(text) => { notify(text); setSerial((n) => n + 1); }} /> : <p className="muted">와일드카드 파일이 없습니다. 이름을 적어 새로 만드세요.</p>}
    </>
  );
}

interface Phrase {
  text: string;
  weight: number;
  for?: string;
}
interface Category {
  id: string;
  label: string;
  phrases: Phrase[];
}

function PoolEditor({ notify }: { notify: (text: string) => void }) {
  const [saved, setSaved] = useState<Category[] | null>(null);
  const [draft, setDraft] = useState<Category[]>([]);
  const [active, setActive] = useState(0);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [order, setOrder] = useState<Order>("length");

  const apply = (categories: Category[]) => {
    setSaved(categories);
    setDraft(categories);
    // Coming from a wildcard copy: open the category it was made from.
    const wanted = sessionStorage.getItem("pmCategory");
    sessionStorage.removeItem("pmCategory");
    const at = wanted ? categories.findIndex((item) => item.id === wanted) : -1;
    setActive((now) => (at >= 0 ? at : Math.min(now, Math.max(0, categories.length - 1))));
  };
  useEffect(() => {
    api<{ pool: { categories: Category[] } }>("GET", "/api/images/pool")
      .then((data) => apply(data.pool.categories))
      .catch((e) => setError(errorText(e, "풀을 읽지 못했습니다.")));
  }, []);

  const dirty = useMemo(() => saved !== null && JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);
  // Leaving the page with unsaved changes loses them; the browser asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const category = draft[active];
  const favs = useFavorites(notify);
  // The order is worked out when the list changes (another category, search, add, delete, save), not while a phrase is typed, so a row does not jump away under the cursor.
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = (category?.phrases ?? []).map((phrase, index) => ({ phrase, index })).filter(({ phrase }) => !needle || phrase.text.toLowerCase().includes(needle));
    const byLength = (a: (typeof list)[number], b: (typeof list)[number]) => a.phrase.text.length - b.phrase.text.length || a.index - b.index;
    if (order === "length") return list.sort(byLength);
    if (order === "alpha") return list.sort((a, b) => a.phrase.text.localeCompare(b.phrase.text, "en", { sensitivity: "base" }) || a.index - b.index);
    if (order === "new") return list.sort((a, b) => b.index - a.index);
    if (order === "favorite") return list.sort((a, b) => Number(favs.has(b.phrase.text)) - Number(favs.has(a.phrase.text)) || byLength(a, b));
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, category?.phrases.length, saved, query, order, favs.has]);
  const pages = Math.ceil(rows.length / PAGE);
  const shown = rows.slice(page * PAGE, page * PAGE + PAGE);

  const update = (fn: (phrases: Phrase[]) => Phrase[]) => setDraft((all) => all.map((item, at) => (at === active ? { ...item, phrases: fn(item.phrases) } : item)));

  function addCategory() {
    const label = window.prompt("새 카테고리 이름 (20자 이하)")?.trim();
    if (!label) return;
    if (label.length > 20) return notify("이름은 20자 이하여야 합니다.");
    if (draft.some((item) => item.label === label)) return notify("같은 이름의 카테고리가 있습니다.");
    // The id is given by the server when the pool is saved.
    setDraft([...draft, { id: "", label, phrases: [] }]);
    setActive(draft.length);
    setPage(0);
    setQuery("");
    notify("추가했습니다. 문구를 넣고 저장하면 id가 정해집니다.");
  }
  function renameCategory() {
    if (!category) return;
    const label = window.prompt("카테고리 이름 (20자 이하)", category.label)?.trim();
    if (!label || label === category.label) return;
    if (label.length > 20) return notify("이름은 20자 이하여야 합니다.");
    if (draft.some((item, at) => at !== active && item.label === label)) return notify("같은 이름의 카테고리가 있습니다.");
    setDraft((all) => all.map((item, at) => (at === active ? { ...item, label } : item)));
  }
  function removeCategory() {
    if (!category) return;
    const warning = category.id === "gender" ? " 성별 항목을 지우면 성별에 맞춰 문구를 거르는 기능이 동작하지 않습니다." : "";
    if (!window.confirm(`"${category.label}" 카테고리와 문구 ${category.phrases.length}개를 지웁니다.${warning} 이 이름을 쓰는 와일드카드 템플릿(__${category.id || "id"}__)도 동작하지 않게 됩니다. 저장 전에는 "되돌리기"로 취소할 수 있습니다. 계속할까요?`)) return;
    setDraft((all) => all.filter((_, at) => at !== active));
    setActive(0);
    setPage(0);
  }

  async function save() {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ pool: { categories: Category[] } }>("PUT", "/api/images/pool", { pool: { categories: draft } });
      apply(result.pool.categories);
      notify("랜덤 카테고리를 저장했습니다.");
    } catch (e) {
      setError(errorText(e, "저장하지 못했습니다."));
    } finally {
      setBusy(false);
    }
  }

  if (!saved) return error ? <p className="error">{error}</p> : <p className="muted">읽는 중입니다...</p>;
  return (
    <>
      <div className="row" style={{ gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <select
          aria-label="카테고리"
          value={active}
          onChange={(event) => {
            setActive(Number(event.target.value));
            setPage(0);
            setQuery("");
          }}
          style={{ minWidth: 200 }}
        >
          {draft.map((item, at) => (
            <option key={`${item.id}-${at}`} value={at}>
              {item.label}
              {item.id ? ` (${item.id})` : " (새 카테고리)"} · {item.phrases.length}
            </option>
          ))}
        </select>
        <button className="btn" type="button" disabled={!category} onClick={renameCategory} title="이름만 바뀝니다. 템플릿에 쓰는 id는 그대로입니다.">
          <Pencil size={14} /> 이름 바꾸기
        </button>
        <button className="btn" type="button" disabled={!category} onClick={removeCategory}>
          <Trash2 size={14} /> 카테고리 지우기
        </button>
        <button className="btn" type="button" onClick={addCategory}>
          <Plus size={14} /> 카테고리 추가
        </button>
        <input
          type="search"
          aria-label="검색"
          placeholder="문구 검색"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(0);
          }}
          style={{ width: 240 }}
        />
        <span className="muted">{query ? `${rows.length}개 찾음` : `${category?.phrases.length ?? 0}개`}</span>
        <OrderSelect value={order} onChange={(next) => { setOrder(next); setPage(0); }} />
        <span style={{ flex: 1 }} />
        <Pager page={page} pages={pages} onPage={setPage} />
        <button className="btn" type="button" disabled={!dirty || busy} onClick={() => setDraft(saved)} title="저장하지 않은 변경을 모두 버립니다.">
          <Undo2 size={15} /> 되돌리기
        </button>
        <button className="btn primary" type="button" disabled={!dirty || busy} onClick={() => void save()}>
          <Save size={15} /> 저장{dirty ? " ●" : ""}
        </button>
      </div>
      <div className="field wide" style={{ marginBottom: 12 }}>
        <textarea aria-label="새 문구" rows={2} value={adding} placeholder={`${category?.label ?? ""} 문구를 적어 추가합니다.`} onChange={(event) => setAdding(event.target.value)} />
        <div>
          <button
            className="btn"
            type="button"
            disabled={!adding.trim()}
            onClick={() => {
              const text = adding.trim();
              if (category?.phrases.some((phrase) => phrase.text === text)) return notify("이미 있는 문구입니다.");
              update((phrases) => [{ text, weight: 1 }, ...phrases]);
              setAdding("");
              setPage(0);
            }}
          >
            <Plus size={15} /> 추가
          </button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {shown.length === 0 && <p className="muted">{query ? "조건에 맞는 문구가 없습니다." : "문구가 없습니다."}</p>}
      <div className="pm-list fit pool">
        {shown.map(({ phrase, index }) => (
          <div className="pm-row pool" key={index}>
            <input
              type="text"
              aria-label="문구"
              className="pm-phrase"
              title={phrase.text}
              value={phrase.text}
              maxLength={1000}
              onChange={(event) => update((phrases) => phrases.map((item, at) => (at === index ? { ...item, text: event.target.value } : item)))}
            />
            <label className="pm-weight" title="가중치 (0이면 뽑히지 않습니다)">
              <span className="muted">×</span>
              <input type="number" min={0} step={0.5} value={phrase.weight} onChange={(event) => update((phrases) => phrases.map((item, at) => (at === index ? { ...item, weight: Math.max(0, Number(event.target.value) || 0) } : item)))} />
            </label>
            {phrase.for && <span className="chip" title="이 성별에만 쓰는 문구">{phrase.for}</span>}
            <FavButton on={favs.has(phrase.text)} onClick={() => favs.toggle(phrase.text)} />
            <div className="pm-tools">
              <button className="icon-btn" type="button" title="지우기" aria-label="지우기" onClick={() => update((phrases) => phrases.filter((_, at) => at !== index))}>
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>
      {pages > 1 && (
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 10 }}>
          <Pager page={page} pages={pages} onPage={setPage} />
        </div>
      )}
    </>
  );
}

function summary(style: SavedStyle) {
  const { settings } = style;
  const seed = settings.values.seed;
  return [
    settings.model || "모델 없음",
    seed !== undefined && seed !== "" ? `시드 ${seed}` : "시드 무작위",
    ["steps", "cfg", "sampler_name", "scheduler"].filter((key) => settings.values[key] !== undefined).map((key) => `${key} ${settings.values[key]}`).join(", "),
    settings.loras?.length ? `LoRA ${settings.loras.length}개` : "",
    settings.size ? `${settings.size.megapixels}MP ${settings.size.aspect}` : "",
    settings.template?.trim() ? "와일드카드 템플릿" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
const KIND_LABEL: Record<string, string> = { t2i: "이미지 생성", i2i: "이미지 편집", r2i: "참조 후 재생성" };

function StyleManager({ notify }: { notify: (text: string) => void }) {
  const [styles, setStyles] = useState<SavedStyle[] | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<SavedStyle | null>(null);

  const load = useCallback(() => {
    loadStyles()
      .then(setStyles)
      .catch(() => setStyles([]));
  }, []);
  useEffect(() => {
    load();
    window.addEventListener(STYLES_CHANGED, load);
    return () => window.removeEventListener(STYLES_CHANGED, load);
  }, [load]);

  async function store(next: SavedStyle[], done: string) {
    try {
      setStyles((await api<{ styles: SavedStyle[] }>("PUT", "/api/images/styles", { styles: next })).styles);
      window.dispatchEvent(new Event(STYLES_CHANGED));
      notify(done);
    } catch (e) {
      notify(errorText(e, "저장하지 못했습니다."));
    }
  }

  if (!styles) return <p className="muted">읽는 중입니다...</p>;
  return (
    <>
      {styles.length === 0 && <p className="muted">저장한 스타일이 없습니다. 라이브러리나 DB의 그림 상세 창에서 "스타일 추가하기"를 눌러 만드세요.</p>}
      <div className="pm-list fit">
        {styles.map((style) => (
          <div className="pm-row" key={style.id}>
            <div style={{ flex: 1, minWidth: 0 }}>
              {renaming === style.id ? (
                <div className="row" style={{ gap: 8 }}>
                  <input type="text" aria-label="스타일 이름" value={name} maxLength={40} autoFocus onChange={(event) => setName(event.target.value)} style={{ width: 240 }} />
                  <button
                    className="btn primary"
                    type="button"
                    disabled={!name.trim() || name.trim() === style.name}
                    onClick={() => {
                      setRenaming(null);
                      void store(styles.map((item) => (item === style ? { ...item, name: name.trim() } : item)), "이름을 바꿨습니다.");
                    }}
                  >
                    저장
                  </button>
                  <button className="btn" type="button" onClick={() => setRenaming(null)}>
                    취소
                  </button>
                </div>
              ) : (
                <strong>
                  {style.name} <span className="chip">{KIND_LABEL[style.settings.kind ?? "t2i"]}</span>
                </strong>
              )}
              <p className="pm-text muted" style={{ margin: "4px 0 0" }}>{summary(style)}</p>
            </div>
            <div className="pm-tools">
              <button className="btn" type="button" onClick={() => { setRenaming(style.id); setName(style.name); }}>
                이름 바꾸기
              </button>
              <button className="btn" type="button" onClick={() => setEditing(style)}>
                <Pencil size={14} /> 값 고치기
              </button>
              <button className="icon-btn" type="button" title="지우기" aria-label="지우기" onClick={() => window.confirm(`"${style.name}" 스타일을 지웁니다. 계속할까요?`) && void store(styles.filter((item) => item !== style), "지웠습니다.")}>
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>
      {editing && <StyleDialog editing={editing} notify={notify} onClose={() => setEditing(null)} />}
    </>
  );
}
