# Browser collectors

Higgsfield and CivitAI answer only a real browser (the same requests from a program get 401/403), so their lists are collected inside a
browser page and put on the shelf by `scripts/ingest-site.mjs`. This is how an update is made (ask Claude: "힉스필드 / CivitAI 업데이트해줘"):

1. Open the site in the browser tool (Higgsfield: `https://higgsfield.ai/ko/community/generations?type=image`, CivitAI: `https://civitai.red/images`).
2. Run the function of `higgsfield.js` / `civitai.js` in that page (`TYPE` is `image` or `video` in `civitai.js`). It returns the items as a
   JSON string; save it to a file inside the project (for example `.playwright-mcp/<name>.json`).
3. `node scripts/ingest-site.mjs <hf-image|cv-image|cv-video> <that file>` downloads the new files (the file servers answer normal
   requests), writes `prompts.json` of each day with everything that came with the prompt, and notes the run for the settings page.

What is taken: the 50 best of the last 24 hours (Higgsfield: most likes, CivitAI: "Most Reactions" of the day). Items without a prompt are
left out, the LoRA / model the picture needs does not matter, and an id that was handled once is never downloaded again. The rating is the
general one (what the site shows without a login); prompts that mention minors are left out.
