// the face doodles each tldraw canvas says (the call-face-points selector's
// `doodles`, by session), held while the canvas holds its subscription, for the
// picture in picture window to draw
const holders = new Set();

/**
 * hold what `read()` gives: the selector's `doodles`, read afresh each time
 * (tldraw changes it in place). returns what lets go
 */
export function holdDoodles(read) {
  const holder = { read };
  holders.add(holder);
  return () => holders.delete(holder);
}

const valid = (entry) =>
  entry != null &&
  typeof entry.version === "number" &&
  Array.isArray(entry.anchors) &&
  typeof entry.color === "string" &&
  Number.isFinite(entry.width) &&
  entry.width >= 0;

// what one holder says (a canvas's bug mustn't break the window): nothing
// if it throws or isn't an object
function said(holder) {
  try {
    const doodles = holder.read();
    return doodles != null && typeof doodles === "object" ? doodles : {};
  } catch {
    return {};
  }
}

/** every holder's valid doodles for `session` */
export function doodlesOf(session) {
  const all = [];
  for (const holder of holders) {
    const list = said(holder)[session];
    if (Array.isArray(list)) all.push(...list.filter(valid));
  }
  return all;
}

/** the sessions with at least one doodle */
export function doodledSessions() {
  const sessions = new Set();
  for (const holder of holders) {
    for (const session of Object.keys(said(holder))) if (doodlesOf(session).length) sessions.add(session);
  }
  return [...sessions];
}
