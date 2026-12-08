// The ways a picture can be enlarged (server and pop-up share this list). `node` and `field` say where ComfyUI lists the
// choices of the "model" of a workflow; `fixed` is a workflow whose model is part of its node; `preferred` are the choices
// (first match) the pop-up starts with.
// The model files offered by the "model" workflows (those installed in ComfyUI's upscale_models), with what each is good for.
// Compared on one picture (face, clothes, small text): general-x4v3 is the fastest (~2 s), the two DAT models are the best (~25 s).
// `weight` orders the list from light to heavy (the older ESRGAN files are 2).
export const MODEL_PRESETS = [
  { match: "realesr-general-x4v3", weight: 1, label: "빠름 · Real-ESRGAN general x4v3 (가볍고 빠름)" },
  { match: "4x-UltraSharpV2", weight: 3, label: "고화질 · UltraSharp V2 (비상업 라이선스)" },
  { match: "4xRealWebPhoto_v4_dat2", weight: 4, label: "고화질 · RealWebPhoto v4 DAT2 (상업 사용 가능)" },
];

// Files replaced by a preset (UltraSharp V2 replaces V1): still on disk, no longer offered.
export const REPLACED_MODELS = ["4xUltrasharp_"];

export const UPSCALE_WORKFLOWS = [
  { id: "rtx", label: "RTX 2패스 (Deblur → High Bitrate)", modelLabel: "사용할 모델", fixed: "RTX VFX (Deblur Ultra + High Bitrate High)" },
  { id: "srfp", label: "SRFPTyp 이미지 업스케일러 (RTX 복원)", modelLabel: "복원 방식", node: "SRFPTypImageUpscaler", field: "restore_mode", preferred: ["Deblur Low"] },
  { id: "model", label: "업스케일 모델 (ESRGAN 계열)", modelLabel: "사용할 모델", node: "UpscaleModelLoader", field: "model_name", presets: MODEL_PRESETS, preferred: ["realesr-general-x4v3", "4x-UltraSharpV2"] },
  { id: "zimage", label: "모델 확대 + Z-Image Turbo 다듬기", modelLabel: "확대 모델 (다듬기는 Z-Image Turbo)", node: "UpscaleModelLoader", field: "model_name", presets: MODEL_PRESETS, preferred: ["realesr-general-x4v3", "4x-UltraSharpV2"] },
  { id: "seedvr2", label: "SeedVR2 (확산 모델 복원)", modelLabel: "SeedVR2 DiT 모델", node: "SeedVR2LoadDiTModel", field: "model", preferred: ["seedvr2_ema_3b_fp8", "seedvr2_ema_3b"] },
];

export const UPSCALE_IDS = UPSCALE_WORKFLOWS.map((workflow) => workflow.id);

/**
 * What the model list of a workflow shows: [{ value, label }]: the installed presets first (by their labels), then every other file.
 */
export function upscaleOptions(workflowId, names) {
  const presets = UPSCALE_WORKFLOWS.find((item) => item.id === workflowId)?.presets ?? [];
  const shown = presets.map((preset) => ({ value: names.find((name) => name.includes(preset.match)), label: preset.label, weight: preset.weight })).filter((item) => item.value);
  // The older files stay in the list after the presets.
  const rest = names.filter((name) => !shown.some((item) => item.value === name) && !REPLACED_MODELS.some((part) => name.includes(part))).map((name) => ({ value: name, label: name, weight: 2 }));
  // Light to heavy; the same weight keeps its order.
  return [...shown, ...rest].sort((a, b) => a.weight - b.weight).map(({ value, label }) => ({ value, label }));
}

/** The choice a workflow starts with among the installed ones: the first preferred match, else the first one ("" for none). */
export function defaultUpscaleModel(workflowId, names) {
  const workflow = UPSCALE_WORKFLOWS.find((item) => item.id === workflowId);
  if (workflow?.fixed) return workflow.fixed;
  return (workflow?.preferred ?? []).map((part) => names.find((name) => name.includes(part))).find(Boolean) ?? names[0] ?? "";
}
