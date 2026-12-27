/** studio/bible.json: the look of the video, its characters (one sheet each) and its places. */
export interface Outfit {
  /** The word that picks this outfit when it appears in a scene description. */
  name: string;
  description: string;
}

export interface Character {
  id: string;
  name: string;
  description: string;
  /** Pictures of the real or designed person (assets/images/...): extra references next to the character sheet. */
  photos?: string[];
  /** The character sheet is an anime or illustration: in a swap clip only the person is drawn that way, the video stays live action. */
  drawn?: boolean;
  /**
   * How a drawn sheet is put on the video: "prompt" (default, one pass with a strong prompt) or "twostep" (the person is swapped for the
   * photo first, then the sheet's drawing style is put on that result). The two-step way needs `drawnBase`, a picture of the person.
   */
  drawnMethod?: "prompt" | "twostep";
  /** The photographic picture of the person the first step of "twostep" swaps in (one of `photos`; the first one when empty). */
  drawnBase?: string;
  /** Other clothes for single scenes; the face and hair stay those of the sheet. */
  outfits?: Outfit[];
}

/** A named picture the scenes can ask for: a prop or a pose (a place has its own type). */
export interface NamedImage {
  name: string;
  description: string;
  /** Project path of its picture (assets/images/...). */
  image?: string;
}

export interface Place {
  name: string;
  description: string;
  /** Project path of a picture of the place (a reference picture of R2V clips that show it). */
  image?: string;
}

/** The pictures the video way needs, kept for the whole project (see ModeReferences): the first and last picture of the video (FL2V) and the common reference pictures (I2V). */
export interface ProjectRefs {
  first?: string;
  last?: string;
  common?: string[];
  /** R2V: a video whose movement and camera the clips follow (a scene's own choice in the editor wins). */
  video?: string;
  /** Seconds where another shot of `video` starts (the scenes are put on them, see alignScenesToCuts). */
  videoCuts?: number[];
}

export interface Bible {
  style: string;
  /** Direction preset id (shared/presets.mjs): one way of shooting and telling the whole video. */
  preset?: string;
  characters: Character[];
  places: Place[];
  props?: NamedImage[];
  poses?: NamedImage[];
  refs?: ProjectRefs;
}

export const BIBLE_FILE = "studio/bible.json";
export const emptyBible = (): Bible => ({ style: "", characters: [], places: [] });

/** Each character has her or his own sheet at this path (a sheet shows one person from several sides). */
export const sheetPath = (character: Character) => `assets/images/sheet-${character.id}.png`;

const mentions = (text: string, name: string) => name.trim() !== "" && text.toLowerCase().includes(name.trim().toLowerCase());

/** Characters whose name appears in the text (a scene description, a prompt), in bible order. */
export const charactersIn = (bible: Bible | null | undefined, text: string): Character[] => (bible?.characters ?? []).filter((character) => mentions(text, character.name));

/**
 * Reference pictures for the people of a scene, at most `room` (H3 takes 9 in all): one character sheet each first,
 * then their own photos while there is room left.
 */
export function referencesFor(characters: Character[], images: { path: string }[], room: number): string[] {
  const has = (path: string) => images.some((image) => image.path === path);
  const sheets = characters.map(sheetPath).filter(has);
  const photos = characters.flatMap((character) => (character.photos ?? []).filter(has));
  return [...sheets, ...photos].slice(0, room);
}

/** The pictures of the places, props and poses whose name appears in the text, in that order; `kind` says what each one is for. */
export function namedPicturesIn(bible: Bible | null | undefined, text: string): { path: string; kind: "place" | "prop" | "pose"; name: string }[] {
  const pick = (list: { name: string; image?: string }[] | undefined, kind: "place" | "prop" | "pose") => (list ?? []).filter((item) => item.image && mentions(text, item.name)).map((item) => ({ path: item.image as string, kind, name: item.name }));
  return [...pick(bible?.places, "place"), ...pick(bible?.props, "prop"), ...pick(bible?.poses, "pose")];
}

/** What a reference picture shows, in English, for the prompt maker. */
export function describeReference(bible: Bible | null | undefined, path: string, images: { path: string; record?: Record<string, unknown> | null }[]): string {
  const sheetOf = bible?.characters.find((character) => sheetPath(character) === path);
  if (sheetOf) return `character sheet of ${sheetOf.name}: ${sheetOf.description}`;
  const photoOf = bible?.characters.find((character) => character.photos?.includes(path));
  if (photoOf) return `reference photo of ${photoOf.name}: ${photoOf.description}`;
  const named = [...(bible?.places ?? []).map((item) => ({ item, kind: "place" })), ...(bible?.props ?? []).map((item) => ({ item, kind: "prop" })), ...(bible?.poses ?? []).map((item) => ({ item, kind: "pose" }))].find((entry) => entry.item.image === path);
  if (named) return `${named.kind} "${named.item.name}": ${named.item.description}`;
  const recipe = images.find((image) => image.path === path)?.record;
  return typeof recipe?.prompt === "string" ? `scene picture: ${recipe.prompt.slice(0, 300)}` : "scene picture";
}

/** What a reference picture is, in Korean, to show next to it: the person of a character sheet or photo, else the picture's file name. */
export function referenceName(bible: Bible | null | undefined, path: string): string {
  const sheetOf = bible?.characters.find((character) => sheetPath(character) === path);
  if (sheetOf) return `${sheetOf.name} (인물 시트)`;
  const photoOf = bible?.characters.find((character) => character.photos?.includes(path));
  if (photoOf) return `${photoOf.name} (인물 사진)`;
  return path.replace(/^assets\/(images|versions)\//, "");
}
