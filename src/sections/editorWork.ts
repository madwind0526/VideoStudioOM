import { useState } from "react";
import { resolveSize } from "../../shared/settings.mjs";
import { chainFrom, clipPathOf, firstImagePath, lastImagePath, modeOf, needsFirstPicture, slotImages } from "../../shared/scenes.mjs";
import { ApiError, type MediaFile } from "../api";
import { describeReference, type Bible } from "../bible";
import { deleteMedia, importPicture, makeItem, makePrompt, refineItem, startItems, stamp, type MakeItem, type SceneOpt, type SceneOpts } from "./mediaJobs";
import { lacksReference, refsOfScene, sceneItems, sceneSeconds, slotImageItems, slotRecipe, slotText, type SceneInput } from "./sceneJobs";
import { roleOf, withRole } from "./refRoles";
import type { SectionProps } from "./types";

interface Args {
  props: SectionProps;
  scenes: SceneInput[];
  /** The scene options with the project's video mode filled in. */
  opts: SceneOpts;
  setOpt: (id: string, patch: Partial<SceneOpt>) => void;
  bible: Bible | null | undefined;
  images: MediaFile[];
  videos: MediaFile[];
}

const failure = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/**
 * The things the editor does to a clip: make or import or delete its pictures, write its prompt, make its video.
 * They follow what the scenario tab does (ScenarioSection.tsx) so that both tabs make the same files.
 */
