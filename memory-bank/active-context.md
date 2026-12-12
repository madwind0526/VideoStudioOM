# Active Context

## Current Focus

- Branch `feature/editor-timeline`: editor timeline, version link/compare, R2V reference video = character swap (H3), motion continuation for every mode but FL2V, seam fix (no zoom, no stall). All checked on the `ft-*` test projects (one per mode, kept) and confirmed by the user (2026-12-12).
- Final prompt rules: see `knowledge/RULES.md` "Prompt rules (final, 2026-12-12)" and `docs/prompting.md`. Do not add sentences nobody asked for (the posture sentence broke ft-refvid).
- Known, left as is: S2V clip lengths are rounded to 0.5 s (small gap to the dialogue audio); FL2V has no motion continuation; `routes.mjs` is not split (user decided not to); scene boundaries follow the cuts of a reference video automatically, but a scene is never split (a cut inside one is only reported).
- Optional idea (not needed now): use the tail of the clip before as a reference clip if a seam looks off again.
- `start.bat prod nopause` keeps running in the foreground of an automated shell: start it in the background and poll port 4314.
- Image menu (`#/images`): make / vary / reference / sheet; unchanged since wave 6.
