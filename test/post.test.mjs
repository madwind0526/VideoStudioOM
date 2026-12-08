import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { mixAudio } from "../server/concat.mjs";
import { autoTrims, availableCodecs, buildMixFilter, checkClip, colorGains, exportVideo, seamGains, srtFromScript } from "../server/post.mjs";

const ffmpeg = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
const duration = (file) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString());

test("mix filter: roles are summed per bus, ducking keys the music with the dialogue", () => {
  const pieces = [{ startSeconds: 0, role: "music" }, { startSeconds: 2.5, role: "dialogue" }, { startSeconds: 4, role: "sfx" }];
  const plain = buildMixFilter(pieces).filter;
  assert.match(plain, /adelay=2500\|2500/);
  assert.ok(!plain.includes("sidechaincompress"));
  const ducked = buildMixFilter(pieces, { duck: true }).filter;
  assert.match(ducked, /\[dialogue\]asplit=2\[dlg\]\[dlgkey\]/);
  assert.match(ducked, /\[music\]\[dlgkey\]sidechaincompress/);
  assert.match(ducked, /\[dlg\]\[musicducked\]\[sfx\]amix=inputs=3/);
  // Without speech there is nothing to duck for.
  assert.ok(!buildMixFilter([{ startSeconds: 0, role: "music" }], { duck: true }).filter.includes("sidechaincompress"));
});

test("subtitles: only dialogue, timed from the section start for as long as it is spoken", () => {
  const script = { sections: [
    { id: "s1", text: "안녕하세요", start_seconds: 1, end_seconds: 6 },
    { id: "s2", text: "door creaking", start_seconds: 2, end_seconds: 4 },
    { id: "s3", text: "아주 긴 대사를 아주 짧은 구간에 넣었습니다 정말로 길어요", start_seconds: 10, end_seconds: 11 },
  ] };
  const srt = srtFromScript(script, { s2: "sfx" });
  assert.match(srt, /^1\n00:00:01,000 --> 00:00:0[12],\d{3}\n안녕하세요\n/);
  assert.ok(!srt.includes("door creaking"));
  assert.match(srt, /2\n00:00:10,000 --> 00:00:11,000\n아주 긴 대사/);
  assert.equal(srtFromScript({ sections: [] }), "");
});

test("colour gains move clips towards the mean, within limits", () => {
  const gains = colorGains([[100, 100, 100], [200, 200, 200], null]);
  assert.ok(gains[0][0] > 1 && gains[1][0] < 1);
  assert.equal(gains[2], null);
  assert.ok(gains[0].every((value) => value <= 1.2) && gains[1].every((value) => value >= 0.83));
  assert.deepEqual(colorGains([[1, 2, 3]]), [null]);
});

