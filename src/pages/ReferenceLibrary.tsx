import { Maximize2, Play, Send, Star } from "lucide-react";
import { useState } from "react";
import { api, ApiError } from "../api";
import Lightbox, { stepIn } from "../components/Lightbox";
import { useFavorites } from "../components/LibraryBrowser";
import ReferenceGrid, { coverOf, refUrl, useCatalog, type RefItem, type RefKind } from "../components/ReferenceGrid";
import Slideshow from "../components/Slideshow";
import type { Handoff } from "../handoff";
import { ANGLES } from "../../shared/board.mjs";

export const REF_LABELS: Record<RefKind, string> = { pose: "Pose", costume: "의상", portrait: "초상", character: "캐릭터 카드" };

/** A library shelf of reference pictures: look, star, show as slides, or send one to "참조후 재생성". */
export default function ReferenceLibrary({ kind, notify, onSend }: { kind: RefKind; notify: (text: string) => void; onSend: (handoff: Handoff) => void }) {
  const catalog = useCatalog();
  const favorites = useFavorites("_images");
  const [shown, setShown] = useState<RefItem[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [sliding, setSliding] = useState(false);
  const [starred, setStarred] = useState(false);
  const [angle, setAngle] = useState("front");
  const [look, setLook] = useState<"file" | "line" | "depth">("file");

  if (!catalog) return <p className="muted" style={{ padding: 24 }}>자료를 읽는 중입니다...</p>;
  const star = (item: RefItem) => `ref:${kind}/${item.id}`;
  // A pose shows the chosen angle (and its line drawing or depth picture); a pose without that angle shows its front.
  const picture = (item: RefItem) => {
    if (kind !== "pose") return coverOf(item);
    const view = item.angles?.[angle];
    return (view && (view[look] || view.file)) || coverOf(item);
  };
  const paths = shown.map(picture);
  const send = (item: RefItem) =>
    api<{ path: string }>("POST", "/api/reference/use", { rel: picture(item) })
      .then(({ path }) => onSend({ kind: "image", tab: "ref", prompt: item.keywords ?? "", image: path }))
      .catch((e) => notify(e instanceof ApiError ? e.message : "보내지 못했습니다."));

  return (
    <div className="page">
      <div className="page-head tight">
        <div>
          <div className="kicker">라이브러리</div>
          <h1>
            {REF_LABELS[kind]}
            <span className="count">{catalog[kind].length}</span>
          </h1>
        </div>
        <button className="btn" type="button" disabled={shown.length === 0} onClick={() => setSliding(true)}>
          <Play size={15} /> 슬라이드
        </button>
      </div>
      {catalog.myFolder && (
        <p className="hint">
          내 그림은 {catalog.myFolder}\{kind} 폴더에 넣으세요. 하위 폴더 이름이 분류가 되고, 지우면 목록에서도 빠집니다.
        </p>
      )}
      <ReferenceGrid
        key={kind}
        items={catalog[kind]}
        only={starred ? (item) => favorites.has(star(item)) : undefined}
        onShown={setShown}
        extra={
          <>
            {kind === "pose" && (
              <>
                <select aria-label="방향(각도)" value={angle} onChange={(event) => setAngle(event.target.value)}>
                  {ANGLES.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <select aria-label="그림 종류" value={look} onChange={(event) => setLook(event.target.value as typeof look)}>
                  <option value="file">3D 마네킹</option>
                  <option value="line">선화</option>
                  <option value="depth">깊이(depth)</option>
                </select>
              </>
            )}
            <label className="row" style={{ gap: 4 }}>
              <input type="checkbox" checked={starred} onChange={(event) => setStarred(event.target.checked)} /> 좋아요만
            </label>
          </>
        }
        card={(item) => {
          const on = favorites.has(star(item));
          return (
            <div className="media-item" key={item.id}>
              <button type="button" title={`${item.name} · ${item.category}`} onClick={() => setOpen(picture(item))}>
                <img src={refUrl(picture(item), "thumb")} alt={item.name} loading="lazy" decoding="async" style={{ objectFit: "contain" }} />
              </button>
              <button className={`fav-star${on ? " on" : ""}`} type="button" aria-label={on ? "좋아요 빼기" : "좋아요"} aria-pressed={on} onClick={() => favorites.toggle(star(item))}>
                <Star size={15} fill={on ? "currentColor" : "none"} />
              </button>
              <div className="item-tools">
                <button className="icon-btn" type="button" title="크게 보기" aria-label="크게 보기" onClick={() => setOpen(picture(item))}>
                  <Maximize2 size={14} />
                </button>
                <button className="icon-btn" type="button" title="참조후 재생성(R2I)으로 보내기" aria-label="R2I로 보내기" onClick={() => void send(item)}>
                  <Send size={14} />
                </button>
              </div>
              <span className="hint">{item.name}</span>
            </div>
          );
        }}
      />
      {open && <Lightbox src={refUrl(open)} alt={open} onClose={() => setOpen(null)} onStep={stepIn(paths, open, setOpen)} />}
      {sliding && <Slideshow slides={paths.map((path) => ({ id: path, url: refUrl(path) }))} onClose={() => setSliding(false)} />}
    </div>
  );
}
