// the points of the faces shown on a canvas (shown.js) or in the picture in
// picture window (pip-videos.js): mediapipe's 478, found in a worker
// (points.worker.js), so a doodle can be kept against them. each tracker has
// them in its own space: 0..1 of each face's circle as it's drawn on the
// canvas, or the video's own. only the faces something wants are looked at,
// one look at a time each, and the worker's only there while something is
// wanted
import { loadModel } from "./landmarks.js";
import { positionOf, toShown } from "./crop.js";
import { shownVideo } from "./shown.js";
import { pipVideo } from "./pip-videos.js";
import { onPipChange, pipWindow } from "./pip.js";
import { follow } from "./smooth.js";
// the worker, bundled into one classic script (its url, where it's served)
import workerScript from "./points.worker.js?worker&url";

// a look at each face at most this often (ms)
const EVERY = 66;

let worker = null; // {worker, done()}
// the worker broke: none's started again until nothing's wanted (every
// tracker's let go of its faces, or stopped), rather than every 66ms
let broken = false;
// session → the video of a look on its way
const looking = new Map();
// session → {landmarks, missed, video}, eased in the fractions of the video
// (the one looked at last). easing's linear, so it's the same as easing them
// in any space they're mapped to after
const seen = new Map();
// each track(): {wanted, onPoints, space, points, wanting}
const trackers = new Set();
// the interval the looks are timed by, and the window it's set on: the
// picture in picture's while it's open (a hidden tab's own timers are slowed
// right down), or the page's. {on, id}
let timer = null;
// stops hearing the window open and close
let offPip = null;
// id → resolve, for pictures being looked at
const stills = new Map();
let stillId = 0;

/**
 * the worker, made here from a blob of the page's that brings in the
 * package's script, as effects.js does: a package can be served from
 * another origin, and a worker can only be started from the page's own
 */
