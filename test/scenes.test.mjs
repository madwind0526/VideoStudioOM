import assert from "node:assert/strict";
import { test } from "node:test";

import { chainFrom, clipPathOf, clipStatus, continuesPrevious, defaultMode, isLipSyncDefaults, projectOpts, firstImagePath, lastImagePath, modeOf, pictureMoves, safeName, slotImages, songRange, usesSong, withProjectMode } from "../shared/scenes.mjs";

const scenes = [
  { id: "scene-1", start_seconds: 0, end_seconds: 6 },
  { id: "scene-2", start_seconds: 6, end_seconds: 13 },
  { id: "scene-3", start_seconds: 13, end_seconds: 23 },
  { id: "scene-4", start_seconds: 23, end_seconds: 31 },
];

test("a scene has one clip whose name follows the scene id", () => {
  assert.equal(clipPathOf("scene-10"), "assets/video/clip-scene-10.mp4");
  assert.equal(safeName(" 장면 / 1 "), "장면-1");
  assert.equal(safeName("///"), "item");
});

test("scenes continue the one before by default; the first never does; a scene can start anew", () => {
  assert.equal(continuesPrevious({}, scenes[0], 0), false);
  assert.equal(continuesPrevious({}, scenes[1], 1), true);
  assert.equal(continuesPrevious({ "scene-2": { continuePrevious: false } }, scenes[1], 1), false);
  // reference clips take the last picture of the clip before: the chain ends where a scene starts anew
  const r2v = Object.fromEntries(scenes.map((scene) => [scene.id, { mode: "r2v" }]));
  assert.deepEqual(chainFrom(scenes, { ...r2v, "scene-3": { mode: "r2v", continuePrevious: false } }, 0), [0, 1]);
  assert.deepEqual(chainFrom(scenes, r2v, 1), [1, 2, 3]);
  assert.deepEqual(chainFrom(scenes, { ...r2v, "scene-3": { mode: "r2v", continuePrevious: false } }, 2), [2, 3]);
  // clips made from pictures do not depend on each other
  assert.deepEqual(chainFrom(scenes, {}, 0), [0]);
});

test("the song guides a scene with people unless switched; it needs a song file", () => {
  const lip = { "*": { mode: "r2v", lipSync: true } };
  assert.equal(usesSong(lip, scenes[0], "assets/audio/song.wav", false), true, "a lip sync project uses the music in every scene");
  assert.equal(usesSong({}, scenes[0], "assets/audio/song.wav", true), false, "otherwise the music is only mixed in at the export, people or not");
  assert.equal(usesSong({ "scene-1": { song: true } }, scenes[0], "assets/audio/song.wav", false), false);
  assert.equal(usesSong({ ...lip, "scene-1": { song: false } }, scenes[0], "assets/audio/song.wav", true), false);
  assert.equal(usesSong({}, scenes[0], "", true), false);
  assert.deepEqual(songRange(scenes[1], 7), [6, 7]);
});

test("clip state: none, ready, and stale when the time moved or the clip before was made again", () => {
  const made = (index, extra = {}, mtimeMs = 1000) => ({ path: clipPathOf(scenes[index].id), mtimeMs, versions: 1, record: { createdAt: mtimeMs + 5, audioRange: [scenes[index].start_seconds, 7], ...extra } });
  const state = (index, videos, opts = {}) => clipStatus({ scene: scenes[index], index, scenes, opts, videos });
  assert.equal(state(0, []).state, "none");
  assert.equal(state(0, [made(0)]).state, "ready");

  // the scene moved in time: the song piece of the clip is no longer the scene's
  const moved = { ...scenes[1], start_seconds: 10 };
  assert.equal(clipStatus({ scene: moved, index: 1, scenes, opts: {}, videos: [made(1)] }).state, "stale");

  // the clip before was made again after this one: stale; with an older file (a version chosen back) it is fine again
  const continued = made(1, { continuedFrom: clipPathOf("scene-1") }, 2000);
  assert.deepEqual(state(1, [made(0, {}, 3000), continued]).reasons, ["앞 장면 영상이 바뀌었습니다"]);
  assert.equal(state(1, [made(0, {}, 1500), continued]).state, "ready");
  // switched to start anew: no longer depends on the clip before
  assert.equal(state(1, [made(0, {}, 3000), continued], { "scene-2": { continuePrevious: false } }).state, "ready");
});

