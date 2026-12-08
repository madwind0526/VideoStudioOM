// The video models. A clip is made by the tool the chosen model has for its kind (`tools`: t2v, i2v, fl2v, s2v, r2v). A model whose
// tools are not connected yet is `ready: false`: it can be chosen in the settings, but making a clip with it says so instead of failing
// somewhere deep in a tool. To add a model: write its tools (server/engine/tools.mjs, ALLOWED_TOOLS in server/job-inputs.mjs), list them
// here and set `ready`.
export const VIDEO_MODELS = [
  {
    id: "minimax-h3-turbo",
    label: "MiniMax H3 Turbo",
    ready: true,
    tools: { t2v: "h3_local_video", i2v: "h3_local_video", fl2v: "h3_local_video", s2v: "h3_local_video", r2v: "h3_reference_video" },
    note: "지금 연결된 영상 모델입니다 (글, 첫 이미지, 첫·끝 이미지, 음성, 참조 영상).",
  },
  {
    id: "ltx-2.5",
    label: "LTX 2.5 (후보 · 준비 중)",
    ready: false,
    tools: {},
    note: "후보 모델입니다. 아직 도구가 연결되지 않아서 고르면 영상을 만들 수 없다고 알려 줍니다.",
  },
];

export const VIDEO_MODEL_IDS = VIDEO_MODELS.map((model) => model.id);
export const DEFAULT_VIDEO_MODEL = VIDEO_MODELS[0].id;

/** The model of an id (the first one for an unknown id, as an old settings file may name one that no longer exists). */
export const videoModelOf = (id) => VIDEO_MODELS.find((model) => model.id === id) ?? VIDEO_MODELS[0];

/** The tool that makes a clip of `kind` with the model, or null. */
export const videoToolFor = (id, kind) => videoModelOf(id).tools[kind] ?? null;
