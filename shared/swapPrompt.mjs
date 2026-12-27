// The prompt of a character swap: <Video 1> is the master video and its person is replaced by the person of the reference pictures.
// `pictures` are the reference pictures in the order they are given to the model: [{ role, name? }] (role: identity, clothing,
// background, prop, pose, style, anchor; `drawn`: the picture is an anime or illustration, the person keeps that look). The prompt names pictures, never the clothes or the looks in words: the picture is the
// truth, so another picture needs no other text.

const named = (picture, fallback) => (picture.name ? `${fallback} "${picture.name}"` : fallback);

/** @param {{ pictures?: { role: string; name?: string; who?: string; drawn?: boolean }[] }} options */
export function swapPrompt({ pictures = [] }) {
  const at = (role) => pictures.map((picture, index) => ({ ...picture, tag: `<Picture ${index + 1}>` })).filter((picture) => picture.role === role);
  // Several identity pictures of one character (a sheet and a photo) are views of the same person; another character is a second person.
  const [person, ...rest] = at("identity");
  const sameViews = rest.filter((item) => !item.who || item.who === person?.who);
  const otherPeople = rest.filter((item) => !sameViews.includes(item));
  const lines = ["Use <Video 1> as the master video."];
  if (person) {
    lines.push(sameViews.length > 0 ? `Replace the person in <Video 1> with the person shown in ${person.tag}.` : `Replace the person in <Video 1> with the person shown in ${person.tag}. The new person has the face, hairstyle and body of ${person.tag}.`);
  } else {
    lines.push("Keep the person of <Video 1>.");
  }
  for (const other of otherPeople) lines.push(`If a second person appears in <Video 1>, replace that person with the person shown in ${other.tag}.`);
  // <Picture 1> and <Video 1> are the base. A second picture of the same person only adds the face and the outfit.
  const detail = sameViews.map((view) => view.tag).join(" and ");
  if (person) {
    lines.push(sameViews.length > 0
      ? `From ${person.tag} take the person (the body and the overall look); the face and the outfit of the new person are the face and the outfit shown in ${detail}. Take ONLY the face and the outfit from ${detail}: its background, framing, shot size, pose and camera are NOT used.`
      : `From ${person.tag} take ONLY the person (face, hairstyle, body and the clothes).`);
    lines.push(`The background, the framing, the shot size, the pose and the camera of the pictures are NOT used; the person is as far from the camera and as large in the frame as the person in <Video 1>.`);
    // Only when the character sheet is a drawing: the person keeps the drawn look, the rest of the video stays a photograph.
    if (person.drawn) lines.push(`The new person keeps the drawn anime look of ${person.tag} (line art and flat colours). Only the person is drawn that way; the background and everything else in <Video 1> stay a live-action photograph. The hair colour, the hairstyle and the clothes of the new person are exactly those of ${person.tag}; nothing of the hair or the clothes of the person in <Video 1> remains.`);
  }
  const clothes = at("clothing");
  // The clothes come from a picture: its own clothing picture, else the picture that adds the face and the outfit, else the picture of the person.
  const outfitFrom = clothes.length > 0 ? clothes.map((c) => c.tag).join(" and ") : sameViews.length > 0 ? detail : person?.tag;
  if (outfitFrom) lines.push(`The new person wears exactly the outfit shown in ${outfitFrom} (design, colours, fabric, accessories), not the outfit of the person of <Video 1>. The outfit and the face stay exactly the same in every single frame from the first to the last.`);
  const places = at("background");
  if (places.length > 0) lines.push(`Replace the background and the environment of <Video 1> with ${places.map((p) => named(p, p.tag)).join(" and ")}: the same place, architecture, light and atmosphere, so the person stands inside it naturally. The camera moves as in <Video 1>.`);
  else lines.push("Keep the environment, the background and the lighting of <Video 1>.");
  for (const prop of at("prop")) lines.push(`${named(prop, prop.tag)} is a prop: the person carries or uses it where the action of <Video 1> allows (in the hands, on the table, worn); its shape, material and colour stay the same in every frame as shown in ${prop.tag}.`);
  for (const pose of at("pose")) lines.push(`Where <Video 1> does not fix the pose, use the posture shown in ${pose.tag}.`);
  for (const style of at("style")) lines.push(`Take the colour grade and rendering look of ${style.tag}.`);
  lines.push("Keep the motion, the pose, the timing and the camera of <Video 1> exactly; only the identity of the person (and the places or props named above) change.");
  return lines.join(" ");
}
