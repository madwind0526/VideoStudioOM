import assert from "node:assert/strict";
import test from "node:test";

import { frameRate, infoFrom } from "../server/mediainfo.mjs";

test("frameRate reads ffprobe fractions", () => {
  assert.equal(frameRate("30000/1001"), 29.97);
  assert.equal(frameRate("24/1"), 24);
  assert.equal(frameRate("0/0"), null);
  assert.equal(frameRate(undefined), null);
});

test("infoFrom picks the video and audio streams and the format length", () => {
  const info = infoFrom({ streams: [{ codec_type: "audio", codec_name: "aac" }, { codec_type: "video", codec_name: "h264", width: 480, height: 640, avg_frame_rate: "24/1" }], format: { duration: "5.0417" } });
  assert.deepEqual(info, { width: 480, height: 640, fps: 24, seconds: 5.04, codec: "h264", audio: "aac" });
});
