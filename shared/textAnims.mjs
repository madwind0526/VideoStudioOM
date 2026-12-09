// Entrance and exit effects of text overlays, defined once for the preview in the browser (CSS) and the export (ASS subtitle tags).
//
// To add an effect, add ONE row to ANIMS:
//   enter / exit: the label shown in the pop-up for that direction (leave one out when the effect only makes sense one way)
//   away: how the text looks at its farthest point (hidden end of the effect); the text moves from there to normal when it comes in,
//         and from normal to there when it goes out. Fractions: dx of the picture width, dy of the picture height, blur of the height;
//         scale is a factor (1 = normal). An effect with dx or dy can only be an entrance (a moving exit needs split events).
// Both the preview (animStyle) and the export (animTags) read the row, nothing else has to change.

export const ANIM_SECONDS = 0.5;

export const ANIMS = {
  rise: { enter: "아래에서 올라옴", away: { dy: 0.06 } },
  slide: { enter: "옆에서 밀려옴", away: { dx: -0.08 } },
  zoom: { enter: "확대되며 나타남", exit: "축소되며 사라짐", away: { scale: 0.5 } },
  shrink: { enter: "축소되며 나타남", exit: "확대되며 사라짐", away: { scale: 1.5 } },
  blur: { enter: "흐릿하다 또렷해짐", exit: "또렷하다 흐려짐", away: { blur: 0.019 } },
};

/** The ids of the effects that exist for a direction ("enter" or "exit"). */
export const animIds = (direction) => Object.keys(ANIMS).filter((id) => ANIMS[id][direction]);

const clamp01 = (n) => Math.min(1, Math.max(0, n));
const enterOf = (item) => (ANIMS[item.anim]?.enter ? ANIMS[item.anim].away : null);
const exitOf = (item) => (ANIMS[item.animOut]?.exit && !ANIMS[item.animOut].away.dx && !ANIMS[item.animOut].away.dy ? ANIMS[item.animOut].away : null);
/** Seconds an effect takes: ANIM_SECONDS, or at most half of the overlay. */
export const animSeconds = (item) => Math.min(ANIM_SECONDS, (item.end - item.start) / 2);

/**
 * The CSS (transform, filter) of a text at second `t` while it comes in or goes out. Moves are linear and scale and blur ease out,
 * the same as the ASS tags of animTags. Empty when no effect is running.
 */
export function animStyle(item, t) {
  const d = animSeconds(item);
  const enter = enterOf(item);
  const exit = exitOf(item);
  const p = clamp01((t - item.start) / d);
  const q = clamp01((t - (item.end - d)) / d);
  let dx = 0;
  let dy = 0;
  let scale = 1;
  let blur = 0;
  if (enter && p < 1) {
    const away = 1 - Math.sqrt(p);
    dx += (enter.dx ?? 0) * (1 - p);
    dy += (enter.dy ?? 0) * (1 - p);
    scale *= 1 + ((enter.scale ?? 1) - 1) * away;
    blur += (enter.blur ?? 0) * away;
  }
  if (exit && q > 0) {
    const away = Math.sqrt(q);
    scale *= 1 + ((exit.scale ?? 1) - 1) * away;
    blur += (exit.blur ?? 0) * away;
  }
  const style = {};
  if (dx || dy || scale !== 1) style.transform = `translate(-50%, -50%) translate(${dx * 100}cqw, ${dy * 100}cqh) scale(${scale})`;
  if (blur) style.filter = `blur(${blur * 100}cqh)`;
  return style;
}

const BS = String.fromCharCode(92);

/**
 * The ASS tags of a text's position and its effects, for the picture size `width` x `height` and the text centre (x, y) in pixels:
 * \pos (or \move for an entrance that slides), and \t animations for scale and blur at the start and at the end of the event.
 */
export function animTags(item, x, y, width, height) {
  const ms = Math.round(animSeconds(item) * 1000);
  const total = Math.round((item.end - item.start) * 1000);
  const enter = enterOf(item);
  const exit = exitOf(item);
  const transition = (from, to, body) => `${BS}t(${from},${to},0.5,${body})`;
  const scaled = (factor) => `${BS}fscx${Math.round(factor * 100)}${BS}fscy${Math.round(factor * 100)}`;
  let tags = enter && (enter.dx || enter.dy) ? `${BS}move(${x + Math.round((enter.dx ?? 0) * width)},${y + Math.round((enter.dy ?? 0) * height)},${x},${y},0,${ms})` : `${BS}pos(${x},${y})`;
  if (enter?.scale) tags += scaled(enter.scale) + transition(0, ms, scaled(1));
  if (enter?.blur) tags += `${BS}blur${Math.round(enter.blur * height)}` + transition(0, ms, `${BS}blur0`);
  if (exit?.scale) tags += transition(total - ms, total, scaled(exit.scale));
  if (exit?.blur) tags += transition(total - ms, total, `${BS}blur${Math.round(exit.blur * height)}`);
  return tags;
}