function startWorker() {
  const script = new URL(workerScript, import.meta.url).href;
  const blob = new Blob([`importScripts(${JSON.stringify(script)});`], { type: "text/javascript" });
  const url = URL.createObjectURL(blob);
  let made;
  try {
    made = new Worker(url);
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  const started = { worker: made, done: () => URL.revokeObjectURL(url) };
  made.onmessage = ({ data }) => heard(data);
  made.onerror = (event) => {
    if (worker !== started) return;
    console.warn("[call] the face points worker broke", event.message ?? event);
    broke();
  };
  loadModel().then(
    (bytes) => {
      if (worker === started) made.postMessage({ type: "model", bytes });
    },
    (error) => {
      if (worker !== started) return;
      // (with no model the worker never answers: it's broken, so pictures
      // being looked at have no points rather than waiting for ever)
      console.warn("[call] couldn't get the face model for the points", error);
      broke();
    },
  );
  return started;
}

/** the worker, started if it isn't, or null if it's broken */
function ensureWorker() {
  if (broken) return null;
  worker ??= startWorker();
  return worker.worker;
}

function letGo() {
  worker.worker.terminate();
  worker.done();
  worker = null;
  looking.clear();
  seen.clear();
}

/** the worker goes, if nothing wants it */
function maybeStop() {
  if (!worker || stills.size || wantedNow().size) return;
  letGo();
}

/**
 * the worker's gone wrong: it goes, every face that had points is lost
 * (null), and pictures being looked at have none
 */
function broke() {
  letGo();
  broken = true;
  for (const resolve of stills.values()) resolve(null);
  stills.clear();
  for (const tracker of trackers) {
    let changed = false;
    for (const session in tracker.points) {
      if (tracker.points[session] === null) continue;
      tracker.points[session] = null;
      changed = true;
    }
    if (changed) tracker.onPoints({ ...tracker.points });
  }
}

function wantedNow() {
  const all = new Set();
  for (const tracker of trackers) for (const session of tracker.wanted()) all.add(session);
  return all;
}

const loaded = (video) => video.videoWidth > 0 && video.videoHeight > 0;

/** a face's landmarks in its circle as it's shown on the canvas now, or null */
function mapped(session, landmarks) {
  const shown = shownVideo(session);
  if (!shown || !loaded(shown.video)) return null;
  const { video, mirrored } = shown;
  const options = {
    videoWidth: video.videoWidth,
    videoHeight: video.videoHeight,
    box: video.clientWidth,
    position: positionOf(getComputedStyle(video).objectPosition),
    mirrored,
  };
  return landmarks.map((point) => ({ ...toShown(point, options), z: point.z ?? 0 }));
}

/**
 * a face's landmarks in equal units of `video` (its pixels ÷ its shorter
 * side), as the video has them: never mirrored. or null
 */
function inVideo(video, landmarks) {
  if (!video || !loaded(video)) return null;
  const { videoWidth: width, videoHeight: height } = video;
  const side = Math.min(width, height);
  return landmarks.map((point) => ({ x: (point.x * width) / side, y: (point.y * height) / side, z: point.z ?? 0 }));
}

/** a face's landmarks (fractions of `video`) in a tracker's `space`, or null */
function inSpace(space, session, landmarks, video) {
  if (!landmarks) return null;
  // (the canvas's crop, whichever video was looked at: it's the same stream)
  return space === "video" ? inVideo(video, landmarks) : mapped(session, landmarks);
}

/** each tracker that wants `session` hears where it's seen now (or null) */
function tell(session) {
  const { landmarks = null, video = null } = seen.get(session) ?? {};
  for (const tracker of trackers) {
    if (!tracker.wanting.has(session)) continue;
    const found = inSpace(tracker.space, session, landmarks, video);
    if (found === null && (tracker.points[session] ?? null) === null) continue;
    tracker.points[session] = found;
    tracker.onPoints({ ...tracker.points });
  }
}

function heard(data) {
  if (data?.type === "points") {
    const video = looking.get(data.session);
    looking.delete(data.session);
    const was = seen.get(data.session);
    if (!was) return; // not wanted any more
    seen.set(data.session, { ...follow(was, data.landmarks ?? null), video: video ?? was.video });
    tell(data.session);
  } else if (data?.type === "still") {
    const resolve = stills.get(data.id);
    if (!resolve) return;
    stills.delete(data.id);
    resolve(data.landmarks ?? null);
    maybeStop();
  } else if (data?.type === "problem") {
    console.warn("[call]", data.text);
  }
}

function lookAt(session, video) {
  looking.set(session, video);
  const sent = worker;
  createImageBitmap(video).then(
    (bitmap) => {
      if (worker !== sent || !seen.has(session)) {
        bitmap.close();
        if (worker === sent) looking.delete(session);
        return;
      }
      sent.worker.postMessage({ type: "look", session, bitmap, time: performance.now() }, [bitmap]);
    },
    () => {
      if (worker === sent) looking.delete(session);
    },
  );
}

function tick() {
  const all = new Set();
  for (const tracker of trackers) {
    const now = new Set(tracker.wanted());
    let changed = false;
    for (const session of tracker.wanting) {
      if (now.has(session)) continue;
      if (session in tracker.points) {
        if (tracker.points[session] !== null) changed = true;
        tracker.points[session] = null;
      }
    }
    if (changed) tracker.onPoints({ ...tracker.points });
    // said once as null, then left out
    for (const session of tracker.wanting) if (!now.has(session)) delete tracker.points[session];
    tracker.wanting = now;
    for (const session of now) all.add(session);
  }

  for (const session of [...seen.keys()]) {
    if (all.has(session)) continue;
    seen.delete(session);
    looking.delete(session);
    worker?.worker.postMessage({ type: "forget", session });
  }

  if (!all.size) {
    broken = false;
    return maybeStop();
  }
  if (!ensureWorker()) return;
  for (const session of all) {
    if (!seen.has(session)) seen.set(session, { landmarks: null, missed: 0 });
    if (looking.has(session)) continue;
    const video = toLookAt(session);
    if (!video) {
      // nothing to look at: no face, and nothing to ease from when there is
      seen.set(session, { landmarks: null, missed: 0 });
      tell(session);
      continue;
    }
    lookAt(session, video);
  }
}

/**
 * the video of `session` to look at: the window's while it's open and its
 * video's loaded (the page's may not be drawn, with the tab hidden), else
 * the canvas's. or null
 */
function toLookAt(session) {
  const inPip = pipWindow() && pipVideo(session);
  if (inPip && loaded(inPip)) return inPip;
  const video = shownVideo(session)?.video;
  return video && loaded(video) ? video : null;
}

/**
 * the looks timed by `on`'s clock (a window, or globalThis), or by none
 * (null). (its timers are looked up now, not when this was loaded)
 */
function timeBy(on) {
  if (timer) timer.on.clearInterval(timer.id);
  timer = on ? { on, id: on.setInterval(tick, EVERY) } : null;
}

/**
 * the points of the faces `wanted()` (sessions) asks for, every 66ms:
 * `onPoints({[session]: [{x, y, z}] | null})` hears the lot whenever any of
 * it changes. a face that's lost, or not wanted any more, is null. in
 * `space` "shown" (the default) they're 0..1 of the face's circle as it's
 * shown on the canvas, mirrored as it is, and null with no canvas video; in
 * "video" they're in equal units of the video looked at (its pixels ÷ its
 * shorter side), never mirrored. returns stop()
 */
export function track(wanted, onPoints, { space = "shown" } = {}) {
  const tracker = { wanted, onPoints, space, points: {}, wanting: new Set() };
  trackers.add(tracker);
  if (!timer) {
    timeBy(pipWindow() ?? globalThis);
    offPip = onPipChange((win) => timeBy(win ?? globalThis));
  }
  return () => {
    if (!trackers.delete(tracker)) return;
    if (!trackers.size) {
      timeBy(null);
      offPip();
      offPip = null;
      broken = false;
    }
    const all = wantedNow();
    for (const session of tracker.wanting) {
      if (all.has(session) || !seen.has(session)) continue;
      seen.delete(session);
      looking.delete(session);
      worker?.worker.postMessage({ type: "forget", session });
    }
    maybeStop();
  };
}

/**
 * the points of the face in `canvas` (a 512 square, a still's picture), or
 * null if there's none (or the worker's broken). the square's its own shown
 * space: they're as found
 */
export async function pointsOfPicture(canvas) {
  if (broken) return null;
  const bitmap = await createImageBitmap(canvas);
  const to = ensureWorker();
  if (!to) {
    bitmap.close();
    return null;
  }
  const id = ++stillId;
  const found = new Promise((resolve) => stills.set(id, resolve));
  try {
    to.postMessage({ type: "still", id, bitmap }, [bitmap]);
  } catch (error) {
    stills.delete(id);
    bitmap.close();
    maybeStop();
    throw error;
  }
  return found;
}
