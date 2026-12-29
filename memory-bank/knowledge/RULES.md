# Rules

> 이 프로젝트의 규칙과 컨벤션. 모든 sub-agent가 반드시 따라야 함.

## G-01: 코드 주석은 영어만 사용 (MANDATORY)

**규칙:** 모든 코드 주석(`//`, `/* */`, `///`)은 영어로 작성. 한글 주석 금지.
**이유:** 소스 파일 내 한글은 인코딩 문제 및 빌드 오류를 유발할 수 있음.
**적용 시점:** 코드 작성 또는 수정 시 항상. UI 텍스트(사용자에게 보이는 문자열)는 한국어 유지.

<!-- 예시 형식:

## [규칙 이름]

**규칙:** [한 줄 요약]
**이유:** [왜 이 규칙이 필요한가]
**적용 시점:** [언제 이 규칙이 발동되나]

-->

## P-01: 창작 텍스트는 LLM 텍스트 호출로, OpenMontage는 제작 도구로 (MANDATORY)

**규칙:** 줄거리, 시나리오(scene_plan), 대본(script)은 MusicAutomation 방식의 LLM 텍스트 호출(claude-cli → codex-cli → opencode-cli → ollama 체인)로 만든다. 단계마다 사람이 검토/수정/승인하고, 수정본이 다음 단계의 입력이 된다. OpenMontage는 이미지/영상/음성/음악/합성 도구로만 쓴다. 도구 권한을 가진 에이전트가 파이프라인을 돌리게 하지 않는다.
**이유:** 사용자 결정(2026-10-19, 개정). 이전 규칙(에이전트 CLI가 OpenMontage 파이프라인을 수행)은 스파이크(docs/spike-agent.md)에서 허용 목록으로 임의 코드 실행을 막지 못하는 것이 확인되어 폐기. 텍스트 호출은 권한이 필요 없고 MusicAutomation에서 검증됨.
**적용 시점:** 시나리오/스토리보드/영상 단계를 구현할 때 항상.

## P-02: LLM 호출 규칙

**규칙:** 텍스트 호출은 중립 디렉터리(os.tmpdir())에서 실행하고 프롬프트는 stdin으로 전달한다. 모델 지시는 영어로, 생성 결과(줄거리/대본)는 한국어로 요청한다. 구조화 출력(scene_plan, script)은 OpenMontage 스키마로 검증하고, 실패하면 이유를 알려 최대 3번 다시 요청한다.
**이유:** 전역 KB `claude-cli-subprocess-context-bleed.md` - 프로젝트 CLAUDE.md의 페르소나가 답변을 오염시킴. MusicAutomation에서 LLM이 필드를 비우거나 형식을 어기는 일이 확인됨(금지 규칙은 LLM이 지키지 않으므로 검증과 재요청으로 처리).

## P-03: Node가 Python을 spawn할 때

**규칙:** `PYTHONUTF8=1`, `PYTHONIOENCODING=utf-8`을 항상 설정한다.
**이유:** 전역 KB `python-subprocess-cp949-crash.md` - 한글 로케일에서 조용히 실패(종료코드 0).

## P-04: 포트와 프로세스

**규칙:** 포트는 `E:\Claude\PORTS.md`에서만 배정(백엔드 4314, 프론트엔드 5184). Vite는 `strictPort: true`. 백엔드는 dev에서 `node --watch`로 실행한다.
**이유:** 전역 KB `node-backend-no-hot-reload.md`, `windows-port-reclaim-so-reuseaddr.md`.

## ComfyUI workflow and generation contracts

- Treat ComfyUI UI workflows (`nodes`/`links`), API workflows (node IDs with `class_type`), and Flagship plans (`settings`/`references`/`scenes`/`clips`) as separate formats. Convert explicitly at import boundaries.
- Keep source audio used for final mux separate from model-conditioning audio when exact speech continuity matters.
- Report custom-node registration/static-asset checks separately from model, CUDA, GPU inference, and output-quality checks.
- Validate ComfyUI installations with `main.py --cpu --offline --quick-test-for-ci`; use `--disable-all-custom-nodes --whitelist-custom-nodes <folder>` for isolated binary-node loading when needed.

## Regeneration safety

- Preserve the current media file and its recipe as a revision until replacement output completes successfully.
- If a regenerated clip feeds later clips through image or AV context, mark dependent outputs stale through the next independent boundary.
- Lock output geometry and FPS after the first dependent video result, or branch the project before changing them.


## Flush 2026-11-05 (scene flow, picture description, continuation)

