// Rules of the image mixing pool shared by the server (drawing) and the screen (the lists of phrases).

/**
 * The "gender" phrase for combinations without a person (products, posters, scenery). A phrase marked `for: NO_PERSON` is only used
 * with it, and with it only such phrases are used: nothing made for people (hair, outfit, ...) can get into a picture without one.
 * The text is also what the prompt writer reads, and a `for` value is at most 20 characters.
 */
export const NO_PERSON = "no person";

/** Whether a phrase may be used with this gender ("" = no gender known: every phrase fits). */
export const fitsGender = (phrase, gender) => {
  if (gender === NO_PERSON) return phrase.for === NO_PERSON;
  return !gender || !phrase.for || phrase.for === gender;
};
