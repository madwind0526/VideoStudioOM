# Trouble Shooting

> 발생했던 버그와 해결 방법. 같은 문제를 두 번 겪지 않기 위한 기록.

<!-- 예시 형식:

## [문제 제목]

### 증상

[어떤 에러 또는 현상이 나타났나]

### 원인

[왜 발생했나]

### 해결

[어떻게 고쳤나 — 코드/명령어 포함]

-->

## ComfyUI custom-node bundle installation

- Some bundle installers abort the entire operation if any target node or workflow already exists. Run their dry-run and SHA256 validation first, then install with the Python executable used by that ComfyUI instance.
- Do not mix a Full ZIP snapshot with a newer GitHub snapshot based only on successful imports. Node IDs, workflow contracts, Python APIs, and binary ABIs must come from one validated snapshot.
- If a user explicitly chooses a single newer adapter, record its exact commit and file hashes, avoid overwriting existing folders, and rerun the full custom-node quick-test. Import success still does not prove workflow or GPU-output compatibility.
- When target nodes collide, back up whole folders before replacement and compare every installed file against the selected bundle hashes.
- A `user/default/workflows` symlink can fail installers that require resolved paths to stay under the ComfyUI root. Validate in an empty staging ComfyUI, copy the workflow to the real link target, and verify its hash.
- Similar model or LoRA names do not imply compatible tensor/output-layer shapes. Select the exact documented family and confirm an actual model load.

## Windows paths in JavaScript

- A literal such as `"C:\ComfyUI"` loses its backslashes at runtime. Use `"C:\\ComfyUI"` or `String.raw`, and assert the evaluated default path in tests.


## Flush 2026-11-05 (scene flow, picture description, continuation)

