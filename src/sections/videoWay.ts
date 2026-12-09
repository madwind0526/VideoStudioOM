/** The way a project makes its clips (one for the whole project; it is chosen in the title tab and then fixed). */
export const MODE_NAMES: Record<string, string> = { t2v: "T2V 글만", i2v: "I2V 첫 이미지", fl2v: "FL2V 첫·끝 이미지", r2v: "R2V 참조 이미지·영상", lipsync: "립싱크 참조 이미지+음악", s2v: "S2V 첫 이미지+대사 오디오" };
/** The ways in the order of the selector. */
export const PROJECT_MODES = ["t2v", "i2v", "fl2v", "r2v", "lipsync", "s2v"] as const;
/** The project's way as the selector names it (lip sync and S2V are settings of their own: the video mode LIPSYNC, the audio source s2v). */
export const projectModeOf = (defaults: { videoMode: string; audioSource: string }): string => (defaults.audioSource === "s2v" ? "s2v" : (PROJECT_MODES.find((item) => item === defaults.videoMode.toLowerCase()) ?? "r2v"));
/** The settings that make the project follow `next`; leaving S2V puts the audio source back to "input". */
export const modePatch = (next: string, now: { audioSource: string }) => (next === "s2v" ? { audioSource: "s2v" } : { videoMode: next.toUpperCase(), audioSource: now.audioSource === "s2v" ? "input" : now.audioSource });
/** The way can be chosen until the scenario exists or a clip is made; after that it is fixed. */
export const wayIsFixed = (scenarioDone: boolean, clipCount: number) => scenarioDone || clipCount > 0;