test("pictures: connected clips share one, a cut adds one; names follow the clip number", () => {
  assert.equal(modeOf({}, scenes[0]), "fl2v");
  assert.equal(firstImagePath(0), "assets/images/1-1.png");
  const names = (opts) => slotImages(scenes, opts).map((slot) => slot.path.replace("assets/images/", "").replace(".png", ""));
  // 4 clips all connected: 5 pictures (the last clip has its own end picture)
  assert.deepEqual(names({}), ["1-1", "2-1", "3-1", "4-1", "4-2"]);
  // all cut: 2 pictures per clip
  const cut = Object.fromEntries(scenes.map((scene) => [scene.id, { continuePrevious: false }]));
  assert.deepEqual(names(cut), ["1-1", "1-2", "2-1", "2-2", "3-1", "3-2", "4-1", "4-2"]);
  // one cut between clip 2 and 3: 6 pictures
  assert.deepEqual(names({ "scene-3": { continuePrevious: false } }), ["1-1", "2-1", "2-2", "3-1", "4-1", "4-2"]);
  // the end of a clip is the start of the next when they are connected
  assert.equal(lastImagePath(scenes, {}, 0), "assets/images/2-1.png");
  assert.equal(lastImagePath(scenes, { "scene-2": { continuePrevious: false } }, 0), "assets/images/1-2.png");
  assert.equal(lastImagePath(scenes, {}, 3), "assets/images/4-2.png");
  // a shared picture is marked; reference clips do not need pictures
  assert.deepEqual(slotImages(scenes, {}).filter((slot) => slot.shared).map((slot) => slot.path), ["assets/images/2-1.png", "assets/images/3-1.png", "assets/images/4-1.png"]);
  assert.deepEqual(slotImages(scenes, { "scene-2": { mode: "r2v" } }).map((slot) => slot.index), [0, 0, 2, 3, 3]);
});

test("a clip made from pictures is out of date when a picture was made or replaced after it", () => {
  const record = { first: "assets/images/1-1.png", last: "assets/images/2-1.png", createdAt: 5000 };
  const videos = [{ path: clipPathOf("scene-1"), mtimeMs: 4000, versions: 1, record }];
  const state = (images) => clipStatus({ scene: scenes[0], index: 0, scenes, opts: {}, videos, images });
  assert.equal(state([{ path: "assets/images/1-1.png", mtimeMs: 3000 }, { path: "assets/images/2-1.png", mtimeMs: 3000 }]).state, "ready");
  assert.deepEqual(state([{ path: "assets/images/1-1.png", mtimeMs: 3000 }, { path: "assets/images/2-1.png", mtimeMs: 9000 }]).reasons, ["끝 이미지가 바뀌었습니다"]);
  assert.deepEqual(state([{ path: "assets/images/1-1.png", mtimeMs: 9000 }]).reasons, ["시작 이미지가 바뀌었습니다"]);
});

test("a scene added in the middle: the pictures of the scenes after it move one number up and the shared one stays for both neighbours", () => {
  const added = [scenes[0], scenes[1], { id: "scene-5", start_seconds: 13, end_seconds: 18 }, ...scenes.slice(2)];
  const { moves, clips } = pictureMoves(scenes, {}, added, {});
  const to = (path) => moves.find((move) => move.to === path)?.from;
  assert.equal(to("assets/images/1-1.png"), "assets/images/1-1.png");
  assert.equal(to("assets/images/3-1.png"), "assets/images/3-1.png");
  // the new scene has no picture of its own for its end; the old shared picture is its next scene's start now
  assert.equal(to("assets/images/4-1.png"), "assets/images/3-1.png");
  assert.equal(to("assets/images/5-1.png"), "assets/images/4-1.png");
  assert.equal(to("assets/images/5-2.png"), "assets/images/4-2.png");
  assert.deepEqual(clips.map((item) => item.clip), ["assets/video/clip-scene-3.mp4", "assets/video/clip-scene-4.mp4"]);
  // nothing changes without a change
  assert.ok(pictureMoves(scenes, {}, scenes, {}).moves.every((move) => move.from === move.to || move.from === null));
  // a deleted scene puts its pictures aside
  const deleted = pictureMoves(scenes, {}, scenes.slice(0, 3), {});
  assert.ok(deleted.moves.some((move) => move.from === "assets/images/4-2.png" && move.to === null));
});

