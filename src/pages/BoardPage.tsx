import { Check, Play, RefreshCw, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, mediaUrl, type MediaFile } from "../api";
import Lightbox, { stepIn } from "../components/Lightbox";
import { samplingInputs, useModelChoice } from "../components/ModelPicker";
import ReferenceGrid, { coverOf, refUrl, useCatalog, type Catalog, type RefItem } from "../components/ReferenceGrid";
import Slideshow from "../components/Slideshow";
import { resolveSize, ASPECTS } from "../../shared/settings.mjs";
import { ANGLES, AXES, BACKGROUNDS, DUO_POSES, LIGHTS, SLOTS, boardProblems, boardPrompt, hashOf, isDuo, kreaBoardPrompt, labelOf, type AxisId } from "../../shared/board.mjs";
import { startItems, stamp, type MakeItem } from "../sections/mediaJobs";
import type { SectionProps } from "../sections/types";

const PROJECT = "_images";
const STORE = "imageBoard";

/** One value of a thing: a reference picture (`rel`), a picture of the image library (`path`) or words (`text`). */
interface Choice {
  key: string;
  label: string;
  rel?: string;
  path?: string;
  text?: string;
  adult?: boolean;
  duo?: boolean;
}
type Base = Choice | "none" | undefined;
type ThingId = AxisId | "portrait2";
interface Board {
  /** Chosen before anything else: how many people, and what shows them. */
  people: 0 | 1 | 2;
  person: "" | "portrait" | "sheet";
  x: AxisId | "";
  y: AxisId | "";
  values: Partial<Record<AxisId, Choice[]>>;
  base: Partial<Record<ThingId, Base>>;
  custom: string;
  /** The outfits of a couple, as words. */
  outfit1: string;
  outfit2: string;
  /** How a couple wears one outfit picture. */
  couple: "same" | "match";
  /** A drawn (anime) outfit: made into real clothes, or kept as drawn. */
  drawnStyle: "real" | "keep";
  depth: boolean;
  /** Which drawing of a pose goes to the model (a pose without a line drawing gives its 3D picture). */
  poseLook: "3d" | "line";
  megapixels: number;
  aspect: string;
  /** Set by "최종 결정": the grid below shows this board. */
  confirmed: boolean;
}

const EMPTY: Board = { people: 0, person: "", x: "", y: "", values: {}, base: {}, custom: "", outfit1: "", outfit2: "", couple: "match", drawnStyle: "real", depth: true, poseLook: "3d", megapixels: 1, aspect: "4x3", confirmed: false };
const saved = (): Board => {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(STORE) ?? "{}") };
  } catch {
    return EMPTY;
  }
};

const thumbOf = (choice: Choice) => (choice.rel ? refUrl(choice.rel, "thumb") : choice.path ? mediaUrl(PROJECT, choice.path) : "");
const fromRef = (item: RefItem): Choice => ({ key: item.id, label: item.name, rel: coverOf(item), ...(item.adult ? { adult: true } : {}), ...(item.duo ? { duo: true } : {}) });
const fromFile = (file: MediaFile): Choice => ({ key: file.path, label: file.path.split("/").pop()!, path: file.path });

interface Cell {
  /** Why the cell cannot be made (a pose without that angle), or "". */
  missing: string;
  name: string;
  prompt: string;
  /** Reference pictures in slot order: a library file (`rel`) or a project file (`path`). */
  files: { slot: string; rel?: string; path?: string }[];
}

