// the face videos shown in the picture in picture window, by session, so a
// face can be looked at there while the tab's hidden behind it (points.js).
// apart from shown.js: a canvas's crop and stills are its own, not the window's

// session → [video], the last one wins
const shown = new Map();

/** register a face video in the window; the last for a session wins. returns release() */
export function showInPip(session, video) {
  const list = shown.get(session) ?? [];
  list.push(video);
  shown.set(session, list);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const now = shown.get(session);
    if (!now) return;
    now.splice(now.indexOf(video), 1);
    if (!now.length) shown.delete(session);
  };
}

/** the video shown for `session` in the window, or null */
export function pipVideo(session) {
  return shown.get(session)?.at(-1) ?? null;
}