- The app's per-clip colour match worsens seams (a new clip starts ~5% darker than the previous end); use seam colour correction with a ramp instead
- The CSS class `row` had no rule since P1, so every `className="row"` (button groups, option labels, LoRA rows) was a plain block and its `gap` did nothing; it is now a flex row (gap 10). Use `.opts` for option checkboxes/selects and `.btn-row` for button groups; project sections share one column (`.section` max 960px)
- One ComfyUI since 2026-11-06 (Rev0, 8188). Since 2026-11-15 the settings have only `connections.comfyUrl` and `connections.comfyDir` (the Rev0 folder: where it is started from and where `ComfyUI/output` is read); `refUrl`/`refDir`, the "ref" service and `video.model` were removed. `serviceSpecs` has only `songyue` and `comfy`. (Before: two servers, 8190 SongYUE2 and 8188 Rev0.)
- Video size = pixel budget (0.5/1/2/3/4 M) x aspect ratio; generate size is about 0.3 M pixels at the same ratio, every side a multiple of 32. Settings keys `defaults.sizeMegapixels` and `defaults.aspect` ("custom" uses customSize) replaced `defaults.sizeId`
- Size settings: `defaults.sizeMegapixels` x one wide ratio (`defaults.aspect`: 16x9, 21x9, 4x3, 5x4, 1x1 or custom) x `defaults.orientation` (landscape/portrait, turns the ratio around)
- Picture names follow the scene number (`<n>-1` first, `<n>-2` last), so adding, deleting or moving a scene renames them: on save the screen computes `pictureMoves` (shared/scenes.mjs) from the saved and the edited scene list and calls `POST /api/projects/:id/arrange` (`versions.arrange`). Copies keep the file time (clips are not marked out of date), whatever stood at a spot is put into `assets/versions` (nothing deleted), clip records get the new first/last names; a picture shared by two clips is copied for both
- How clips are made is the PROJECT's video mode (start page `defaults.videoMode`: R2V default since 2026-12-08 (FL2V before), T2V, I2V, FL2V; audio source S2V gives S2V), not a per-scene choice. `defaultMode`/`withProjectMode` (shared/scenes.mjs) put it into the scene options under the key `*` (never saved); a scene's `mode` in `scene_opts.json` still overrides but has no UI. fl2v: first+last picture, a connected clip shares the picture; t2v/i2v/s2v (chain): a picture only where a chain starts (first clip or a clip not connected), a connected clip starts from the last frame of the clip before (`first_frame_video_path` of h3_local_video, remade together by `chainFrom`); t2v makes that picture from text (Krea), i2v/s2v from the reference pictures of the scene (`editRefs`, Qwen); s2v always uses the song; r2v: references. The `type` field of scene_plan.json is kept in the file but nothing reads it
- Setting `video.continueMode` ("frame" default, "motion") decides how a clip that continues another is made, for ALL clips (no per-scene choice). "motion" applies to R2V, I2V and S2V clips and runs them on Rev0 (8188); a clip whose clip before has no `.latent` falls back to the last picture (reason in `data.continue_mode`); FL2V (first + last picture) always keeps the last-picture way)
- Choice lists (select boxes, model lists, groups, formats, LoRA and file names) are always shown in A-Z ascending order of the visible text: use `ascending(list, label)` from `src/sortOptions.ts` (numbers by value, Latin before Korean). Only the display is sorted: the default of a list stays what the code says (e.g. the first model of the registry), and lists with a fixed meaning (sizes, aspect ratios, sort order buttons, job states) keep their own order. (user rule, 2026-11-08)
- Video way (2026-12-08): ONE way for the whole project, chosen in the editor tab (`영상 방식`), not per clip. T2V: no picture at all (a connected clip continues from the last frame of the clip before). I2V: first picture. FL2V: first + last. R2V: reference pictures (each with a ROLE: identity, clothing, pose, background, prop, style, anchor; `refRoles` in `scene_opts.json`, told to the prompt maker as `[ROLE: ...]`, rules in `server/prompts/h3-ref-video.md`) and an optional reference video. S2V (`audioSource: s2v`): first picture + the scene's SPOKEN audio (`opts[scene].audio` or `assets/audio/<script section>.wav`), never the music. Lip sync (`videoMode: LIPSYNC`, shared/scenes.mjs `isLipSync`): R2V pictures + the project's music (`usesSong` for every scene) and `LIP_SYNC_PHRASE` (mediaJobs.ts) is always added to the prompt.
- Overlays (editor tab, P1 row): `studio/overlays.json`, positions and sizes are FRACTIONS of the picture (text size = fraction of the height, picture size = fraction of the width) so the preview (container units in `OverlayLayer`) and the export (`server/overlays.mjs`: text as an ASS file with `ASS_LINE_FACTOR` 1.33 for Malgun Gothic, pictures as looped inputs + `overlay` with `shortest=1` and `-t` of the video length) agree at any size. Times are seconds of the JOINED video (`renders/final.mp4`) as the timeline shows it (sum of the planned clip lengths): a join with `overlapSeconds` shifts later clips earlier, so overlay times can drift from the real picture.
- Editor drafts (2026-12-08): the video trims (`studio/trims.json`, used by the join), longer scene lengths, the order of the scenes and the overlays are a DRAFT in the editor until "적용" is pressed (dim while nothing changed); "되돌리기" drops it. Order and length write `artifacts/scene_plan.json` (times made again, pictures moved with `pictureMoves` + `arrangePictures`, like the scenario tab); a clip longer than its file shows a hatched "다시 만들기 필요" part and is made again by the user. `useJsonFile().save(value)` saves a given document at once (the state is not rendered yet). Overlay kinds: text, typo (title, lower, counter), image, video.

