# Active Context

## Current Focus

- 2026-12-30: reference library (Pose, costume, portrait, character card), X·Y board, character design sheet, own folder `Reference/my/`, code review fixes (`code review.md`). Folder layout: `docs/folder changes.md`.
- Not tried yet: generating with own pictures from `Reference/my/`; "애니 그대로" beyond one person and one sitting pose; a restart of the user's 4314 server is needed for server changes.
- `E:\Claude\PoseStudio` (port 5190) is a separate evaluation app with a local-only git repository (no remote); it shares the Reference pictures through junctions.
- SSE test (`test/events.test.mjs`) failed twice in full runs and passed alone: flaky.
- Branch `feature/editor-timeline`: editor timeline, version link/compare, R2V reference video = character swap (H3), motion continuation for every mode but FL2V, seam fix (no zoom, no stall). All checked on the `ft-*` test projects (one per mode, kept) and confirmed by the user (2026-12-12).
- Final prompt rules: see `knowledge/RULES.md` "Prompt rules (final, 2026-12-12)" and `docs/prompting.md`. Do not add sentences nobody asked for (the posture sentence broke ft-refvid).
- Known, left as is: S2V clip lengths are rounded to 0.5 s (small gap to the dialogue audio); FL2V has no motion continuation; `routes.mjs` is not split (user decided not to); scene boundaries follow the cuts of a reference video automatically, but a scene is never split (a cut inside one is only reported).
- Optional idea (not needed now): use the tail of the clip before as a reference clip if a seam looks off again.
- `start.bat prod nopause` keeps running in the foreground of an automated shell: start it in the background and poll port 4314.
- Image menu (`#/images`): make / vary / reference / sheet; unchanged since wave 6.
