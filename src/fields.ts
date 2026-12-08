import {
  AUDIO_SOURCES,
  IMAGE_MODELS,
  MUSIC_FORMATS,
  UPSCALES,
  VIDEO_CODECS,
  VIDEO_MODES,
} from "../shared/settings.mjs";
import { VIDEO_MODELS } from "../shared/videoModels.mjs";

export type FieldKind = "select" | "segmented" | "number" | "text" | "textarea" | "bool" | "size" | "chain";

export interface FieldDef {
  path: string;
  label: string;
  kind: FieldKind;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  /** Shown (muted) in an empty text field: the default that applies when it stays empty. */
  placeholder?: string;
  wide?: boolean;
}

const options = (values: readonly string[], labels: Record<string, string> = {}) =>
  values.map((value) => ({ value, label: labels[value] ?? value }));

const VIDEO_MODE_LABELS = { T2V: "T2V 텍스트 → 영상", I2V: "I2V 첫 이미지 → 영상", FL2V: "FL2V 첫+끝 이미지", R2V: "R2V 참조 영상/이미지", LIPSYNC: "립싱크 (인물 참조 + 음악)" };
const AUDIO_LABELS = { input: "입력한 노래", songyue: "SongYUE2로 생성", h3: "H3 자체 오디오", s2v: "S2V (대사 오디오 → 영상)" };
const IMAGE_LABELS = { "krea2-turbo": "Krea 2 Turbo", "zimage-turbo": "Z-Image Turbo", "qwen-image-2512": "Qwen Image 2512", "flux2-klein": "Flux.2 klein", "minimax-h3-image": "MiniMax H3 Image" };
const CODEC_LABELS = { h264: "H.264 (CPU)", h265: "H.265 (CPU)", nvenc_h264: "H.264 (NVENC)", nvenc_h265: "H.265 (NVENC)", nvenc_av1: "AV1 (NVENC)" };
const UPSCALE_LABELS = { "rtx-2pass": "RTX 2패스", none: "없음", lanczos: "Lanczos" };

export const FIELDS: Record<string, FieldDef> = {};
const add = (def: FieldDef) => {
  FIELDS[def.path] = def;
};

add({ path: "defaults.customSize.generate", label: "생성 크기", kind: "size", hint: "영상 모델이 만드는 크기(가로 × 세로, 32의 배수). 지금은 이 크기가 그대로 완성 크기입니다." });
add({ path: "defaults.durationSeconds", label: "목표 길이(초)", kind: "number", min: 2, max: 600, step: 1 });
add({ path: "defaults.videoMode", label: "영상 모드", kind: "select", options: options(VIDEO_MODES, VIDEO_MODE_LABELS) });
add({ path: "defaults.audioSource", label: "오디오 원천", kind: "select", options: options(AUDIO_SOURCES, AUDIO_LABELS) });
add({ path: "defaults.imageModel", label: "이미지 모델", kind: "select", options: options(IMAGE_MODELS, IMAGE_LABELS) });

add({ path: "video.model", label: "영상 모델", kind: "select", options: VIDEO_MODELS.map((model) => ({ value: model.id, label: model.label })), hint: "영상을 만드는 모델입니다. 지금은 MiniMax H3만 연결되어 있고, 준비 중인 모델을 고르면 영상을 만들 때 알려 줍니다." });
add({ path: "video.upscale", label: "확대 방식", kind: "select", options: options(UPSCALES, UPSCALE_LABELS) });
add({ path: "video.seamRampSeconds", label: "이음새 색 보정 구간(초)", kind: "number", min: 0.5, max: 10, step: 0.5, hint: "이어 붙일 때 각 구간의 시작 색을 앞 구간 끝에 맞춘 뒤, 이 시간에 걸쳐 원래 색으로 되돌립니다." });
add({ path: "video.codec", label: "영상 저장 방식", kind: "select", options: options(VIDEO_CODECS, CODEC_LABELS), hint: "이어 붙인 영상과 내보내기의 기본 코덱입니다. NVENC는 이 PC의 ffmpeg가 지원할 때만 됩니다." });
add({ path: "video.freeVramWhenIdle", label: "작업이 끝나면 VRAM 자동 비우기", kind: "bool", hint: "대기 중인 작업이 없어지면 ComfyUI가 들고 있는 모델을 내려 VRAM을 비웁니다. 다음 작업은 모델을 다시 올리느라 처음에 조금 더 걸립니다." });
add({ path: "video.tiled", label: "타일 방식(R2V 고화질)으로 만들기", kind: "bool", hint: "켜면 글(T2V), 첫 이미지(I2V), 첫·끝 이미지(FL2V), 참조(R2V) 영상을 모두 Deno R2V 16GB Tiled 방식으로 만듭니다: 절반 크기에서 Pika LoRA로 6스텝, 잠재 공간 2배 확대, 마지막 1스텝은 타일 샘플러(메모리 최적화·텍스트 인코더 해제). 끄면 지금의 로컬 방식입니다. 움직임 이어받기(Chain)와는 같이 쓸 수 없습니다. 영상을 만들 때 폼의 체크박스로 한 번씩 바꿀 수도 있습니다." });
add({ path: "video.continueMode", label: "이어붙이기 방식", kind: "select", options: [{ value: "frame", label: "마지막 그림 (기본)" }, { value: "motion", label: "모션 이어받기 (Chain)" }], hint: "앞 클립에 이어지는 클립을 만드는 방법입니다. 마지막 그림: 앞 클립의 마지막 그림 한 장에서 시작합니다. 모션 이어받기: 앞 클립의 마지막 39프레임과 소리를 이어받아 움직임이 끊기지 않게 합니다(참조 영상(R2V), 이미지→영상(I2V), 소리(S2V) 클립에 적용, 첫·끝 이미지(FL2V)는 항상 마지막 그림. 앞 클립도 같은 방식으로 만들어야 하고 Rev0 ComfyUI에서 돕니다. 이어지는 클립은 겹친 만큼 길게 만든 뒤 잘라 냅니다)." });
add({ path: "video.finalFps", label: "최종 FPS", kind: "number", min: 12, max: 60, step: 1, hint: "생성은 24fps, 최종 파일에서 변환합니다." });