export default function BoardPage({ props, images, jobTick }: { props: SectionProps; images: MediaFile[]; jobTick: number }) {
  const { jobs, notify, onJobsChanged } = props;
  const catalog = useCatalog();
  const [board, setBoard] = useState<Board>(saved);
  // The number of people and the kind of person picture decide which pictures are asked for and which models can take them.
  const ready = board.people > 0 && board.person !== "";
  const hasDuo = board.people === 2;
  const sheet = board.person === "sheet";
  const model = useModelChoice("r2i", (item) => item.tool === "comfyui_image_edit" || (!hasDuo && !sheet && (item.input as { model?: string } | undefined)?.model === "krea2-identity"), { notify }, { key: "board", first: "qwen-edit-2.1" });
  const krea = model.tool === "comfyui_edit_model";
  const [picking, setPicking] = useState<{ thing: ThingId; mode: "values" | "base" } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [made, setMade] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [sliding, setSliding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = jobs.current !== null;
  const [version, setVersion] = useState(0);

  const set = (patch: Partial<Board>) => {
    setBoard((now) => {
      const next = { ...now, confirmed: false, ...patch };
      try {
        localStorage.setItem(STORE, JSON.stringify(next));
      } catch {
        // Only remembered when the browser lets it.
      }
      return next;
    });
  };

  const setPeople = (people: 1 | 2) => {
    if (people === board.people) return;
    const fits = (choice: Choice) => isDuo(choice) === (people === 2);
    const base = { ...board.base };
    if (base.pose && base.pose !== "none" && !fits(base.pose)) delete base.pose;
    if (people === 1) {
      delete base.portrait2;
    }
    const axes = people === 2 ? { x: board.x === "costume" ? ("" as const) : board.x, y: board.y === "costume" ? ("" as const) : board.y } : {};
    set({ people, base, ...axes, values: { ...board.values, pose: (board.values.pose ?? []).filter(fits) } });
  };
  const setPerson = (person: "portrait" | "sheet") => {
    if (person === board.person) return;
    const base = { ...board.base };
    delete base.portrait;
    delete base.portrait2;
    set({ person, base, values: { ...board.values, portrait: [] } });
  };

  const [width, height] = resolveSize({ defaults: { sizeMegapixels: board.megapixels, aspect: board.aspect, orientation: "portrait", customSize: { generate: [1024, 1024] } } } as Parameters<typeof resolveSize>[0]).generate as [number, number];

  // Saved choices keep the picture's path; follow the library when its files move.
  useEffect(() => {
    if (!catalog) return;
    const covers = new Map([...catalog.pose, ...catalog.costume, ...catalog.portrait, ...catalog.character].map((item) => [item.id, coverOf(item)]));
    const fresh = (choice: Choice): Choice => (choice.rel && covers.has(choice.key) ? { ...choice, rel: covers.get(choice.key) } : choice);
    setBoard((now) => ({
      ...now,
      base: Object.fromEntries(Object.entries(now.base).map(([thing, choice]) => [thing, choice && choice !== "none" ? fresh(choice) : choice])),
      values: Object.fromEntries(Object.entries(now.values).map(([thing, list]) => [thing, list.map(fresh)])),
    }));
  }, [catalog]);

  const poseItem = useCallback((choice: Base) => (choice && choice !== "none" ? catalog?.pose.find((item) => item.id === choice.key) : undefined), [catalog]);

  const cellOf = (xv: Choice, yv: Choice): Cell => {
    const pick = (thing: ThingId): Base => (thing === board.x ? xv : thing === board.y ? yv : board.base[thing]);
    const chosen = (thing: ThingId): Choice | undefined => {
      const value = pick(thing);
      return value && value !== "none" ? value : undefined;
    };
    const pose = poseItem(pick("pose"));
    const angle = pose ? chosen("angle")?.key : undefined;
    const view = pose && angle ? pose.angles?.[angle] : undefined;
    if (pose && !view) return { missing: "이 포즈에 없는 각도", name: "", prompt: "", files: [] };
    const poseFile = view && ((board.poseLook === "line" && view.line) || view.file);
    const poseWords = (item: RefItem) => [item.posture, item.en].filter(Boolean).join(", ");
    // The English description of a chosen library person (a picture of the user's own has none).
    const personOf = (thing: ThingId) => (sheet ? catalog?.character : catalog?.portrait)?.find((item) => item.id === chosen(thing)?.key);
    const hairOf = (thing: ThingId) => (sheet ? personOf(thing)?.hair : personOf(thing)?.en);
    if (krea) {
      const portrait = chosen("portrait");
      const costume = chosen("costume");
      const files = [...(view ? [{ slot: "pose", rel: poseFile, path: undefined }] : []), { slot: "portrait", rel: portrait?.rel, path: portrait?.path }];
      const prompt = kreaBoardPrompt({ pose: Boolean(view), poseName: view ? poseWords(pose!) : undefined, hair: hairOf("portrait"), outfit: costume && catalog?.costume.find((item) => item.id === costume.key)?.keywords, angle, light: chosen("light")?.text, background: chosen("background")?.text, custom: board.custom.trim() });
      return { missing: "", name: `board-${hashOf({ model: model.id, width, height, sampling: model.sampling, prompt, files })}.png`, prompt, files };
    }
    const duo = Boolean(pose && isDuo({ key: pose.id, duo: pose.duo }));
    const outfitOf = (thing: ThingId) => catalog?.costume.find((item) => item.id === chosen(thing)?.key)?.keywords;
    const bySlot: Record<string, { rel?: string; path?: string } | undefined> = {
      portrait: chosen("portrait"),
      portrait2: duo ? chosen("portrait2") : undefined,
      pose: view ? { rel: poseFile } : undefined,
      angle: view?.depth && board.depth ? { rel: view.depth } : undefined,
      costume: duo && sheet ? undefined : chosen("costume"),
      light: chosen("light")?.text ? undefined : chosen("light"),
      background: chosen("background")?.text ? undefined : chosen("background"),
    };
    const files = SLOTS.filter((slot) => bySlot[slot.id]).map((slot) => ({ slot: slot.id, rel: bySlot[slot.id]!.rel, path: bySlot[slot.id]!.path }));
    const prompt = boardPrompt(Object.fromEntries(files.map((file) => [file.slot, true])), { angle, light: chosen("light")?.text, background: chosen("background")?.text, custom: board.custom.trim(), outfitName: outfitOf("costume"), drawnOutfit: catalog?.costume.find((item) => item.id === chosen("costume")?.key)?.drawn, drawnStyle: board.drawnStyle, couple: board.couple, outfit1: sheet ? undefined : board.outfit1, outfit2: sheet ? undefined : board.outfit2, duoPose: duo ? (DUO_POSES[pose!.id] ?? pose!.en) : undefined, sheet, poseName: duo || !pose ? undefined : poseWords(pose), hair1: hairOf("portrait"), hair2: duo ? hairOf("portrait2" as ThingId) : undefined, sheetOutfit1: sheet ? personOf("portrait")?.outfit : undefined, sheetOutfit2: sheet && duo ? personOf("portrait2" as ThingId)?.outfit : undefined });
    const name = `board-${hashOf({ model: model.id, width, height, sampling: model.sampling, prompt, files })}.png`;
    return { missing: "", name, prompt, files };
  };

  const xs = board.x ? (board.values[board.x] ?? []) : [];
  const ys = board.y ? (board.values[board.y] ?? []) : [];
  const problems = ready ? boardProblems(board) : ["먼저 인원과 인물 자료를 고르세요."];
  // A library picture can be deleted after it was chosen.
  const gone = (["portrait", "portrait2", "pose", "costume"] as const).filter((thing) => {
    const kind = thing === "pose" || thing === "costume" ? thing : sheet ? "character" : "portrait";
    const list = thing === board.x || thing === board.y ? (board.values[thing] ?? []) : [board.base[thing]];
    return catalog && list.some((value) => value && value !== "none" && value.rel && !catalog[kind].some((item) => item.id === value.key));
  });
  if (ready && gone.length) problems.push(`${gone.map((thing) => (thing === "portrait2" ? "인물 2" : labelOf(thing))).join("·")}: 지워진 그림이 골라져 있습니다. 다시 고르세요.`);
  if (krea) {
    const pictured = (["light", "background"] as const).filter((thing) => {
      const list = thing === board.x || thing === board.y ? (board.values[thing] ?? []) : [board.base[thing]];
      return list.some((value) => value && value !== "none" && !value.text);
    });
    if (pictured.length) problems.push(`Krea 2는 ${pictured.map(labelOf).join("·")}을 글(목록·직접 입력)로만 씁니다. 그림 대신 글을 고르세요.`);
  }
  const cells = problems.length === 0 && catalog ? ys.map((yv) => xs.map((xv) => cellOf(xv, yv))) : [];
  const flat = cells.flat().filter((cell) => !cell.missing);
  const names = flat.map((cell) => cell.name);
  const nameKey = names.join(",");

  useEffect(() => {
    if (!nameKey) return setMade(new Set());
    api<{ made: string[] }>("POST", "/api/reference/made", { names: nameKey.split(",") }).then((data) => setMade(new Set(data.made)), () => undefined);
  }, [nameKey, jobTick, running, version]);

  const outputs = names.filter((name) => made.has(name)).map((name) => `assets/images/${name}`);
  const url = (path: string) => mediaUrl(PROJECT, path, images.find((file) => file.path === path)?.mtimeMs ?? version);

  async function itemOf(cell: Cell, again: boolean, copied: Map<string, string>): Promise<MakeItem> {
    const paths: string[] = [];
    for (const file of cell.files) {
      // The same person, pose or outfit is in many cells: each picture is copied into the project once.
      if (!file.path && !copied.has(file.rel!)) copied.set(file.rel!, (await api<{ path: string }>("POST", "/api/reference/use", { rel: file.rel })).path);
      paths.push(file.path ?? copied.get(file.rel!)!);
    }
    const target = `assets/images/${cell.name}`;
    if (krea) {
      return {
        tool: model.tool,
        label: "조합판",
        record: { kind: "image", prompt: cell.prompt, editFrom: paths, imageModel: model.id, ...(Object.keys(model.sampling).length ? { sampling: model.sampling } : {}) } as never,
        inputs: { ...model.inputs, prompt: cell.prompt, reference_image_path: paths[0], reference_image_paths: paths.slice(1), width, height, ...samplingInputs(model, 0), output_path: again ? `assets/versions/${cell.name.slice(0, -4)}-${stamp()}.png` : target },
        ...(again ? { candidateOf: target } : {}),
      };
    }
    return {
      tool: "comfyui_image_edit",
      label: "조합판",
      record: { kind: "image", prompt: cell.prompt, editRefs: paths, imageModel: model.id, ...(Object.keys(model.sampling).length ? { sampling: model.sampling } : {}) },
      inputs: { prompt: cell.prompt, blank_canvas: true, reference_image_paths: paths, width, height, ...samplingInputs(model, 0), output_path: again ? `assets/versions/${cell.name.slice(0, -4)}-${stamp()}.png` : target },
      ...(again ? { candidateOf: target } : {}),
    };
  }

  async function make(list: Cell[], again = false) {
    if (list.length === 0) return notify("이미 모두 만들어져 있습니다.");
    setError("");
    setBusy(true);
    try {
      const items: MakeItem[] = [];
      const copied = new Map<string, string>();
      for (const cell of list) items.push(await itemOf(cell, again, copied));
      await startItems(PROJECT, items);
      notify(`${items.length}장을 차례로 만듭니다.`);
      setVersion(Date.now());
      onJobsChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "작업을 시작하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function decide() {
    setReviewing(false);
    set({ confirmed: true });
    void make(flat.filter((cell) => !made.has(cell.name)));
  }

  if (!catalog) return <p className="muted">자료를 읽는 중입니다...</p>;

  const onAxis = (thing: ThingId) => thing === board.x || thing === board.y;
  const chosenOf = (thing: ThingId): Choice[] => {
    if (onAxis(thing)) return board.values[thing as AxisId] ?? [];
    const value = board.base[thing];
    return value && value !== "none" ? [value] : [];
  };
  const open_ = (thing: ThingId) => setPicking({ thing, mode: onAxis(thing) ? "values" : "base" });
  const personName = sheet ? "캐릭터 시트" : "초상";
  const titleOf = (thing: ThingId) => (thing === "portrait" ? (hasDuo ? `${personName} 1` : personName) : thing === "portrait2" ? `${personName} 2` : labelOf(thing));
  const photoBackground = chosenOf("background").some((value) => !value.text);

  // The numbered pictures: the people, the pose, then the outfits.
  const personGuide = sheet ? "캐릭터 시트 목록에서 고릅니다. 얼굴, 머리, 체형을 가져옵니다." : "얼굴이 크게 나온 정면 초상이 좋습니다.";
  const outfitGuide = krea ? "Krea 2는 이 그림을 넣지 않고 의상의 키워드를 글로 전합니다." : sheet ? "없음이면 시트의 옷을 그대로 씁니다. 다른 의상을 고르면 시트의 옷과 섞일 수 있습니다." : "옷 전체가 보이는 의상입니다. 신발과 가방이 보이면 함께 입힙니다.";
  const slots: { thing: ThingId; guide: string }[] = [
    { thing: "portrait", guide: hasDuo ? `여성 모형 자리의 사람입니다. ${personGuide}` : personGuide },
    ...(hasDuo ? [{ thing: "portrait2" as const, guide: `남성 모형 자리의 사람입니다. ${personGuide}` }] : []),
    { thing: "pose", guide: hasDuo ? "2인 포즈만 나옵니다." : "1인 포즈만 나옵니다." },
    ...(hasDuo && sheet ? [] : [{ thing: "costume" as const, guide: hasDuo ? "선택 사항입니다. 넣으면 두 사람이 이 옷으로 커플룩을 입고, 없음이면 아래 글을 씁니다." : outfitGuide }]),
    ...(photoBackground ? [{ thing: "background" as const, guide: "사람이 없는 장소 사진이 좋습니다." }] : []),
  ];
  const words: ThingId[] = ["angle", "light", ...(photoBackground ? [] : (["background"] as const))];
  const baseThings: { id: ThingId; label: string }[] = [...slots.map((slot) => slot.thing), ...words].filter((id) => !onAxis(id)).map((id) => ({ id, label: titleOf(id) }));
  const chip = (choice: Choice) => (
    <span key={choice.key} className="chip" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      {thumbOf(choice) && <img src={thumbOf(choice)} alt="" style={{ width: 34, height: 44, objectFit: "contain" }} />}
      {choice.label}
    </span>
  );
  const axisSelect = (which: "x" | "y") => (
    <div className="field">
      <label htmlFor={`board-${which}`}>{which.toUpperCase()}축</label>
      <select
        id={`board-${which}`}
        value={board[which]}
        onChange={(event) => {
          const axis = event.target.value as AxisId | "";
          const other = which === "x" ? board.y : board.x;
          const carried = axis === "pose" && !board.values.pose?.length && board.base.pose && board.base.pose !== "none" ? { values: { ...board.values, pose: [board.base.pose] } } : {};
          set({ [which]: axis, ...carried, ...(axis && axis === other ? { [which === "x" ? "y" : "x"]: "" } : {}) });
        }}
      >
        <option value="">고르세요</option>
        {AXES.map((axis) => (axis.id === "portrait" && sheet ? { ...axis, label: "캐릭터 시트" } : axis)).filter((axis) => axis.id !== (which === "x" ? board.y : board.x) && !(hasDuo && axis.id === "costume")).map((axis) => (
          <option key={axis.id} value={axis.id}>
            {axis.label}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <section className="gen-card">
      <h3>조합판</h3>
      <span className="hint">두 항목을 X, Y로 두고 나머지는 고정값(Base)으로 정해 한 번에 비교합니다. 이미 만든 조합은 다시 만들지 않습니다.</span>
      <h4>1. 만들 구성</h4>
      <div className="row" style={{ gap: 24, flexWrap: "wrap", border: "1px solid var(--line, #8884)", padding: 10 }}>
        <div className="row" style={{ gap: 6, alignItems: "center" }}>
          <strong>인원</strong>
          {([1, 2] as const).map((count) => (
            <button key={count} className={`btn${board.people === count ? " primary" : ""}`} type="button" aria-pressed={board.people === count} onClick={() => setPeople(count)}>
              {count}인 포즈
            </button>
          ))}
        </div>
        <div className="row" style={{ gap: 6, alignItems: "center" }}>
          <strong>인물 자료</strong>
          {(["portrait", "sheet"] as const).map((person) => (
            <button key={person} className={`btn${board.person === person ? " primary" : ""}`} type="button" aria-pressed={board.person === person} onClick={() => setPerson(person)}>
              {person === "sheet" ? "캐릭터 시트" : "초상"}
            </button>
          ))}
        </div>
      </div>
      {!ready && <span className="hint">두 가지를 고르면 아래를 쓸 수 있습니다.</span>}

      <fieldset disabled={!ready} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, opacity: ready ? 1 : 0.5 }}>
      {model.picker}
      <span className="hint">
        {krea ? "Krea 2: 포즈 그림과 초상만 그림으로 넣습니다. 의상 세부는 원본과 다를 수 있습니다." : "Qwen Image 2.1: 의상과 포즈 그림을 그대로 넣습니다."}
        {hasDuo || sheet ? " 2인 포즈와 캐릭터 시트는 Qwen Image 2.1만 씁니다." : ""}
      </span>

      <h4>2. 비교할 두 항목</h4>
      <div className="fields">
        {axisSelect("x")}
        {axisSelect("y")}
      </div>

      {board.x && board.y && (
        <>
          <h4>3. 참조 그림</h4>
          <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "stretch" }}>
            {slots.map(({ thing, guide }, index) => (
              <div key={thing} style={{ width: 210, border: "1px solid var(--line, #8884)", padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                <strong>
                  그림 {index + 1} · {titleOf(thing)}
                </strong>
                <span className="hint">{guide}</span>
                {onAxis(thing) && <span className="hint">{thing === board.x ? "X" : "Y"}축에서 비교</span>}
                {chosenOf(thing).map(chip)}
                {chosenOf(thing).length === 0 && (board.base[thing] === "none" ? <span className="muted">없음</span> : <span className="error">고르지 않음</span>)}
                <button className="btn" type="button" style={{ marginTop: "auto" }} onClick={() => open_(thing)}>
                  {titleOf(thing)} 고르기
                </button>
              </div>
            ))}
          </div>

          {hasDuo && !sheet && chosenOf("costume").length > 0 && (
            <div className="row" style={{ gap: 6, marginTop: 8, alignItems: "center" }}>
              <strong>커플 의상</strong>
              {(["match", "same"] as const).map((way) => (
                <button key={way} className={`btn${board.couple === way ? " primary" : ""}`} type="button" aria-pressed={board.couple === way} onClick={() => set({ couple: way })}>
                  {way === "match" ? "맞춰 입기" : "똑같이 입기"}
                </button>
              ))}
              <span className="hint">맞춰 입기는 두 번째 사람에게 같은 색과 소재의 남성용 옷을 입힙니다. 똑같이 입기는 남녀 공용 커플룩(티셔츠, 후드 등)일 때 가능합니다. 치마나 원피스는 남성에게도 그대로 입혀집니다.</span>
            </div>
          )}

          {!krea && chosenOf("costume").some((choice) => catalog?.costume.find((item) => item.id === choice.key)?.drawn) && (
            <div className="row" style={{ gap: 6, marginTop: 8, alignItems: "center" }}>
              <strong>애니 의상</strong>
              {(["real", "keep"] as const).map((way) => (
                <button key={way} className={`btn${board.drawnStyle === way ? " primary" : ""}`} type="button" aria-pressed={board.drawnStyle === way} onClick={() => set({ drawnStyle: way })}>
                  {way === "real" ? "실사 옷으로" : "애니 그대로"}
                </button>
              ))}
              <span className="hint">사람과 배경은 어느 쪽이든 실사입니다.</span>
            </div>
          )}

          <h4>4. 글로 전하는 것</h4>
          {words.map((id) => {
            if (id === "angle" && !onAxis("pose") && board.base.pose === "none") return null;
            return (
              <div key={id} className="row" style={{ gap: 8, marginBottom: 6, flexWrap: "wrap", alignItems: "center" }}>
                <button className="btn" type="button" style={{ minWidth: 130 }} onClick={() => open_(id)}>
                  {titleOf(id)}
                </button>
                {chosenOf(id).map(chip)}
                {chosenOf(id).length === 0 && (board.base[id] === "none" ? <span className="muted">없음</span> : <span className="error">고르지 않음</span>)}
              </div>
            );
          })}

          <div className="fields" style={{ marginTop: 10 }}>
            {hasDuo && !sheet && chosenOf("costume").length === 0 &&
              ([1, 2] as const).map((index) => (
                <div className="field wide" key={index}>
                  <label htmlFor={`board-outfit${index}`}>의상 {index} (영어, {index === 1 ? "여성" : "남성"} 모형)</label>
                  <input id={`board-outfit${index}`} value={board[`outfit${index}`]} maxLength={300} placeholder="비우면 흰 셔츠와 긴 바지" onChange={(event) => set({ [`outfit${index}`]: event.target.value })} />
                </div>
              ))}
            <div className="field">
              <label htmlFor="board-size">크기</label>
              <select id="board-size" value={board.megapixels} onChange={(event) => set({ megapixels: Number(event.target.value) })}>
                {[0.5, 1, 2].map((value) => (
                  <option key={value} value={value}>
                    {value}MP
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="board-aspect">비율 (세로)</label>
              <select id="board-aspect" value={board.aspect} onChange={(event) => set({ aspect: event.target.value })}>
                {ASPECTS.map((item: { id: string }) => (
                  <option key={item.id} value={item.id}>
                    {item.id.split("x").reverse().join(":")}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="board-pose-look">포즈 그림</label>
              <select id="board-pose-look" value={board.poseLook} onChange={(event) => set({ poseLook: event.target.value as Board["poseLook"] })}>
                <option value="3d">3D 마네킹</option>
                <option value="line">선화 (있는 포즈만)</option>
              </select>
            </div>
            {!krea && (
            <label className="row" style={{ gap: 6 }} title="포즈의 깊이(depth) 그림을 각도 참조로 함께 넣습니다.">
              <input type="checkbox" checked={board.depth} onChange={(event) => set({ depth: event.target.checked })} /> 각도 참조(깊이 그림) 넣기
            </label>
            )}
            <div className="field wide">
              <label htmlFor="board-custom">모든 칸에 덧붙일 설명 (선택, 영어)</label>
              <textarea id="board-custom" rows={2} value={board.custom} maxLength={1000} onChange={(event) => set({ custom: event.target.value })} />
            </div>
          </div>

          <div className="row" style={{ gap: 10, marginTop: 10, flexWrap: "wrap", alignItems: "center" }}>
            <button className="btn primary" type="button" disabled={problems.length > 0} onClick={() => setReviewing(true)}>
              <Check size={15} /> 선택 확인
            </button>
            {problems.length > 0 && <span className="hint">{problems.join(" ")}</span>}
          </div>
        </>
      )}
      </fieldset>
      {error && <p className="error">{error}</p>}

      {board.confirmed && cells.length > 0 && (
        <>
          <div className="row" style={{ gap: 8, margin: "16px 0 8px", alignItems: "center" }}>
            <h4 style={{ margin: 0 }}>
              결과 <span className="count">{outputs.length}/{names.length}</span>
            </h4>
            <button className="btn" type="button" disabled={outputs.length === 0} onClick={() => setSliding(true)}>
              <Play size={15} /> 슬라이드 보기
            </button>
            <button className="btn" type="button" disabled={busy || running || outputs.length === names.length} onClick={() => void make(flat.filter((cell) => !made.has(cell.name)))}>
              <Sparkles size={15} /> {running ? "만드는 중" : "빠진 칸 만들기"}
            </button>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th>
                    {labelOf(board.y)} \ {labelOf(board.x)}
                  </th>
                  {xs.map((choice) => (
                    <th key={choice.key}>{chip(choice)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ys.map((choice, row) => (
                  <tr key={choice.key}>
                    <th>{chip(choice)}</th>
                    {cells[row].map((cell, column) => {
                      const path = `assets/images/${cell.name}`;
                      return (
                        <td key={xs[column].key} style={{ width: 200, height: 260, textAlign: "center", border: "1px solid var(--line, #8884)", padding: 4 }}>
                          {cell.missing ? (
                            <span className="muted">{cell.missing}</span>
                          ) : made.has(cell.name) ? (
                            <>
                              <button type="button" style={{ border: 0, padding: 0, background: "none", cursor: "zoom-in" }} onClick={() => setOpen(path)}>
                                <img src={url(path)} alt="" style={{ maxWidth: 192, maxHeight: 240, display: "block" }} />
                              </button>
                              <button className="icon-btn" type="button" title="이 칸 다시 만들기 (이전 그림은 버전으로 남습니다)" aria-label="다시 만들기" disabled={busy || running} onClick={() => void make([cell], true)}>
                                <RefreshCw size={14} />
                              </button>
                            </>
                          ) : (
                            <span className="muted">{running ? "생성 대기 중" : "아직 없음"}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {picking && (
        <Picker
          catalog={catalog}
          duo={hasDuo}
          sheet={sheet}
          images={images}
          thing={picking.thing}
          multi={picking.mode === "values"}
          current={picking.mode === "values" ? (board.values[picking.thing as AxisId] ?? []) : board.base[picking.thing]}
          poses={board.x === "pose" || board.y === "pose" ? (board.values.pose ?? []) : board.base.pose && board.base.pose !== "none" ? [board.base.pose] : []}
          onDone={(result) => {
            if (picking.mode === "values") set({ values: { ...board.values, [picking.thing]: result as Choice[] } });
            else set({ base: { ...board.base, [picking.thing]: result as Base } });
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      )}

      {reviewing && (
        <Modal title="선택 확인" onClose={() => setReviewing(false)}>
          <div className="modal-body">
            {([board.x, board.y] as AxisId[]).map((axis, index) => (
              <div key={axis} style={{ marginBottom: 12 }}>
                <strong>
                  {index === 0 ? "X" : "Y"}축: {labelOf(axis)} ({board.values[axis]?.length})
                </strong>
                <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>{board.values[axis]?.map(chip)}</div>
              </div>
            ))}
            {!krea && <p className="hint">프롬프트의 &lt;image1&gt;은 빈 캔버스라서, 그림 1이 &lt;image2&gt;입니다.</p>}
            <strong>고정값</strong>
            {baseThings.map(({ id, label }) => {
              const value = board.base[id];
              return (
                <div key={id} className="row" style={{ gap: 8, alignItems: "center" }}>
                  <span style={{ minWidth: 110 }}>{label}</span>
                  {!value || value === "none" ? <span className="muted">없음</span> : chip(value)}
                </div>
              );
            })}
            <p>
              모두 {names.length}칸, 새로 만들 그림 {flat.filter((cell) => !made.has(cell.name)).length}장 ({width}×{height}, {model.label})
            </p>
            {cells[0]?.[0]?.prompt && (
              <details>
                <summary className="muted">칸마다 보내는 프롬프트</summary>
                {cells.flatMap((row, r) =>
                  row.map((cell, c) =>
                    cell.missing ? null : (
                      <div key={`${r}-${c}`}>
                        <strong>
                          {xs[c].label} × {ys[r].label}
                        </strong>
                        <p style={{ whiteSpace: "pre-wrap", marginTop: 2 }}>{cell.prompt}</p>
                      </div>
                    ),
                  ),
                )}
              </details>
            )}
          </div>
          <div className="modal-foot">
            <button className="btn" type="button" onClick={() => setReviewing(false)}>
              다시 고르기
            </button>
            <button className="btn primary" type="button" disabled={busy || running} onClick={decide} title={running ? "다른 작업이 끝난 뒤에 시작할 수 있습니다." : undefined}>
              <Sparkles size={15} /> 최종 결정하고 만들기
            </button>
          </div>
        </Modal>
      )}

      {open && <Lightbox src={url(open)} alt={open} onClose={() => setOpen(null)} onStep={stepIn(outputs, open, setOpen)} />}
      {sliding && <Slideshow slides={outputs.map((path) => ({ id: path, url: url(path) }))} onClose={() => setSliding(false)} />}
    </section>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="backdrop" style={{ zIndex: 50 }} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal" style={{ width: "min(1100px, 100%)" }} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" type="button" title="닫기" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Picks the values of one thing from cards (several for X and Y, one for a base; a base may also be "없음"). */
function Picker({ catalog, duo, sheet, images, thing, multi, current, poses, onDone, onClose }: { catalog: Catalog; duo: boolean; sheet: boolean; images: MediaFile[]; thing: ThingId; multi: boolean; current: Base | Choice[]; poses: Choice[]; onDone: (result: Choice[] | Base) => void; onClose: () => void }) {
  const [chosen, setChosen] = useState<Choice[]>(Array.isArray(current) ? current : current && current !== "none" ? [current] : []);
  const [own, setOwn] = useState(false);
  const [text, setText] = useState("");
  const has = (key: string) => chosen.some((item) => item.key === key);
  const toggle = (choice: Choice) => {
    if (!multi) return onDone(choice);
    setChosen(has(choice.key) ? chosen.filter((item) => item.key !== choice.key) : [...chosen, choice]);
  };
  const personName = sheet ? "캐릭터 시트" : "초상";
  const label = thing === "portrait" ? personName : thing === "portrait2" ? `${personName} 2` : labelOf(thing);
  const words = thing === "light" ? LIGHTS : thing === "background" ? BACKGROUNDS : null;
  const kind = thing === "portrait" || thing === "portrait2" ? (sheet ? "character" : "portrait") : thing === "pose" || thing === "costume" ? thing : null;
  // The portrait, the light, the background and the card can also come from the pictures made or imported in the image library.
  const libraryToo = thing === "portrait" || thing === "portrait2" || thing === "background";
  const angles = ANGLES.filter((angle) => poses.length === 0 || poses.some((choice) => catalog.pose.find((item) => item.id === choice.key)?.angles?.[angle.id]));

  const card = (choice: Choice, src: string) => (
    <div className="media-item" key={choice.key}>
      <button type="button" title={choice.label} aria-pressed={has(choice.key)} className={has(choice.key) ? "picked" : undefined} onClick={() => toggle(choice)} style={has(choice.key) ? { outline: "3px solid var(--primary, #2f9e7e)" } : undefined}>
        <img src={src} alt={choice.label} loading="lazy" decoding="async" style={{ objectFit: "contain" }} />
      </button>
      <span className="hint">{choice.label}</span>
    </div>
  );
  const pill = (choice: Choice) => (
    <button key={choice.key} className={`btn${has(choice.key) ? " primary" : ""}`} type="button" aria-pressed={has(choice.key)} onClick={() => toggle(choice)}>
      {choice.label}
    </button>
  );
  const libraryCards = <div className="thumbs square lib-grid">{images.map((file) => card(fromFile(file), mediaUrl(PROJECT, file.path, file.mtimeMs)))}</div>;

  return (
    <Modal title={`${label} 고르기`} onClose={onClose}>
      <div className="modal-body">
        {thing === "angle" && <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>{angles.map((angle) => pill({ key: angle.id, label: angle.label }))}</div>}
        {words && (
          <>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              {words.map((item) => pill({ key: item.id, label: item.label, text: item.text }))}
              {chosen.filter((item) => item.key.startsWith("text:")).map(pill)}
            </div>
            <div className="row" style={{ gap: 8, margin: "8px 0" }}>
              <input placeholder="직접 입력 (영어)" value={text} maxLength={300} onChange={(event) => setText(event.target.value)} style={{ flex: 1 }} />
              <button className="btn" type="button" disabled={!text.trim()} onClick={() => (toggle({ key: `text:${text.trim()}`, label: text.trim(), text: text.trim() }), setText(""))}>
                넣기
              </button>
            </div>
          </>
        )}
        {libraryToo && (
          <div className="row" style={{ gap: 8, margin: "8px 0" }}>
            <button className={`btn${own ? " primary" : ""}`} type="button" aria-pressed={own} onClick={() => setOwn(!own)}>
              이미지 라이브러리에서 고르기
            </button>
          </div>
        )}
        {own ? libraryCards : kind && <ReferenceGrid key={kind} items={kind === "pose" ? catalog.pose.filter((item) => isDuo({ key: item.id, duo: item.duo }) === duo) : catalog[kind]} card={(item) => card(fromRef(item), refUrl(coverOf(item), "thumb"))} />}
      </div>
      <div className="modal-foot">
        {multi && <span className="muted">{chosen.length}개 선택</span>}
        {!multi && thing !== "portrait" && thing !== "portrait2" && thing !== "angle" && (
          <button className="btn" type="button" onClick={() => onDone("none")}>
            없음으로 정하기
          </button>
        )}
        {multi && (
          <>
            <button className="btn" type="button" onClick={() => setChosen([])}>
              모두 해제
            </button>
            <button className="btn primary" type="button" onClick={() => onDone(chosen)}>
              <Check size={14} /> 이대로 정하기
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