test("quality check finds a black stretch and a frozen stretch", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vsom-qa-"));
  try {
    const clip = path.join(root, "bad.mp4");
    // 1 s of moving test pattern, 1.5 s of black, 2 s of a still colour.
    ffmpeg("-f", "lavfi", "-i", "testsrc=s=128x96:d=1:r=24", "-f", "lavfi", "-i", "color=c=black:s=128x96:d=1.5:r=24", "-f", "lavfi", "-i", "color=c=red:s=128x96:d=2:r=24",
      "-filter_complex", "[0][1][2]concat=n=3:v=1:a=0", "-pix_fmt", "yuv420p", clip);
    const { issues, durationSeconds } = await checkClip("", clip);
    assert.ok(durationSeconds > 4 && durationSeconds < 5);
    assert.ok(issues.some((issue) => issue.type === "black" && issue.seconds > 1), JSON.stringify(issues));
    assert.ok(issues.some((issue) => issue.type === "freeze" && issue.seconds > 1), JSON.stringify(issues));
    const good = path.join(root, "good.mp4");
    ffmpeg("-f", "lavfi", "-i", "testsrc=s=128x96:d=2:r=24", "-pix_fmt", "yuv420p", good);
    assert.deepEqual((await checkClip("", good)).issues, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("export: new sound track, burned subtitles and a codec check", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vsom-export-"));
  try {
    const video = path.join(root, "v.mp4");
    const sound = path.join(root, "a.wav");
    ffmpeg("-f", "lavfi", "-i", "testsrc=s=160x96:d=2:r=24", "-pix_fmt", "yuv420p", video);
    ffmpeg("-f", "lavfi", "-i", "sine=frequency=330:duration=2", sound);
    assert.ok((await availableCodecs("")).includes("h264"));
    const output = path.join(root, "out", "export.mp4");
    await exportVideo({ ffmpegPath: "", video, audio: sound, subtitles: "1\n00:00:00,200 --> 00:00:01,500\n안녕하세요\n", codec: "h264", output });
    assert.ok(duration(output) > 1.8 && duration(output) < 2.3);
    const streams = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", output]).toString();
    assert.match(streams, /video/);
    assert.match(streams, /audio/);
    await assert.rejects(exportVideo({ ffmpegPath: "", video, codec: "nope", output }), { status: 400 });
    // The mix with ducking really runs.
    const mixed = path.join(root, "mix.wav");
    await mixAudio({ ffmpegPath: "", pieces: [{ file: sound, startSeconds: 0, role: "music" }, { file: sound, startSeconds: 0.5, role: "dialogue" }], duck: true, output: mixed });
    assert.ok(duration(mixed) > 1.9);
    await mkdir(root, { recursive: true });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("export: a sound track shorter than the picture does not cut the end of the video", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vsom-export2-"));
  try {
    const video = path.join(root, "v.mp4");
    const sound = path.join(root, "a.wav");
    ffmpeg("-f", "lavfi", "-i", "testsrc=s=160x96:d=3:r=24", "-pix_fmt", "yuv420p", video);
    ffmpeg("-f", "lavfi", "-i", "sine=frequency=330:duration=1", sound);
    const output = path.join(root, "out.mp4");
    await exportVideo({ ffmpegPath: "", video, audio: sound, codec: "h264", output });
    assert.ok(duration(output) > 2.8, `duration ${duration(output)}`);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("export: the project's music is mixed under the sound of the video, or used alone when the video has none", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vsom-export3-"));
  try {
    const silent = path.join(root, "silent.mp4");
    const loud = path.join(root, "loud.mp4");
    const song = path.join(root, "song.wav");
    ffmpeg("-f", "lavfi", "-i", "testsrc=s=160x96:d=2:r=24", "-pix_fmt", "yuv420p", silent);
    ffmpeg("-f", "lavfi", "-i", "testsrc=s=160x96:d=2:r=24", "-f", "lavfi", "-i", "sine=frequency=220:duration=2", "-shortest", "-pix_fmt", "yuv420p", "-c:a", "aac", loud);
    ffmpeg("-f", "lavfi", "-i", "sine=frequency=660:duration=5", song);
    for (const [name, video] of [["silent", silent], ["loud", loud]]) {
      const output = path.join(root, `${name}-out.mp4`);
      await exportVideo({ ffmpegPath: "", video, music: song, codec: "h264", output });
      const streams = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", output]).toString();
      assert.match(streams, /audio/, name);
      // the music is longer than the picture: the video keeps its length
      assert.ok(duration(output) > 1.8 && duration(output) < 2.4, `${name} ${duration(output)}`);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("seam gains make a clip start in the colour the previous clip ended in, within limits", () => {
  const gains = seamGains([[100, 100, 100], [100, 100, 100], null], [[90, 100, 110], [50, 100, 100], [1, 1, 1]]);
  assert.equal(gains[0], null);
  assert.ok(gains[1][0] === 1.25 && Math.abs(gains[1][1] - 1) < 1e-9);
  assert.ok(gains[2].every((value) => value === 1.25));
  assert.equal(seamGains([null, [100, 100, 100]], [[1, 1, 1], [1, 1, 1]])[1], null);
});

test("auto trim finds where the next clip carries on from the previous one, and cuts nothing for unrelated clips", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vsom-auto-"));
  try {
    const [a, b, c] = ["a", "b", "c"].map((name) => path.join(root, `${name}.mp4`));
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=128x160:d=4:r=24", "-pix_fmt", "yuv420p", a]);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "3", "-i", a, "-pix_fmt", "yuv420p", b]);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=128x160:d=2:r=24", "-pix_fmt", "yuv420p", c]);
    const [first, second] = await autoTrims("", [a, b, c]);
    assert.ok(first > 0.9 && first < 1.1, `trim ${first}`);
    assert.equal(second, 0);
    assert.deepEqual(await autoTrims("", [a, c]), [0, 0]);
    // The recorded length wins over looking at pictures; the last clip is cut like the one before it when it has no record.
    const byRecord = await autoTrims("", [a, b], [3.5, 0.6]);
    assert.ok(Math.abs(byRecord[0] - 0.5) < 0.1 && Math.abs(byRecord[1] - 0.4) < 0.1, `trims ${byRecord}`);
    const long = path.join(root, "long.mp4");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:s=128x160:d=3:r=24", "-pix_fmt", "yuv420p", long]);
    assert.deepEqual(await autoTrims("", [long, long], [2.5, null]), [0.5, 0.5]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
