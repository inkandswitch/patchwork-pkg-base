// the face videos shown on canvases, and the last picture of each: a 512px
// square of what the circle shows, so a still can be made of someone who has
// gone. never flipped: the video is unmirrored, and so are stills
import { positionOf, shownRect } from "./crop.js";

const SIZE = 512;
const REFRESH = 1000;
const KEEP = 15_000;

// session → [{video, mirrored}], the last one wins
const shown = new Map();
// session → {canvas, drawn, timer, drop}
const frames = new Map();

function refresh(session) {
  const now = shownVideo(session);
  if (!now) return;
  const { video } = now;
  // not loaded yet: there's no picture to take
  if (!video.videoWidth || !video.videoHeight) return;
  const rect = shownRect({
    videoWidth: video.videoWidth,
    videoHeight: video.videoHeight,
    box: video.clientWidth,
    position: positionOf(getComputedStyle(video).objectPosition),
  });
  let frame = frames.get(session);
  if (!frame) frames.set(session, (frame = { canvas: document.createElement("canvas") }));
  frame.canvas.width = SIZE;
  frame.canvas.height = SIZE;
  const ctx = frame.canvas.getContext("2d");
  if (!ctx) return;
  ctx.drawImage(video, rect.x, rect.y, rect.size, rect.size, 0, 0, SIZE, SIZE);
  frame.drawn = true;
}

function stop(frame) {
  clearInterval(frame.timer);
  clearTimeout(frame.drop);
}

/** register a face video; the last for a session wins. returns release() */
export function show(session, video, { mirrored = false } = {}) {
  const entry = { video, mirrored };
  const list = shown.get(session) ?? [];
  list.push(entry);
  shown.set(session, list);

  refresh(session);
  let frame = frames.get(session);
  if (!frame) frames.set(session, (frame = { canvas: document.createElement("canvas") }));
  stop(frame);
  frame.timer = setInterval(() => refresh(session), REFRESH);

  return () => {
    const now = shown.get(session);
    if (!now?.includes(entry)) return;
    now.splice(now.indexOf(entry), 1);
    if (now.length) return;
    shown.delete(session);
    // keep the last picture a while, for a drop or a page going still
    stop(frame);
    frame.drop = setTimeout(() => {
      if (frames.get(session) === frame) frames.delete(session);
    }, KEEP);
  };
}

export function shownVideo(session) {
  return shown.get(session)?.at(-1) ?? null;
}

export function lastFrame(session) {
  const frame = frames.get(session);
  return frame?.drawn ? frame.canvas : null;
}

/** the same copy, drawn now (your own hang-up) */
export function frameNow(session) {
  refresh(session);
  return lastFrame(session);
}
