// who keeps a leaving's still: exactly one screen, or none. this is pure, so
// every screen can work it out alike from the same people in the call.

/**
 * whether this screen (`me`) keeps the still of `leaver`.
 * `remaining` is everyone still in the call, you included. `url` is the
 * canvas's room id. returns "me" or null
 */
export function keeperOf({ leaver, how, url, me, remaining }) {
  // the same person still in the call, in another tab: they keep their face
  const stillHere = remaining.some((p) => p.session !== leaver.session && p.key === leaver.key);
  if (stillHere) return null;

  if (how === "hang-up") {
    // you hung up yourself: you keep your own face
    return leaver.session === me.session ? "me" : null;
  }

  // paged or dropped: the lowest session showing this canvas keeps it
  const showing = remaining
    .filter((p) => p.session !== leaver.session && p.faces.includes(url))
    .map((p) => p.session)
    .sort();
  return showing.length && showing[0] === me.session ? "me" : null;
}