- A song made with "no intro" still had ~12 s of silence at the start and an instrumental stretch (56-67 s of 10-70 s); with the whole mix as the guide the model opens the mouth through them. Split vocals first (audio.cpp `--task sep --family mel_band_roformer`) and use the vocals stem as the guide (`audio_path`), mux the original mix
- The app lists clips from `assets/video/` (singular); scripts that wrote `assets/videos/` made clips invisible in the app. The tool accepts any output path, so the folder name is not checked
- test/stats.test.mjs asks the live SongYUE2 and fails while a song is being made there (songyueBusy true)
- `.modal` had `max-height: 100%` inside a grid backdrop, so a long list (37 clips) made the details window taller than the screen and it could not scroll; use `calc(100vh - 48px)`
- `/api/fs` (built-in file picker) answered 500 "서버 오류" since it was added: routes.mjs used `folderPaths` without importing it. The route had no test; one now lists a folder through the real server
- A scene card that matched images by `path.includes(scene.id)` marks scene-1 done for scene-10..16 files; compare the exact path
- test/jobs.test.mjs `a batch runs in order...` fails now and then (queued 1 instead of 2: the fake job finishes before the check), also without any change of ours
- `projects.writeText(id, rel, content, expectedMtimeMs)` refuses (409) when the file exists and `expectedMtimeMs` is not the time that was read: pass the `mtimeMs` of `readText` back (null for a new file). A test double that ignores the argument hides it (describe.mjs failed from the second picture on)
- `ffprobe -show_entries stream=nb_frames,duration -of csv=p=0` prints the fields in ffprobe's own order (duration before nb_frames), not the requested one: read named values with `-of default=noprint_wrappers=1`
- FL2V with motion continuation (2026-11-04, NOT solved): the continued clip with an end picture (`last_frame` of MiniMaxH3ImageToVideo, or `MiniMaxH3AddGuide` at -1 or at the last frame index, with or without a first picture, after an FL2V or an I2V clip, same scene or not) started in another shot (the end picture's scene), seam change ~65 against ~2 normally; without the end picture after an FL2V clip it also broke, after an I2V clip it did not. FL2V therefore keeps the last-picture way. Compare with the all-in-one `chain_section.json` before trying again
- `start.bat` / `stop.bat` did not find the 4314 listener from an automated shell (stop.bat said Done, the server stayed up; start.bat left no server): probably `findstr "LISTENING"` against a Korean netstat. Not verified; a server started with `node server/index.mjs` stays until its PID is killed
- `test/engine-tools.test.mjs`: a failing assertion before `comfy.close()` leaves the fake ComfyUI open and `node --test` never exits: close it in `finally`
- Remade clips used the raw scene description as the final prompt (2026-12-12): `sceneItems` marked `final` when the old clip had a `kept` value; after `kept` became the old *idea*, one clip of every chain skipped the prompt maker and the join jumped in brightness. Only a saved prompt (`fresh`) is final now; prompt-maker failures are retried and reported (editorWork.makeClips).
- The editor lost the way to choose a clip version when the video tab was removed in the restructure: the version dialog is opened by the "버전 N개" button of the clip info (EditorSection) and by double clicking a V1 block.
- Reference-video swap: see `E:\Claude\memory-bank\h3-reference-video-character-swap.md` (cuts in the piece, second picture, posture, 2880 px piece).
- Clips of a chain started 6.7 % larger than the clip before (2026-12-12): see `E:\Claude\memory-bank\h3-reference-video-character-swap.md` (pinned frames were centre-cropped to the generation shape). A T2V chain also never used motion continuation because the first clip did not save its latent (mediaJobs t2v branch set continue_mode only with a clip before).

## Flush 2026-12-12 (CACHE of waves 6-7)

- `createComfy().options()` returned [] for nodes whose combo is written `["COMBO", {options:[...]}]` (schema v3, e.g. UpscaleModelLoader on Rev0 0.42): read both shapes
- `start.bat prod nopause` does NOT stop the old server on 4314 when run from the automation shell: the old code kept running after "restart". Find the PID with `netstat -ano` in PowerShell (`:4314 ... LISTENING`), stop it and its parent npm, then start
- python edits through a bash heredoc turned `"\0"` into a real NUL byte in server/routes.mjs (grep then called the file binary): write scripts with the Write tool, or read/write bytes and check `b"" in data` after editing

### Dated notes of the same waves

| Type | Destination |
|------|-------------|
| Code pattern | `knowledge/PATTERNS.md` |
| Rule or convention | `knowledge/RULES.md` |
| Bug or fix | `knowledge/trouble-shooting.md` |

- (2026-11-08) Image speed options on Krea2/Z-Image/Flux2/Qwen (Rev0 8188, 1-3 MP): DenoTextEncoderUnload and H3MemoryOptimization leave the picture pixel-identical (Krea2, Z-Image, Flux2; Qwen is not deterministic even without them) and change the time by nothing (Krea 7.6 s, Z-Image 8 s, Qwen 11.5 s, Flux2 ~58 s at 1-1.7 MP; Krea 3 MP 30.7 vs 31.5 s). Peak VRAM only ~1 GB lower with unload on Krea 3 MP. DenoMiniMaxH3TiledSampler needs the MiniMaxH3AV latent (H3 only). Not wired into the graphs. Bench scripts: scratchpad bench.py/bench2.mjs, pictures in chain-compare/opt-bench*.
- (2026-11-08) Deno model set: DenoMix v3 is now `H3.refUnets.deno`; downloaded pika_h3_flex_ref2va_v1_avg_rank_55_bf16 (loras/MiniMaxH3), minimax_h3_latent_upscaler_3d_bf16 (latent_upscale_models/MiniMaxH3), minimax_h3_video_vae_int8_convrot (vae/MiniMaxH3). comfyui-deno-custom-nodes already at latest (0.7.127), h3-optimizations 0.2.46 = upstream.
- (2026-11-08) `defaults.imageModel` was stored but never read; makeItem now uses it (zimage-turbo, qwen-image-2512, flux2-klein via comfyui_t2i). "h3-still" still has no implementation.
- (2026-11-08) Short-clip menu ("짧은 영상" in the sidebar: FL2V, 동작 따라하기, 얼굴 바꾸기), page src/pages/ClipsPage.tsx, clips live in the hidden `_images` project (assets/video/clip-*, imported source videos `source-*`). Tools: FL2V = h3_local_video, face swap = h3_reference_video (R2V with refVideo + face picture), motion = new `wan_animate` (wanAnimateGraph, node pack github.com/nicekriss/toobusy cloned to Rev0 custom_nodes, models wan_animate_2_int8_convrot in diffusion_models/Wan2.2 and umt5_xxl_fp8_e4m3fn_scaled in text_encoders/UMT5). Real test: 5 s source, 0.3 MP -> 736x416, 169 s, the girl followed the Mona Lisa's head and mouth. Video import: POST /api/projects/<id>/import {kind:"video"}.
- (2026-11-08) `h3_still` tool: H3 T2V of 5 frames (seconds 0.1), first frame kept via ffmpeg; 1024x576 took 36 s. Used when the project setting defaults.imageModel is "h3-still".
- (2026-11-08) Gotcha: writing a JS string with a Windows model path through a Python heredoc loses the backslash ("Wan2.2\w" became "Wan2.2w"); write it with Edit. Auto mode blocked `git clone` of a third-party node pack until the user named the repo and asked for it in the message.
- (2026-11-08) Krea2 VRAM (cold start, /free before each run, whole-GPU used minus 1.3 GB base): 1 MP base 10.6 GB / unload 10.4 / both 10.4; 3 MP base 10.0 / unload 10.0 / both 9.5 GB; pictures identical. Time cold 1 MP: 11.7 s base vs 9.8 s with unload.
- (2026-11-08) R2V with vs without the 4 options (Tiled sampler last step + Pika 6-step stage at half size + 1-step latent upscale x2 + H3 memory optimization + text encoder unload; no sparse attention), DenoMix v3, 1280x704, 3 s (73 frames), RTX 5070 12 GB: base (8-step DMD at full size) 102 s, peak +8.4 GB; options 69 s (-32 %), peak +8.8 GB (nvidia-smi whole GPU, no per-process numbers on WDDM). Pictures look equal (same woman, hat, smile; the framing differs a little). Graph in scratchpad bench_r2v.mjs, clips in chain-compare/r2v-opt. NOT wired into h3RefGraph yet.
- (2026-11-08) Character sheet (image menu tab "캐릭터 시트", tool h3_character_sheet, server/engine/charsheet.mjs): 5 s Ref2VA clip of 8 static jump cuts (back, left/right profile, 3 three-quarter views, face front/profile), middle frame of each shot + reference in a 3-column xstack sheet, 67 s, identity kept. User workflows: folder `workflows\Character Sheet`, only API-format JSON runs (UI format listed as unusable); the original micwFast sheet needs 9 nodes of 4 packs that are not installed.
- (2026-11-08) Ollama vision: qwen3.5:9b describes a picture right (17 s); gemma4:latest described a picture that was not there. Wan Animate uses it when no description is given (server/engine/ollama-vision.mjs, keep_alive 0).
- (2026-11-08) Character sheet tab (src/pages/ImageSheet.tsx): sheet type (5 prompts of shared/sheetPrompts.mjs, also in the prompt library image-api) -> editable prompt -> edit model (useModelChoice("r2i", accept) keeps comfyui_edit_model / comfyui_image_edit, no ControlNets) -> input picture -> make. Qwen Image Edit (blank canvas, reference = <image2>) kept the person best; Flux.2 klein edit (reference = "the first picture") was fast (22-26 s) but drew 6 of 12 emotion tiles and garbled captions. H3 turnaround sheet stays as the second way. User workflow folder choice was removed (route and tool branch deleted).
- (2026-11-08) TOOLS menu (src/pages/ToolsPage.tsx): image/video type change = tool `media_convert` (server/engine/convert.mjs, ffmpeg; png/jpg/webp, mp4/webm/mov, results conv-* in _images with download link), image/video compare = client only (side by side or split at a movable line; the two videos play in sync). `.mov` was added to the output extensions and the video list; gif is not offered.
- (2026-11-08) Model entry "qwen-edit-krea-lora" (shared/imageModels.mjs, i2i + r2i): Qwen Image Edit 2.1 + the LoRA Qwen\Deno_krea2_film_texture_qwen21_r64_000002500.safetensors as tool input `lora` (+ optional `lora_strength`), put between UNETLoader and QwenImage21Cache by qwenEditGraph(loras). Same seed: 25 s plain vs 45 s with the LoRA (sheet at 1248x832); skin softer and filmier, the hat of the reference dropped from the left portrait.
- (2026-11-08) Sheet layout rule from the user: left = front-facing upper-body portrait (head to waist), right = the other pictures (default: side, front, back full body); applies to all 5 sheet prompts.

## 2026-11-08 H3 local vs R2V-style (Deno ref2va) for T2V/I2V/FL2V (1280x704, 3 s, seed 12345)
- Local tool (h3_local_video, single stage): I2V 72 s, FL2V 76 s, T2V 67 s; peak VRAM ~10.9-11.0 GB (card total 12.2 GB).
- R2V tool two-stage (default): T2V 65 s, peak 11.3 GB. With first/last pinned frames the two-stage graph FAILS (node 53 shape mismatch [220,96] vs [880,96]): the pinned guides are made at the half size and are reused after the 2x latent upscale. Needs full-size guides for the second stage.
- R2V tool single stage (two_stage:false) with first/last: I2V 136 s, FL2V 132 s, peak 10.9-11.3 GB (about 1.8x slower than local).
- Quality: T2V local is brighter/sharper, ref darker with stronger bokeh; I2V similar, ref has more wing motion; FL2V local jumps to the last picture by 1.5 s, ref moves later and smoother.
- h3_reference_video now accepts first/last frames without reference pictures and `text_only: true` (guard relaxed).

## 2026-11-08 R2V tiled profile (Deno_MiniMax_H3_R2V_16GB_Tiled_Sampler.json)
- h3RefGraph `tiled`: stage 1 = DenoMix v3 + Pika LoRA (rank 55) + sigma shift, 6 manual sigmas, lcm, at half size; DenoTextEncoderUnload after the prompt; latent upscale 2x with MiniMaxH3LatentUpscaleWithModel (bf16 upscaler); last DMD step by DenoMiniMaxH3TiledSampler (sparse attention + memory optimisation chain). Tool input `tiled: true` (no motion continuation).
- Two-stage pinned frames: the second stage needs guides at the FINAL size (firstFull/lastFull via MiniMaxH3AddGuide on the upscaled latent), else shape mismatch at the sampler.
- 1280x704, 3 s, 12 GB card: local 67-86 s, ref 8-step two-stage 65-81 s, tiled 65-70 s; peak VRAM ~11.4 GB for all. Bench clips kept in projects/_images/assets/video/bench-*.mp4.
- Pending: UI checkbox that routes T2V/I2V/FL2V/R2V to tiled (default off).
- Video method picker (src/components/VideoMethodPicker.tsx): radio "기본 Local 모델" / "Tiled Sampler (R2V 방식)", each with a 고급 옵션 dialog (local: steps, seed; tiled: tile size/overlap, seed; both: LoRA 추가 via LoraPicker button mode). Recipe.video (VideoMethod) -> makeItem maps tiled to h3_reference_video{tiled,width/height=FINAL,text_only|first_frame_path}; inputs steps/seed/tile/loras. Graph LoRAs: chainLoras (ids 9200+, tiled stage 2 9300+). Setting video.tiled = default method.
- Pitfall: opening a #/route URL directly right after server start gave 403 on /api/images/ensure (session token race); navigate via the menu.
- Face swap (h3_reference_video + reference_video_path): `fit_video_size:true` and no duration_seconds -> length (max 15 s) and ratio of the source video (same pixel count, multiples of 32, final_size reshaped too). Wan animate: megapixels from the source video size (0.2-1.5) when not given. Clip form: size + length share one SizePicker row (ClipSize children), clip cards have star (left) and remake/delete (right, remake = recipeOf(record) -> makeItem).
- Pitfall: a multi-line replace of a repeated snippet in tools.mjs hit the local tool instead of the reference tool (ReferenceError finalSize); check both finishVideo call sites after editing.
- Tiled profile steps: `steps` = small first stage (default 6, sigmas of the workflow stretched linearly via stageSigmas, 2-12), `final_steps` = last tiled stage (default 1, SplitSigmas at 8-N, 1-4). Dialog fields "1단계 스텝 수" / "마지막 스텝 수".
- Tiled motion chaining: the tool saves <clip>.latent (full stage) and <clip>.latent-lo (small stage, node 90 saves ["11",1]); next clip loads lo for stage 1 (nodes 70-75) and full for stage 2 (nodes 100-105, latent = upscaled ["83",0]); trim uses ["105",1]. Verified: clip B first frame = clip A last frame. Length snaps to the 17k+5 frame grid (3 s + 39 pinned frames -> 85 frames = 3.54 s), same as the non-tiled motion mode.
- Pitfalls: (1) node ids must be unique per graph: DenoTextEncoderUnload was 80 = the motion SaveLatent id (now 79); (2) `s.replace(a, b)` hits the FIRST match, and tools.mjs has near-identical snippets in h3_local_video and h3_reference_video: patch by line/section and run npm test (it caught a "tiled is not defined" in the local tool); (3) two `npm test` runs at once hang on shared ports: run one at a time.
- Image menu is a nav sub-menu now: route #/images/<make|vary|ref|sheet> (IMAGE_TABS in App.tsx), ImagesPage gets `tab` (key=tab), the tab strip is gone, page title per tab. 좋아요 nav item sits under 프로젝트. FileNavigator: `multiple` + `onPickMany` (ticks, "N장 열기"), default view = thumbs; ImageSlot uses it when max > 1 (imports one by one, up to the room left).
- Picture limits of I2I are per model (shared/imageModels.mjs maxPictures): Qwen edit 10, Krea 2 Identity 2, Flux.2 klein 4.
- Pitfall: some src files are CRLF; multi-line string replaces then silently miss. Normalize with sed -i 's/\r$//' first (git warns about LF->CRLF anyway).
- Image edit (I2I): the result takes the size of picture 1, so SizePicker gets `disabled` (the three lists grey out, 장수 stays); LoRAs of the screen now reach all three edit tools as input `loras` (NOT `extra_loras`: server/engine.mjs strips that one for custom workflows): Qwen edit appends them to the model entry's own `lora`, Krea Identity chains them after the Identity LoRA, Flux.2 klein before ModelSamplingAuraFlow. Verified on ComfyUI with a film-texture LoRA (all three ran).
- Heredoc/shell pitfall: `\` inside an unquoted-or-quoted heredoc JS string can arrive as `\`; LoRA names with `Qwen\Deno_...` lost their backslash. Use the Edit tool for such strings.
- Random prompts (image 생성): the pop-up (ImageRandom) only rolls combinations and makes prompts; footer = 취소 + 저장 (disabled until prompts exist). 저장 hands the prompts to Maker, which keeps them in localStorage `imageMixPrompts` and shows them editable; 만들기 then makes one picture per saved prompt with the LoRAs/upscale/size/model of the screen (files mix-*). 지우기 button empties the list.
- Sheet captions (shared/sheetPrompts.mjs; no font is named on purpose: the user wants the model default lettering): image models garble captions written as long mixed-case phrases. What works (checked on Qwen Edit 2.1, emotion/hair/camera/profile): one CAPTION rule (short English words in UPPERCASE, Latin alphabet only, "no text other than the captions") + every tile listed with its exact caption in quotes ("SMILE", "BUN", "LOW ANGLE"...), short words only; profile sheet: only titles and short values, no descriptive sentences. Baseline gave "Gande Sorce"/"Fuemraling". A caption can still land under the wrong tile (hair: LONG/PONYTAIL swapped once).
- Character sheet size: SizePicker (+장수 in the same row) for the model way, starts as the sheet type's own size as "직접 입력"; the H3 way keeps a fixed size.
- File browser video thumbnails: GET /api/fs/thumb?path=<abs video> (server/routes.mjs) = first picture (at 0.5 s, else 0 s) via ffmpeg as a 320 px JPEG, cached by path+mtime+size (300 entries), at most 3 ffmpeg at once; FileNavigator shows it with a play badge, film icon when no picture can be made.
- Prompt extraction (scripts/extract-prompts/): `node scripts/extract-prompts/build.mjs <png folder> <out folder> [--merge http://127.0.0.1:4314]` reads the ComfyUI `prompt` text chunk of every PNG (day folders), takes the ImpactWildcardProcessor `populated_text` (the final prompt), writes prompts.txt (separator line `-----`), prompt-categories.json (all phrases with counts) and, with --merge, adds the phrases to the saved random pool (new categories gender/age/hair/gear/mood, plus outfit/expression/action/place/camera/lighting/palette). Rule based (classify.mjs); minors words skip a prompt; mojibake ("â") repaired. First run on G:\Krea2-Photo: 1,876 PNG -> 1,731 different prompts, 21 skipped.
- Random pool: phrase length limit 200 -> 1000 (palette presets are whole grading blocks); the "인물" category starts as 쓰지 않음 when a gender category exists. Prompt picker: src/pages/PromptPick.tsx + shared/promptFile.mjs (separator lines, blank lines, lines or JSON); saves into the same "랜덤으로 저장한 프롬프트" list, which cycles over the prompts for the count.
- The browser tool (Playwright MCP) can only upload files from the workspace folders.
- Random pool gender marks: a pool phrase may have `for` ("woman"/"man" = the text of a phrase of the "gender" category; missing = fits every one). pickCombinations draws the gender first (or takes the locked one) and leaves out phrases for the other gender; pickOne gets `gender` from the redo; the mix pop-up lists only fitting phrases when a gender is chosen; the pool editor has a per-phrase "어울리는 성별" select. extract-prompts/build.mjs marks outfit/hair/expression/action phrases by words (her/his/bikini/dress/...), `--retag` sets the marks again on phrases already in the pool.
- GET /api/fs/text?path=<abs .txt/.md/.json, <= 30 MB> reads a text file for the app's own file browser (prompt picker, pool import): the browser's native file chooser does not open in the user's environment, always use FileNavigator + a server read.
- Pitfall when writing edit scripts through the Bash heredoc: `\b`, `\0`, `\uFEFF` inside JS template literals arrive as backspace / NUL / BOM characters; write such scripts with the Write tool, then check the file for \x00 and \x08.
- Server restart rule: stop only the listener of port 4314 (or stop.bat/start.bat). A restart that matched `server[\/]index.mjs` killed MusicAutomation's API (4312, same entry name) on 2026-11-09 ~01:30 during a song run. Also see the user memory feedback-restart-only-own-server.

## 2026-11-14 DataBase menu, MiniMax H3 Image
- DataBase menu (`#/database/<df|rh-image|rh-video>`): read-only views of G:\input\Image\Krea2-Photo (prompt read from the PNG's ComfyUI chunk), Image\Runninghub and Movie\Runninghub (prompts.json per day). Server: server/database.mjs. Cards use a cached 480px JPEG (`data/db-thumbs/`), the detail uses the original. "Delete" moves the file to `<source>/_deleted/`.
- ComfyUI Rev0 (8188) was updated 0.44.0 -> v0.45.3 (rollback commit bdb0816a2); `MiniMaxH3ImageConditioning` is a core node of 0.45+. The Rev0 "Update ComfyUI.bat" does not work when called from another shell (its inner .bat path fails), so a `git merge --ff-only <tag>` plus `pip install -r requirements.txt` was used.
- Custom node H3-Character-Sheet-Designer (github ukr8b3g-cmyk) cloned into Rev0 custom_nodes: nodes `MiniMaxH3ImageCharacterSheetDesigner` (the image-model version, used) and `H3CharacterSheetDesignerReferenceV13` (old video version).
- New tools: `h3_image` (T2I and edit, optional prompt expansion with qwen3.5 9b) and `h3_character_sheet` (replaced: designer node + H3 Image, presets in shared/h3Sheet.mjs). The old video cut-out sheet (charsheet.mjs) was removed. API keys of the dynamic inputs (`images.image_1`, `resize_type.megapixels`, `sampling_mode.temperature`) came from `app.graphToPrompt()` of the ComfyUI frontend (`window.comfyAPI.app.app`).
- Pitfall: a backslash typed in a bash heredoc/python one-liner of this tool chain is halved ("MiniMaxH3\m" became "MiniMaxH3\m"); the model names are built with `String.fromCharCode(92)` in graphs.mjs.
- Not verified: `expand: true` (prompt expansion) was not run live; the part-reference inputs of the designer are not exposed.

## 2026-11-14 Trash (휴지통)
- Everything the screens delete now goes to the trash first (`server/trash.mjs`, index `data/trash.json`, API `/api/trash`, status bar button + badge, `TrashDialog`). Project files (image/video/audio) -> `<projects>/.trash/_media/<id>/`, DataBase files -> `<shelf>/_deleted/<day>/`, projects -> `<projects>/.trash/<id>-<time>/` (as before). Restore puts the file back to its original path (a taken name gives "name (복원).ext") and its record (studio/assets.json) comes back; a file of a deleted project waits until the project is restored. Emptying erases for good.
- Folders older versions already set aside are found by scanning (no migration step), so earlier deletions show up in the trash too.
- `projects.deleteMedia(id, rel, { trash })` erases the file only when no trash is given (tests).
- Slide show: Del key sends the shown picture to the trash (`Slideshow` takes `slides` + `onDelete`).
- Pitfall: ffmpeg makes NO output (exit 0) when `-ss` is given for a single picture; poster.mjs tries `-ss 0.5`, `-ss 0`, then no seek.
- Not done: deleting a prompt of the prompt library still only removes the prompt entry (its picture stays in the image library).

## 2026-11-15 Settings cleanup, DataBase auto update
- Settings: one ComfyUI (`connections.comfyUrl` + `connections.comfyDir`); removed refUrl/refDir and the unused `video.model`. Old stored keys are dropped by the lenient settings read.
- DataBase shelves added: hf-image (G:\input\Image\Higgsfield), cv-image (...\Image\CivitAI), cv-video (...\Movie\CivitAI). Every shelf item keeps all that came with the prompt (`info` in prompts.json, shown under "함께 받은 정보").
- Auto update (`server/sync.mjs`, settings screen + DataBase button, API /api/sync): per site address, interval and save folders. gallery (trycloudflare address, API /api/images + /image/<id>) and RunningHub run in the server; seen ids are kept in data/sync/<site>.seen.json so deleted files are not downloaded again.
- Higgsfield and CivitAI: the server's own requests are refused (CivitAI 401, Higgsfield job detail 403 = prompts); a browser page gets them. So they are collected in a browser page (scripts/browser-collectors/*.js) and put on the shelf with `node scripts/ingest-site.mjs <hf-image|cv-image|cv-video> <file>`. General rating only (CivitAI shows more only with a login). Decision of the session: no header spoofing and no hidden headless browser in the server to get around the refusal.
- Pitfall again: backslashes in bash heredocs/`node -e`/python one-liners of this tool chain are halved; write such files with the Write tool.
- Flaky: test "SSE stream ... file event" fails now and then in the full run (passes alone); not caused by these changes.

## 2026-11-15 Video model selection (restored)
- `video.model` is a setting again (default minimax-h3-turbo; also per project via the start page's collapsed area). The models are listed in `shared/videoModels.mjs` (`tools` per kind of clip: t2v, i2v, fl2v, s2v, r2v; `ready`). `makeItem` (src/sections/mediaJobs.ts) takes the tool of the chosen model; a model that is not ready (LTX 2.5 is listed as a candidate) gives a message and starts no job. The clip's recipe keeps `videoModel`.
- To add a model: write its tools (server/engine/tools.mjs + ALLOWED_TOOLS/COMFY_TOOLS), list them in videoModels.mjs, set `ready: true`. The H3-only post steps in makeItem (tiled, steps, LoRAs) run only for the two H3 tools.

## 2026-11-15 DB menus, Chrome collection, H3 Image in the image-model setting
- Sidebar: `DB-이미지` (Deep-F = df, RunningHub, HiggsField, CivitAI) and `DB-동영상` (RunningHub, CivitAI); grouping in `DB_SOURCES` (src/pages/DatabasePage.tsx). Routes stay `#/database/<shelf>`.
- HiggsField and CivitAI are collected by the Chrome of this PC with an own profile (`data/browser-profile`, server/browser-collect.mjs, playwright-core): the sites refuse headless Chrome ("Failed to fetch"), so a window is opened (minimized) for 1-3 minutes. Buttons in the sync panel: "로그인 창 열기" (log in once with Google), "지금 수집"; `browserAuto` (off by default) lets the interval run them. CivitAI "adult" option sets browsingLevel 31 (only what the login allows comes back). Cookie files of yt-dlp did NOT work (401 even with them), and no header spoofing / stealth is used.
- `defaults.imageModel` has `minimax-h3-image` (tool `h3_image`) instead of "H3 스틸" (`h3-still` = first frame of a 5-frame H3 clip, tool h3_still: no longer made by the screens; the old id is still accepted and means the new one). The character-sheet "이미지 모델로 그리기" list now includes H3 Image.

## 2026-12-12 Seams, swap and checks
- A swap clip had no `continuedFrom` (each scene used its own reference piece), so only some clips showed "이어붙이기" in the clip info: `sceneJobs.ts` now adds `continuedFrom` to the swap recipe too.
- The posture sentence "a sitting person stays sitting (on a chair…)" seated the person of ft-refvid on a chair; removed, ft-swap2's standing man stays standing without it.
- Clips made before `continueMode` existed keep the old 6.5 % zoom at the join (ft-i2v-ref): remake them (editor "영상부터 다시 만들기"); measured scale 1.000 afterwards.
- I2V/S2V common reference pictures (`refs.common`) feed the FIRST PICTURE of a clip (edit model), not the video.
- S2V dialogue pieces (12.82/10.2/13.98 s) are shorter than the rounded clips (13/10/14 s): the small gap is the rounding to 0.5 s, the clip's own audio stays in sync with its picture. Not a bug.
- Playwright: the remake click starts the prompt maker in the PAGE; navigating away before the job is queued drops it. Wait on the page until `/api/jobs` shows the job.
- The card of ft-r2v showed an old input picture: `summarize` (server/projects.mjs) took the first file of `assets/images` as the poster whatever the project had made. Fixed with the cover rule in RULES.md "Project card picture".

- 작업 파일 (VideosSection) listed only clips (`assets/video/` without `source-*`): an imported reference video was visible in the editor and the reference tab but not there. Now a second group "입력·참조 영상" lists the `source-*` files (no join check box, star and delete as usual). The browser keeps the old JS until it is reloaded (Ctrl+F5) after a server restart: new icons then seem missing.

## 2026-12-26 Deep-F update, context-based minor check, wildcards and styles
- Deep-F gallery (trycloudflare address, changes each time): the sync was NOT given the address on purpose (it would pull ~3000 old pictures, 400 per run). Pictures newer than 11-17 were fetched once with a one-off script (skips what is in `_deleted`). The gallery has no day 12-12 although the local folder does.
- Of 4,476 collected prompts 3,942 are one block; only 85 are the 5-line "expression, hair, tone, lighting, closing" chain, so wildcard files cannot be cut from the lines. The `scene` wildcard is every whole prompt on a line (scripts/extract-prompts/wildcards.mjs -> data/wildcards/scene.txt); pool categories are wildcards by their id.
- Minor check is by context now (`promptIsMinor` in classify.mjs): baby's breath, "minor cracks", "Voodoo Child" are ignored; a child next to a grown subject is fine; a school uniform needs a named adult and no "girl/boy" for the person; mid-teens, schoolgirl/schoolboy, "high school girl" always count. Phrase level (`hasMinor`) only ignores the harmless words. 16 of 4,476 prompts stay out (list: Krea2-Photo/prompts-skipped-minor.txt); prompts.txt still contains them (only pool phrases skip them).
- Pool limit per category 500 -> 3000 (server/image-pool.mjs and build.mjs) because the categories were full.
- Wildcards (server/wildcards.mjs): `__name__`, `{a|b}`, `{2::a|b}`, nested, seeded (same seed = same prompts); gender wildcard is drawn first and filters `for` phrases. API: GET /api/images/wildcards, POST /api/images/wildcards/expand.
- Styles (server/image-styles.mjs, src/components/StyleBar.tsx, data/image-styles.json): model, "고급" values with the seed, size, LoRAs, upscale, count, template. Applying a style sets the page state (size/LoRA/upscale/count) and the model choice through `useModelChoice().choose`.
- Pitfall: in the bash tool a `/tmp/...` path inside node code is read as E:\tmp; use the scratchpad folder.

## 2026-12-27 Prompt management menu, one prompts folder, button labels
- All prompt files now live in `data/prompts/` (collected/ = prompts.txt + categories/pool/skipped lists, image-pools.json, wildcards/, image-styles.json, prompt-library.json, backups/). `server/prompt-paths.mjs` has the paths and `migratePromptFolder`, which moves the older layout once at server start (a file whose new place is taken stays where it is). Scripts in `scripts/extract-prompts` take the folder as an argument: use `data/prompts/collected`.
- ComfyUI reads the wildcards through a junction: `ComfyUI/custom_nodes/comfyui-impact-pack/wildcards/vsom` -> `data/prompts/wildcards` (use `__vsom/scene__` there). Recreate with `New-Item -ItemType Junction` if the ComfyUI folder is replaced.
- A deleted wildcard file goes to `wildcards/_deleted/` (folders starting with `_` are not read as wildcards); move it back by hand.
- Button labels broke into two lines in a crowded modal footer: `.btn` now has `white-space: nowrap` and `.modal-foot` wraps. Check new button rows at the narrow modal width.
- Style records: a picture's record now keeps the real `seed` (index.mjs onFinished); older pictures have none, so the style dialog leaves the seed empty.

## 2026-12-30 Reference board and review fixes
- "참조후 재생성" from a database shelf always failed: `sourceFile()` returns `{ target, size, mime }` and the import route passed the object on as a path. Test: `test/database-import.test.mjs`.
- A second `startBatch` overwrote and then cleared the waiting items of the running batch; two `start` calls could both pass the busy check while the engines were asked. Check again after the awaits.
- Qwen Image 2.1 drew a sitting pose standing when only the mannequin picture was given (with a character sheet). Saying the posture in words ("sitting …") fixed it: `posture` + `en` of the catalog go into the prompt.
- An anime outfit "kept as drawn" looked real with a short instruction. It needs the whole prompt to say mixed media: flat colour fills, cel shading, bold outlines, only the garments drawn (`boardPrompt`, `drawnStyle: "keep"`).
- Moving reference pictures: change `placed()` in both import scripts, `catalog.json` and PoseStudio data together (`docs/folder changes.md`). Saved board choices follow the catalog by id.