export function useEditorWork({ props, scenes, opts, setOpt, bible, images, videos }: Args) {
  const { project, notify } = props;
  const settings = props.view?.effective;
  const [working, setWorking] = useState<string | null>(null);
  const running = props.jobs.current !== null;
  const imageSize = settings ? (resolveSize(settings).image as [number, number]) : null;
  const describe = (path: string) => describeReference(bible, path, images);
  const ctx = settings ? { settings, scenes, opts, bible, images, videos, audio: props.detail?.media.audio } : null;

  async function guard(name: string, fallback: string, run: () => Promise<void>) {
    setWorking(name);
    try {
      await run();
    } catch (e) {
      notify(failure(e, fallback));
    } finally {
      setWorking(null);
    }
  }

  /** A first or last picture made with the prompt maker; one that exists gets the new picture as its next version. */
  const makeSlot = (path: string) =>
    guard(path, "이미지를 만들지 못했습니다.", async () => {
      const slot = slotImages(scenes, opts).find((item) => item.path === path);
      if (!settings || !slot) return;
      const prompt = await makePrompt(project.id, { target: "image", text: slotText(scenes, opts, slot) });
      const exists = images.some((file) => file.path === path);
      const output = exists ? `assets/versions/${path.slice("assets/images/".length, -4)}-${stamp()}.png` : path;
      const recipe = slotRecipe({ scenes, opts, bible, images }, slot, prompt);
      const item = makeItem(settings, recipe, output);
      if (typeof item === "string") return notify(item);
      await startItems(project.id, [{ ...item, final: true, ...(exists ? { candidateOf: path } : {}) }]);
      notify(exists ? "새 버전을 만듭니다. 끝나면 이미지 탭에서 비교하고 고르세요." : "이미지를 만듭니다.");
      props.onJobsChanged();
    });

  /** Every first and last picture the clips still need. */
  const makeMissingSlots = () =>
    guard("slots", "이미지를 만들지 못했습니다.", async () => {
      if (!ctx) return;
      const items: MakeItem[] = [];
      for (const item of slotImageItems(ctx)) items.push(await refineItem(project.id, ctx.settings, item, describe).catch(() => item));
      if (items.length === 0) return notify("만들 이미지가 없습니다.");
      await startItems(project.id, items);
      notify(`${items.length}개 이미지를 차례로 만듭니다.`);
      props.onJobsChanged();
    });

  /** The prompt maker writes the clip prompt of a scene from its input prompt (`idea`, the scene text when empty) and pictures; it is kept with the scene. */
  const writePrompt = (scene: SceneInput, idea: string) =>
    guard(`prompt-${scene.id}`, "프롬프트를 만들지 못했습니다.", async () => {
      const mode = modeOf(opts, scene);
      const refs = mode === "r2v" ? refsOfScene({ bible, images, opts }, scene) : [];
      const at = scenes.findIndex((item) => item.id === scene.id);
      const before = at > 0 ? clipPathOf(scenes[at - 1].id) : "";
      const own = mode !== "r2v" && needsFirstPicture(opts, scene, at) ? firstImagePath(at) : "";
      const first = own && images.some((file) => file.path === own) ? own : mode !== "r2v" && before && videos.some((file) => file.path === before) ? before : undefined;
      const last = mode === "fl2v" ? lastImagePath(scenes, opts, at) : undefined;
      const prompt = await makePrompt(project.id, { target: "video", mode, text: idea.trim() || scene.description || "", duration: sceneSeconds(scene), hasAudio: mode === "s2v", first, last, refs: refs.map((path) => withRole(describe(path), roleOf(opts[scene.id], bible, path))), refPaths: refs });
      setOpt(scene.id, { prompt, idea: idea.trim() || undefined, promptFrom: idea.trim() || undefined });
    });

  /**
   * Videos of scenes. `index` = one scene (a clip that exists is made again as a new version, with the scenes that continue it);
   * without it, every scene that has no clip yet.
   */
  const makeClips = (index?: number) =>
    guard(index === undefined ? "clips" : scenes[index].id, "영상을 만들지 못했습니다.", async () => {
      if (!ctx) return;
      const again = index !== undefined && videos.some((file) => file.path === clipPathOf(scenes[index].id));
      const made = sceneItems(ctx, index === undefined ? {} : { only: again ? chainFrom(scenes, opts, index) : [index], asVersions: again });
      if (made.length === 0) return notify("만들 수 있는 영상이 없습니다. 시작·끝 이미지나 인물 시트가 있는지 확인하세요.");
      const items: MakeItem[] = [];
      // The prompt maker (an LLM) sometimes answers in the wrong form: it is asked once more, and what still fails is said out loud
      // (a clip made from the raw description looks different from the ones made from a written prompt).
      const raw: string[] = [];
      for (const item of made) {
        if (item.final) {
          items.push(item);
          continue;
        }
        const refined = await refineItem(project.id, ctx.settings, item, describe).catch(() => refineItem(project.id, ctx.settings, item, describe)).catch((error) => {
          console.error("prompt maker failed", item.record.source, error);
          raw.push(`${String(item.record.source ?? item.inputs.output_path)} (${error instanceof Error ? error.message : "오류"})`);
          return item;
        });
        items.push({ ...refined, candidateOf: item.candidateOf });
      }
      if (raw.length > 0) notify(`프롬프트를 쓰지 못해 원래 설명 그대로 만드는 장면이 있습니다: ${raw.join(", ")}. 끝난 뒤 모양이 다르면 그 장면을 다시 만들어 보세요.`);
      await startItems(project.id, items);
      notify(`${items.length}개 영상을 차례로 만듭니다.${again ? " 끝나면 클립 정보의 '버전'에서 비교하고 고르세요." : ""}`);
      props.onJobsChanged();
    });

  /** A picture from the file browser becomes the picture of a slot (cut to the video size). */
  const importSlot = (path: string, from: string) =>
    guard(path, "이미지를 가져오지 못했습니다.", async () => {
      if (!imageSize) return;
      await importPicture(project.id, from, path, imageSize);
      notify(`이미지를 가져왔습니다. (${path.replace("assets/images/", "")})`);
      props.onJobsChanged();
    });

  const removeImage = (path: string) =>
    guard(path, "이미지를 지우지 못했습니다.", async () => {
      await deleteMedia(project.id, path);
      notify("이미지를 휴지통으로 보냈습니다.");
      props.onJobsChanged();
    });

  return { working, running, imageSize, makeSlot, makeMissingSlots, writePrompt, makeClips, importSlot, removeImage, missingImages: ctx ? slotImageItems(ctx).length : 0 };
}
