import { RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

/** The title of a make screen with a refresh icon beside it: it clears everything typed or chosen on the screen. */
export default function ResetTitle({ children, onReset }: { children: ReactNode; onReset: () => void }) {
  return (
    <h2 style={{ display: "flex", alignItems: "center", gap: 10 }}>
      {children}
      <button className="icon-btn" type="button" aria-label="화면 초기화" title="이 화면에 입력하고 고른 것을 모두 지우고 처음 상태로 되돌립니다." onClick={onReset}>
        <RefreshCw size={16} />
      </button>
    </h2>
  );
}
