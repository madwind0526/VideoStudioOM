import { sheetPath, type Bible } from "../bible";
import type { SceneOpt } from "./mediaJobs";

/**
 * What a reference picture of an R2V clip is for. The H3 reference guide builds the prompt from these roles: a person from one picture
 * can wear the clothes of another and take the pose of a third (`<Subject 1>` is the woman in <Picture 1> wearing the outfit from
 * <Picture 2> in the pose of <Picture 3>). `english` is what the prompt maker is told about the picture.
 */
export const REF_ROLES = [
  { id: "identity", label: "인물", english: "the person: take ONLY the face, hairstyle and body of the person (identity); the clothes, pose and background of this picture are not wanted unless another role says so" },
  { id: "clothing", label: "옷", english: "the clothing: take ONLY the outfit (design, colours, fabric, pattern, cut) and dress the person of the identity picture in it; do not take any person, face, pose or background from this picture" },
  { id: "pose", label: "포즈", english: "the pose: take ONLY the body pose and posture; do not take the person's appearance, clothes or background from this picture" },
  { id: "background", label: "배경·장소", english: "the place: take the environment, background and lighting; any person in this picture is not wanted" },
  { id: "prop", label: "소품", english: "the prop: take ONLY this object (shape, material, colour) and let it appear as the prompt says; do not take any person or background from this picture" },
  { id: "style", label: "스타일", english: "the visual style: take ONLY the look (colour grade, texture, rendering); do not copy the subject or composition" },
  { id: "anchor", label: "구도·키프레임", english: "a concrete frame anchor: the shot begins from this picture, hold its composition and subjects" },
] as const;

export type RefRole = (typeof REF_ROLES)[number]["id"];

/** The role of a picture when none was chosen: a character sheet or photo is a person, a prop or pose picture of the project that, any other picture a place. */
export function defaultRole(bible: Bible | null | undefined, path: string): RefRole {
  const person = bible?.characters.some((character) => sheetPath(character) === path || character.photos?.includes(path));
  if (person) return "identity";
  if (bible?.props?.some((item) => item.image === path)) return "prop";
  if (bible?.poses?.some((item) => item.image === path)) return "pose";
  return "background";
}

/** The role chosen for a picture of a scene (saved in the scene options), else the default one. */
export function roleOf(opt: SceneOpt | undefined, bible: Bible | null | undefined, path: string): RefRole {
  const saved = opt?.refRoles?.[path];
  return REF_ROLES.some((role) => role.id === saved) ? (saved as RefRole) : defaultRole(bible, path);
}

/** The description of a reference for the prompt maker, with its role in front. */
export const withRole = (description: string, role: string | undefined): string => {
  const found = REF_ROLES.find((item) => item.id === role);
  return found ? `[ROLE: ${found.english}] ${description}` : description;
};
