import { createContext } from "react";

/** Set by the working-files tab around each part (images, audio, clips) so the part's own header can show the fold button. */
export const FoldContext = createContext<{ folded: boolean; toggle: () => void } | null>(null);