test("chain clips (T2V, I2V, S2V) have a picture only where a chain starts; S2V always uses the song; a reference clip has no picture", () => {
  // scene-1 starts the chain, scene-2 is cut (own picture), scene-3 is connected, scene-4 is a reference clip
  const opts = { "*": { mode: "i2v" }, "scene-2": { continuePrevious: false }, "scene-4": { mode: "r2v" } };
  assert.deepEqual(slotImages(scenes, opts).map((slot) => slot.path), ["assets/images/1-1.png", "assets/images/2-1.png"]);
  assert.deepEqual(chainFrom(scenes, opts, 0), [0]);
  assert.deepEqual(chainFrom(scenes, opts, 1), [1, 2, 3]);
  // a sound clip (s2v) is made with its own spoken audio, never with the music
  assert.equal(usesSong({ "*": { mode: "s2v" } }, scenes[1], "song.wav", true), false);
  assert.equal(usesSong({ "*": { mode: "i2v" } }, scenes[1], "song.wav", false), false);
  assert.equal(modeOf({ "scene-1": { mode: "nonsense" } }, scenes[0]), "fl2v");
  // an unchanged list moves nothing: the pictures stay where they are
  const { moves } = pictureMoves(scenes, opts, scenes, opts);
  assert.ok(moves.every((move) => move.from === move.to));
  // fl2v keeps its pairs: only the clips from two pictures do not depend on each other
  assert.deepEqual(chainFrom(scenes, {}, 1), [1]);
});

test("T2V clips have no picture at all; lip sync is reference clips that always use the music", () => {
  assert.deepEqual(slotImages(scenes, { "*": { mode: "t2v" } }), []);
  const defaults = { videoMode: "LIPSYNC", audioSource: "input" };
  assert.equal(defaultMode(defaults), "r2v");
  assert.equal(isLipSyncDefaults(defaults), true);
  assert.equal(isLipSyncDefaults({ videoMode: "LIPSYNC", audioSource: "s2v" }), false, "the spoken-audio source wins");
  const opts = projectOpts({}, defaults);
  assert.equal(usesSong(opts, scenes[0], "song.wav", false), true, "every scene, with or without people");
  assert.equal(usesSong({ ...opts, "scene-1": { song: false } }, scenes[0], "song.wav", true), false);
  assert.equal(usesSong(opts, scenes[0], "", true), false, "no music, no guide");
  assert.equal(usesSong(projectOpts({}, { videoMode: "R2V" }), scenes[0], "song.wav", true), false, "plain r2v does not use the music");
});

test("the project's video mode is the way every clip is made unless a scene says otherwise", () => {
  assert.equal(defaultMode({ videoMode: "R2V", audioSource: "input" }), "r2v");
  assert.equal(defaultMode({ videoMode: "I2V", audioSource: "s2v" }), "s2v");
  assert.equal(defaultMode({ videoMode: "T2V" }), "t2v");
  assert.equal(defaultMode({ videoMode: "nonsense" }), "r2v");
  const opts = withProjectMode({ "scene-2": { mode: "i2v" } }, "r2v");
  assert.deepEqual(scenes.map((scene) => modeOf(opts, scene)), ["r2v", "i2v", "r2v", "r2v"]);
});

test("a lip sync video starts where the song begins: the scene's piece of the song is counted from the song start", async () => {
  const { projectOpts, songRange, clipStatus } = await import("../shared/scenes.mjs");
  const defaults = { videoMode: "LIPSYNC", audioSource: "input", songStart: 12.5 };
  const opts = projectOpts(null, defaults);
  assert.deepEqual(songRange({ start_seconds: 5 }, 4, opts), [17.5, 4]);
  assert.deepEqual(songRange({ start_seconds: 5 }, 4, projectOpts(null, { videoMode: "LIPSYNC", audioSource: "input" })), [5, 4]);
  const scene = { id: "scene-1", start_seconds: 5, end_seconds: 9 };
  const videos = [{ path: "assets/video/clip-scene-1.mp4", record: { audioRange: [17.5, 4] }, mtimeMs: 1 }];
  assert.equal(clipStatus({ scene, index: 0, scenes: [scene], opts, videos }).state, "ready");
  // the song start moved: the clip was made for another piece of the song
  assert.equal(clipStatus({ scene, index: 0, scenes: [scene], opts: projectOpts(null, { ...defaults, songStart: 0 }), videos }).state, "stale");
});

test("alignScenesToCuts moves a boundary onto the nearest cut and keeps scenes 2-15 s", async () => {
  const { alignScenesToCuts } = await import("../shared/scenes.mjs");
  const scenes = [{ id: "a", start_seconds: 0, end_seconds: 5 }, { id: "b", start_seconds: 5, end_seconds: 10 }];
  const done = alignScenesToCuts(scenes, [3.12, 10.1]);
  assert.deepEqual(done.scenes.map((s) => [s.start_seconds, s.end_seconds]), [[0, 3.1], [3.1, 10]]);
  assert.deepEqual(done.moved, [{ from: 5, to: 3.1 }]);
  assert.deepEqual(done.loose, []);
  // too far, or it would leave a scene shorter than 2 s: nothing moves, the cut stays inside a scene
  const far = alignScenesToCuts(scenes, [1], 2);
  assert.deepEqual(far.scenes, scenes);
  assert.deepEqual(far.loose, [1]);
  assert.equal(scenes[0].end_seconds, 5);
});
