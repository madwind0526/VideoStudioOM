// The prompt of a character swap: <Video 1> is the master video and its person is replaced by the person of the reference pictures.
// `pictures` are the reference pictures in the order they are given to the model: [{ role, name? }] (role: identity, clothing,
// background, prop, pose, style, anchor); `outfit` and `look` describe the person in words (they keep the clothes the same in every frame).

const named = (picture, fallback) => (picture.name ? `${fallback} "${picture.name}"` : fallback);

/** @param {{ pictures?: { role: string; name?: string; who?: string }[]; look?: string; outfit?: string }} options */
export function swapPrompt({ pictures = [], look = "", outfit = "" }) {
  const at = (role) => pictures.map((picture, index) => ({ ...picture, tag: `<Picture ${index + 1}>` })).filter((picture) => picture.role === role);
  // Several identity pictures of one character (a sheet and a photo) are views of the same person; another character is a second person.
  const [person, ...rest] = at("identity");
  const sameViews = rest.filter((item) => !item.who || item.who === person?.who);
  const otherPeople = rest.filter((item) => !sameViews.includes(item));
  const lines = ["Use <Video 1> as the master video."];
  if (person) {
    lines.push(`Replace the person in <Video 1> with the person shown in ${person.tag}: take the face, hairstyle and body of ${person.tag}${look ? ` (${look})` : ""}.`);
  } else {
    lines.push("Keep the person of <Video 1>.");
  }
  if (sameViews.length > 0) lines.push(`${sameViews.map((view) => view.tag).join(" and ")} show${sameViews.length > 1 ? "" : "s"} the same person as ${person.tag} (another view or a close-up): the face and outfit are the same.`);
  for (const other of otherPeople) lines.push(`If a second person appears in <Video 1>, replace that person with the person shown in ${other.tag}.`);
  if (person) lines.push(`From ${at("identity").map((item) => item.tag).join(" and ")} take ONLY the face, hairstyle, body and outfit of the person: the background, the framing, the shot size, the pose and the camera of these pictures are NOT used, and the person is as far from the camera and as large in the frame as the person in <Video 1>.`);
  const clothes = at("clothing");
  if (clothes.length > 0) lines.push(`The person wears the outfit shown in ${clothes.map((c) => c.tag).join(" and ")} (design, colours, fabric).`);
  else if (outfit) lines.push(`The person wears ${outfit}.`);
  lines.push("The outfit stays exactly the same in every single frame from the first to the last: no change of clothes, colours, collar or accessories, and the hair, face and body keep the same look throughout.");
  const places = at("background");
  if (places.length > 0) lines.push(`Replace the background and the environment of <Video 1> with ${places.map((p) => named(p, p.tag)).join(" and ")}: the same place, architecture, light and atmosphere, so the person stands inside it naturally. The camera moves as in <Video 1>.`);
  else lines.push("Keep the environment, the background and the lighting of <Video 1>.");
  for (const prop of at("prop")) lines.push(`${named(prop, prop.tag)} is a prop: the person carries or uses it where the action of <Video 1> allows (in the hands, on the table, worn); its shape, material and colour stay the same in every frame as shown in ${prop.tag}.`);
  for (const pose of at("pose")) lines.push(`Where <Video 1> does not fix the pose, use the posture shown in ${pose.tag}.`);
  for (const style of at("style")) lines.push(`Take the colour grade and rendering look of ${style.tag}.`);
  lines.push("Keep the motion, the pose, the timing and the camera of <Video 1> exactly; only the identity of the person (and the places or props named above) change.");
  return lines.join(" ");
}
