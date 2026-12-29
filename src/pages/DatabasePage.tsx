import { BookmarkPlus, Palette, Maximize2, RefreshCw, Send, Star, Trash2 } from "lucide-react";
import UpscaleHost from "../components/UpscaleHost";
import { useCallback, useEffect, useState } from "react";
import SyncDialog from "../components/SyncDialog";
import StyleDialog from "../components/StyleDialog";
import { api, ApiError } from "../api";
import ItemToolbar, { compareItems, DEFAULT_ITEM_SORT, type ItemSort } from "../components/itemSort";
import { useFavorites } from "../components/LibraryBrowser";
import type { Handoff } from "../handoff";
import { useModelChoice } from "../components/ModelPicker";
import Slideshow from "../components/Slideshow";
import { notifyTrash, useTrashChanged } from "../trash";
import { ascending } from "../sortOptions";
import { IMAGE_LIBRARY, makePictures, PromptViewer } from "./PromptLibrary";

export type DbSource = "df" | "rh-image" | "hf-image" | "cv-image" | "rh-video" | "cv-video" | "muse-image" | "muse-video" | "mr-video" | "etc-image";
export type DbGroup = "image" | "video";
export const DB_GROUP_LABELS: Record<DbGroup, string> = { image: "DB-이미지", video: "DB-동영상" };
/**
 * The shelves of the two DataBase menus (DB-이미지, DB-동영상). `video`: the prompts are for clips (they go to T2V); `file`: what is
 * stored (a clip file, or a picture such as a clip's thumbnail).
 */
export const DB_SOURCES: { id: DbSource; group: DbGroup; label: string; kicker: string; video: boolean; file: "image" | "video" }[] = [
  { id: "df", group: "image", label: "Deep-F", kicker: "Deep-F (Krea2-Photo 폴더)의 그림과 프롬프트", video: false, file: "image" },
  { id: "rh-image", group: "image", label: "RunningHub", kicker: "RunningHub 이미지 템플릿", video: false, file: "image" },
  { id: "hf-image", group: "image", label: "HiggsField", kicker: "HiggsField 커뮤니티 이미지", video: false, file: "image" },
  { id: "cv-image", group: "image", label: "CivitAI", kicker: "CivitAI 이미지", video: false, file: "image" },
  { id: "muse-image", group: "image", label: "Muse", kicker: "Muse 갤러리 (museaigen.com) 이미지", video: false, file: "image" },
  { id: "etc-image", group: "image", label: "ETC", kicker: "그 밖의 그림", video: false, file: "image" },
  { id: "rh-video", group: "video", label: "RunningHub", kicker: "RunningHub 동영상 템플릿 (썸네일)", video: true, file: "image" },
  { id: "cv-video", group: "video", label: "CivitAI", kicker: "CivitAI 동영상", video: true, file: "video" },
  { id: "muse-video", group: "video", label: "Muse", kicker: "Muse 갤러리 (museaigen.com) 동영상", video: true, file: "video" },
  { id: "mr-video", group: "video", label: "MemoReader", kicker: "MemoReader에 등록한 글의 동영상 프롬프트 (썸네일)", video: true, file: "image" },
];

interface DbItem {
  rel: string;
  name: string;
  title: string;
  date: string;
  mtimeMs: number;
  prompt: string;
  promptCn?: string;
  model?: string;
  /** Everything that came with the prompt (settings, resources, author, counts ...). */
  info?: Record<string, unknown>;
}

const IMAGE_GROUPS = [
  { id: "image-local", label: "이미지-Local" },
  { id: "image-api", label: "이미지-API" },
];
const VIDEO_GROUPS = [
  { id: "video-local", label: "동영상-Local" },
  { id: "video-api", label: "동영상-API" },
];

const showValue = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value));