add({ path: "audio.musicFormat", label: "노래 저장 형식", kind: "select", options: options(MUSIC_FORMATS) });
add({ path: "audio.voice.tool", label: "음성 도구", kind: "text" });
add({ path: "audio.voice.name", label: "음성 이름", kind: "text" });
add({ path: "audio.voice.language", label: "음성 언어", kind: "text" });

add({ path: "llm.chain", label: "폴백 순서", kind: "chain", wide: true, hint: "선택한 LLM이 실패하면 아래 순서대로 다음 것을 씁니다." });
add({ path: "llm.model", label: "LLM 모델 이름", kind: "text", placeholder: "비워 두면 CLI의 기본 모델", wide: true });
add({ path: "llm.ollama.endpoint", label: "연결 주소", kind: "text", wide: true });
add({ path: "llm.ollama.model", label: "LLM 모델 이름", kind: "text", placeholder: "예: gemma4:latest", wide: true });
add({ path: "llm.sheetPrompt", label: "캐릭터 시트 프롬프트 (system prompt)", kind: "textarea", wide: true, placeholder: "비워 두면 기본 프롬프트(server/prompts/character-sheet.md)를 씁니다.", hint: "등장인물의 캐릭터 시트 이미지 프롬프트를 LLM이 쓸 때 지시로 주는 글입니다. 바꾸면 다음 프롬프트 만들기부터 적용됩니다." });
add({ path: "llm.timeoutSec", label: "호출 제한 시간(초)", kind: "number", min: 30, max: 900, step: 10 });

add({ path: "connections.songyueUrl", label: "SongYUE2 연결 주소", kind: "text", wide: true });
add({ path: "connections.comfyUrl", label: "ComfyUI 연결 주소", kind: "text", wide: true, hint: "이미지, 영상, 확대를 모두 하는 하나의 ComfyUI입니다." });
add({ path: "connections.songyueDir", label: "SongYUE2 폴더", kind: "text", wide: true, hint: "음악, 효과음, 음성 엔진(SongYUE2)을 켤 때 씁니다." });
add({ path: "connections.comfyDir", label: "ComfyUI 폴더", kind: "text", wide: true, hint: "ComfyUI가 꺼져 있으면 이 폴더(Rev0 portable)에서 켭니다. 결과는 이 폴더의 ComfyUI/output에서 읽습니다." });
add({ path: "connections.ffmpegPath", label: "ffmpeg 경로", kind: "text", wide: true, placeholder: "PATH의 ffmpeg" });
add({ path: "storage.projectsDir", label: "프로젝트 폴더", kind: "text", wide: true, placeholder: "projects", hint: "바꾸면 서버를 다시 시작해야 새 폴더를 지켜봅니다." });
add({ path: "storage.inputDir", label: "입력 폴더", kind: "text", wide: true, placeholder: "input", hint: "가져올 노래, 참조 이미지·영상을 두는 곳입니다." });
add({ path: "storage.outputDir", label: "출력 폴더", kind: "text", wide: true, placeholder: "output", hint: "내보낸 완성본이 저장되는 곳입니다." });

/** Settings that can be overridden for one project from the collapsed area of the start page. */
export const PROJECT_ONLY_PATHS = ["video.model", "video.codec", "video.upscale", "video.finalFps", "audio.musicFormat"];

export function getIn(object: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((node, key) => (node !== null && typeof node === "object" ? (node as Record<string, unknown>)[key] : undefined), object);
}

/** Immutable set: returns a copy of `object` with `value` at the dotted `path`. */
export function setIn(object: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  const [head, ...rest] = path.split(".");
  const child = rest.length === 0 ? value : setIn((object[head] as Record<string, unknown> | undefined) ?? {}, rest.join("."), value);
  return { ...object, [head]: child };
}

/** Dotted paths whose values differ between two settings trees (arrays compared by content). */
export function changedPaths(before: unknown, after: unknown, paths: string[]): string[] {
  return paths.filter((path) => JSON.stringify(getIn(before, path)) !== JSON.stringify(getIn(after, path)));
}