## Flush 2026-12-12 (CACHE of waves 6-7)

- Image menu pools: `data/image-pools.json` (not committed) with the built-in `DEFAULT_POOL` until it is saved; categories person, outfit, style, place, action, prop (`POOL_CATEGORIES`); an empty category is skipped when mixing; per category the screen can pick random, not used, or one fixed phrase
- "1M" = 1024x1024 pixels (`MEGAPIXEL` in shared/settings.mjs); video and image sizes share it (1M 16:9 = 1376x768)
- Image pool built-in categories are now 11 (person, outfit, expression, action, place, time, camera "구도", lighting, palette, style, prop), 390 phrases written fresh (only the structure of bananaprompts.xyz prompts was used, no text copied)
- Qwen Image Edit follows ENGLISH instructions: a Korean sentence ("그림2의 스웨터를 입고") left the outfit unchanged, the same in English ("wears the sweater of <image2>") worked. I2I "그림 편집" therefore turns the user sentence (그림1, 그림2 = pictures in the order chosen) into English with the LLM (`editInstruction`, prompts/image-edit.md, `POST /api/images/edit-prompt`), names the pictures <imageN>, first picture = the one edited (result has its shape, no size given); recipe `editFrom` lets "다시 만들기" repeat it
- Installed 2026-11-07 (user approved): Krea 2 pose LoRA `Krea/krea2_turbo_openpose_controlnet` (HF thedeoxen, apache-2.0), depth LoRA `Krea/krea2_depth_control_lora` (HF Patil, Krea-2 community license), custom nodes `comfyui-krea2-ostris-edit` and `comfyui-krea2-controlnet` (git clone into Rev0 custom_nodes), Depth Anything V2 Large downloaded by comfyui_controlnet_aux on first use (1.3 GB, in custom_nodes/comfyui_controlnet_aux/ckpts). Restart of the shared 8188 ComfyUI is needed after installing node packs

## Prompt rules (final, 2026-12-12)
- Character swap prompt (`shared/swapPrompt.mjs`): pictures by number only, no clothes or looks in words, NO sitting/standing sentence (the model seated a person on a chair); the video decides motion, posture and camera. A test checks that those words are absent.
- A clip that continues another one gets CONTINUATION + NO_HOLD, a clip that another one continues gets CONTINUES_ON (`server/prompt-maker.mjs`); a remake goes through the prompt maker again; only a saved prompt is final.
- Every mode except FL2V chains by motion (`video.continueMode: "motion"`, default); a clip records `continueMode`, the clip info shows it and warns on a fallback. Test projects `ft-*` (one per mode) are kept for this check.
- Reference-video scenes start where the shots of the video start: the boundaries are moved onto the cuts automatically (import of the video, and when a scenario is made; `alignScenesToCuts`). A cut that stays inside a scene is only reported; the clip follows the first shot.

## Project card picture (2026-12-12)
- The card shows, in this order: the picture or video the user chose (star icon in 작업 파일 and in the clip info of the editor, stored as `cover` in `studio/meta.json`), else the first scene of the project's video, else the first picture of `assets/images`. Before, the first picture (alphabetically) always won, so an input picture (ft-r2v: a flower) stood in for a finished video.
- A chosen video stands in by its first scene (`posterVideo`, `/poster`). A chosen file that is deleted falls back to the automatic picture.

## Reference library content (user decisions, 2026-12-30)
- Not imported: sex-position two-person poses (only six ordinary couple poses, `couplePose` in scripts/import-pose-gallery-ko.json), chest/explicit upper body categories, lingerie or sexy costumes, sensitive items, characters under 20, the "sexy" full body poses except those reviewed as ordinary photo-shoot poses.
- Photo-shoot (`glam_`) and couple (`duo_`) poses are never combined with a school style person or costume (`boardProblems`; school items are named "교복풍 …").
- CharaDB: no redistribution (never commit its pictures), not for real people or minors. Gia anime pictures are not downloaded (the author bans bulk download).
- The repository is public: reference pictures stay outside it.
