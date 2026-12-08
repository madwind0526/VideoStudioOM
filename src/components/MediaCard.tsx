import { Maximize2, RefreshCw, Star, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { ApiError, type MediaFile } from "../api";
import { deleteMedia } from "../sections/mediaJobs";
import type { SectionProps } from "../sections/types";
import type { Favorites } from "./LibraryBrowser";

/**
 * A card of a made picture or clip: the star at the top left, "다시 만들기" / enlarge / delete at the top right (the same icons
 * everywhere pictures and clips are listed). `media` is what is shown (a picture, a player); `children` goes under it.
 */
export default function MediaCard({ props, file, favorites, media, onEnlarge, onAgain, children }: { props: SectionProps; file: MediaFile; favorites: Favorites; media: ReactNode; onEnlarge?: () => void; onAgain?: () => void; children?: ReactNode }) {
  const { project, notify, onJobsChanged } = props;
  const starred = favorites.has(file.path);
  return (
    <div className="pl-card">
      {media}
      <div className="pl-tools left">
        <button type="button" className={starred ? "on" : undefined} title={starred ? "즐겨찾기 빼기" : "즐겨찾기"} aria-label={starred ? "즐겨찾기 빼기" : "즐겨찾기"} aria-pressed={starred} onClick={() => favorites.toggle(file.path)}>
          <Star size={14} fill={starred ? "currentColor" : "none"} />
        </button>
      </div>
      <div className="pl-tools">
        {onAgain && (
          <button type="button" title="같은 설정으로 새로 만듭니다 (새 파일이 추가됩니다)." aria-label="다시 만들기" onClick={onAgain}>
            <RefreshCw size={14} />
          </button>
        )}
        {onEnlarge && (
          <button type="button" title="확대 (방법을 고릅니다)" aria-label="확대" onClick={onEnlarge}>
            <Maximize2 size={14} />
          </button>
        )}
        <button
          type="button"
          title="삭제"
          aria-label="삭제"
          onClick={() => {
            if (window.confirm("이 파일을 휴지통으로 보낼까요?")) deleteMedia(project.id, file.path).then(() => onJobsChanged()).catch((e) => notify(e instanceof ApiError ? e.message : "지우지 못했습니다."));
          }}
        >
          <Trash2 size={14} />
        </button>
      </div>
      {children}
    </div>
  );
}
