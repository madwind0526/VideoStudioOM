import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { prepareInputs } from "../server/job-inputs.mjs";

test("results go under assets/; only the enlarged copy of a finished video may go under renders/", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "vsom-inputs-"));
  try {
    await mkdir(path.join(dir, "renders"), { recursive: true });
    const ok = await prepareInputs(dir, { video_path: "assets/video/a.mp4", output_path: "assets/video/up-a.mp4" }, "video_upscale");
    assert.ok(ok.output_path.endsWith(path.join("assets", "video", "up-a.mp4")));
    const final = await prepareInputs(dir, { video_path: "renders/export.mp4", output_path: "renders/export-up-x.mp4" }, "video_upscale");
    assert.ok(final.output_path.endsWith(path.join("renders", "export-up-x.mp4")));
    // not for another tool, another source, another type or a folder inside renders/
    await assert.rejects(prepareInputs(dir, { video_path: "renders/export.mp4", output_path: "renders/export-up-x.mp4" }, "media_convert"));
    await assert.rejects(prepareInputs(dir, { video_path: "assets/video/a.mp4", output_path: "renders/x.mp4" }, "video_upscale"));
    await assert.rejects(prepareInputs(dir, { video_path: "renders/export.mp4", output_path: "renders/x.png" }, "video_upscale"));
    await assert.rejects(prepareInputs(dir, { video_path: "renders/export.mp4", output_path: "renders/sub/x.mp4" }, "video_upscale"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