/** The other information kept with a prompt, as a list that can be opened under the prompt. */
function InfoTable({ info }: { info?: Record<string, unknown> }) {
  const rows = Object.entries(info ?? {}).filter(([, value]) => value !== null && value !== undefined && value !== "" && !(Array.isArray(value) && value.length === 0));
  if (rows.length === 0) return null;
  return (
    <details style={{ margin: "8px 0" }}>
      <summary className="muted">함께 받은 정보 ({rows.length}개)</summary>
      <table className="info-table">
        <tbody>
          {rows.map(([key, value]) => (
            <tr key={key}>
              <th>{key}</th>
              <td>{showValue(value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

const fileUrl = (src: DbSource, item: DbItem, kind: "file" | "thumb" = "file") => `/api/database/${src}/${kind}?rel=${encodeURIComponent(item.rel)}&v=${Math.round(item.mtimeMs)}`;

/** The picture folders as cards (same look as the image library); a click shows the picture with its prompt. */
export default function DatabasePage({ src, notify, onSend, jobTick = 0 }: { src: DbSource; notify: (text: string) => void; onSend: (handoff: Handoff) => void; jobTick?: number }) {
  const [items, setItems] = useState<DbItem[] | null>(null);
  const [error, setError] = useState("");
  const [sort, setSort] = useState<ItemSort>(DEFAULT_ITEM_SORT);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<DbItem | null>(null);
  const [group, setGroup] = useState(IMAGE_GROUPS[0].id);
  const [sliding, setSliding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  // The settings found in a picture (PNG graph or the text kept with it), as the record a style is made from.
  const [styling, setStyling] = useState<Record<string, unknown> | null>(null);
  // The picture (or clip) is copied into the image library first; the enlarge pop-up works on that copy.
  const [enlarging, setEnlarging] = useState<{ path: string; kind: "image" | "video" } | null>(null);
  const favorites = useFavorites(IMAGE_LIBRARY);
  const model = useModelChoice("t2i");
  const meta = DB_SOURCES.find((item) => item.id === src)!;
  const video = meta.video;
  const star = (item: DbItem) => `db:${src}/${item.rel}`;

  const load = useCallback(() => {
    api<{ items: DbItem[] }>("GET", `/api/database/${src}`)
      .then((data) => setItems(data.items))
      .catch((e) => setError(e instanceof ApiError ? e.message : "데이터베이스를 읽지 못했습니다."));
  }, [src]);
  useEffect(() => {
    setGroup((video ? VIDEO_GROUPS : IMAGE_GROUPS)[0].id);
    // The stars are kept in the hidden image library project, which has to exist first.
    api("POST", "/api/images/ensure", {}).catch(() => undefined);
    load();
  }, [src, load]);
  // Something was put back from the trash (or sent to it elsewhere): the shelf is read again.
  useTrashChanged(load);

  if (error) return <p className="error" style={{ padding: 24 }}>{error}</p>;
  if (!items) return <p className="muted" style={{ padding: 24 }}>데이터베이스를 읽는 중입니다...</p>;
  const needle = query.trim().toLowerCase();
  const shown = items
    .filter((item) => !needle || `${item.title} ${item.name} ${item.prompt}`.toLowerCase().includes(needle))
    .sort(compareItems<DbItem>(sort, { date: (item) => Date.parse(item.date) || item.mtimeMs, name: (item) => item.title, starred: (item) => favorites.has(star(item)) }));
  const send = (item: DbItem) => onSend(video ? { kind: "clip", prompt: item.prompt } : { kind: "image", tab: "make", prompt: item.prompt });
  const groups = video ? VIDEO_GROUPS : IMAGE_GROUPS;
  const again = (item: DbItem) =>
    makePictures([{ id: item.name.replace(/\.[^.]+$/, ""), title: item.prompt.slice(0, 40), text: item.prompt }], model)
      .then(() => notify("다시 만듭니다. 끝나면 이미지 라이브러리에 나타납니다."))
      .catch((e) => notify(e instanceof ApiError ? e.message : "작업을 시작하지 못했습니다."));
  // The picture (the file, not just the list entry) goes to the trash; it can be put back from there.
  const trashItem = (item: DbItem) =>
    api("DELETE", `/api/database/${src}?rel=${encodeURIComponent(item.rel)}`).then(() => {
      setItems((list) => list?.filter((entry) => entry.rel !== item.rel) ?? null);
      setOpen(null);
      notifyTrash();
    });
  const remove = (item: DbItem) => {
    if (!window.confirm(`${item.title} 항목을 휴지통으로 보낼까요?`)) return;
    trashItem(item)
      .then(() => notify("휴지통으로 보냈습니다."))
      .catch((e) => notify(e instanceof ApiError ? e.message : "지우지 못했습니다."));
  };
  const enlarge = (item: DbItem) =>
    api<{ path: string }>("POST", `/api/database/${src}/import?rel=${encodeURIComponent(item.rel)}`)
      .then(({ path }) => {
        notify("이미지 라이브러리로 가져왔습니다. 확대한 결과는 거기에 들어갑니다.");
        setEnlarging({ path, kind: meta.file === "video" ? "video" : "image" });
      })
      .catch((e) => notify(e instanceof ApiError ? e.message : "가져오지 못했습니다."));
  const styleFrom = (item: DbItem) =>
    api<{ model: string; values: Record<string, number | string>; loras: { name: string; strength: number }[] }>("GET", `/api/database/${src}/style?rel=${encodeURIComponent(item.rel)}`)
      .then(({ model: modelId, values, loras }) => {
        const { seed, ...sampling } = values;
        setStyling({ kind: "image", prompt: item.prompt, imageModel: modelId, sampling, ...(typeof seed === "number" ? { seed } : {}), ...(loras.length ? { loras } : {}) });
      })
      .catch((e) => notify(e instanceof ApiError ? e.message : "그림의 설정을 읽지 못했습니다."));
  const sendTitle = video ? "영상 clip의 T2V로 보내기 (프롬프트)" : "이미지 메뉴로 보내기 (프롬프트)";

  return (
    <div className="page">
      <div className="page-head tight">
        <div>
          <div className="kicker">{meta.kicker}</div>
          <h1>
            {DB_GROUP_LABELS[meta.group]} · {meta.label}
            <span className="count">{items.length}</span>
          </h1>
        </div>
        <button className="btn" type="button" title="사이트에서 새로 생긴 것이 있는지 확인하고 받습니다 (프로그램이 켜져 있는 동안 주기적으로도 확인합니다)." onClick={() => setSyncing(true)}>
          <RefreshCw size={15} /> 업데이트
        </button>
      </div>
      <div className="sub-row">
        <p className="sub">{video ? "썸네일을 누르면 동영상을 만든 프롬프트를 볼 수 있어요." : "그림을 누르면 만들 때 쓴 프롬프트를 볼 수 있어요."}</p>
        <ItemToolbar query={query} onQuery={setQuery} placeholder="제목·프롬프트 검색" sort={sort} onSort={setSort} onSlide={shown.length > 0 ? () => setSliding(true) : undefined} />
      </div>
      {shown.length === 0 ? (
        <p className="muted">{items.length === 0 ? "아직 가져온 항목이 없습니다. (자동 업데이트는 갤러리와 RunningHub만 연결되어 있습니다.)" : "조건에 맞는 항목이 없습니다. 검색어를 바꿔 보세요."}</p>
      ) : (
        <div className="thumbs square lib-grid">
          {shown.map((item) => {
            const starred = favorites.has(star(item));
            return (
              <div className="media-item" key={item.rel}>
                <button type="button" title={item.title} onClick={() => setOpen(item)}>
                  <img src={fileUrl(src, item, "thumb")} alt={item.title} loading="lazy" decoding="async" />
                </button>
                <button className={`fav-star${starred ? " on" : ""}`} type="button" aria-label={starred ? "즐겨찾기 빼기" : "즐겨찾기"} aria-pressed={starred} title={starred ? "즐겨찾기 빼기" : "즐겨찾기"} onClick={() => favorites.toggle(star(item))}>
                  <Star size={15} fill={starred ? "currentColor" : "none"} />
                </button>
                <div className="item-tools">
                  <button className="icon-btn" type="button" disabled={!item.prompt || video} title={video ? "동영상은 보내기(T2V)로 만듭니다." : item.prompt ? "같은 프롬프트로 새로 만듭니다 (T2I, 새 그림이 추가됩니다)." : "프롬프트 기록이 없습니다."} aria-label="다시 만들기" onClick={() => void again(item)}>
                    <RefreshCw size={14} />
                  </button>
                  {(!video || meta.file === "video") && (
                    <button className="icon-btn" type="button" title="확대 (이미지 라이브러리로 가져와 확대합니다)" aria-label="확대" onClick={() => void enlarge(item)}>
                      <Maximize2 size={14} />
                    </button>
                  )}
                  <button className="icon-btn" type="button" disabled={!item.prompt} title={item.prompt ? sendTitle : "프롬프트 기록이 없습니다."} aria-label="보내기" onClick={() => send(item)}>
                    <Send size={14} />
                  </button>
                  <button className="icon-btn" type="button" title="삭제" aria-label="삭제" onClick={() => remove(item)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {enlarging && <UpscaleHost projectId={IMAGE_LIBRARY} path={enlarging.path} kind={enlarging.kind} jobTick={jobTick} notify={notify} onClose={() => setEnlarging(null)} />}
      {syncing && <SyncDialog notify={notify} onClose={() => setSyncing(false)} />}
      {sliding && (
        <Slideshow
          slides={shown.map((item) => ({ id: item.rel, url: fileUrl(src, item, meta.file === "video" ? "thumb" : "file") }))}
          onDelete={(rel) => {
            const item = items.find((entry) => entry.rel === rel);
            return item ? trashItem(item) : Promise.resolve();
          }}
          onClose={() => setSliding(false)}
        />
      )}
      {open && styling && <StyleDialog record={styling} thumb={fileUrl(src, open, "thumb")} notify={notify} onClose={() => setStyling(null)} />}
      {open && (
        <PromptViewer
          title={open.title}
          src={fileUrl(src, open)}
          video={meta.file === "video"}
          text={open.prompt || "(프롬프트 기록이 없습니다.)"}
          onClose={() => {
            setOpen(null);
            setStyling(null);
          }}
          actions={
            <>
              {open.prompt && (
                <>
                  <select aria-label="담을 분류" value={group} onChange={(event) => setGroup(event.target.value)}>
                    {ascending(groups, (item) => item.label).map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                  <button
                    className="btn"
                    type="button"
                    onClick={() =>
                      api<{ added: number }>("POST", "/api/prompt-library", { group, title: open.title.slice(0, 40), text: open.prompt })
                        .then((result) => notify(result.added ? "프롬프트 라이브러리에 담았습니다." : "이미 라이브러리에 있는 프롬프트입니다."))
                        .catch((e) => notify(e instanceof ApiError ? e.message : "담지 못했습니다."))
                    }
                  >
                    <BookmarkPlus size={15} /> 프롬프트 라이브러리에 담기
                  </button>
                </>
              )}
              {!video && (
                <button className="btn" type="button" title="이 그림에서 읽을 수 있는 모델, 고급 값, 시드, LoRA를 스타일로 저장합니다. 그림에 없는 값은 비워 둡니다." onClick={() => void styleFrom(open)}>
                  <Palette size={15} /> 스타일 추가하기
                </button>
              )}
            </>
          }
        >
          {(open.model || open.date) && <p className="muted" style={{ margin: "8px 0" }}>{[open.date, open.model].filter(Boolean).join(" · ")}</p>}
          <InfoTable info={open.info} />
        </PromptViewer>
      )}
    </div>
  );
}
