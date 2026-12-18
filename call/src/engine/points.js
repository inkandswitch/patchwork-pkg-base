// the points of the faces shown on a canvas (shown.js): mediapipe's 478, found
// in a worker (points.worker.js), as 0..1 of each face's circle as it's
// drawn, so a doodle can be kept against them. only the faces something wants
// are looked at, one look at a time each, and the worker's only there while
// something is wanted
import { loadModel } from "./landmarks.js";
import { positionOf, toShown } from "./crop.js";
import { shownVideo } from "./shown.js";
import { follow } from "./smooth.js";
// the worker, bundled into one classic script (its url, where it's served)
import workerScript from "./points.worker.js?worker&url";

// a look at each face at most this often (ms)
const EVERY = 66;

let worker = null; // {worker, done()}
// the worker broke: none's started again until nothing's wanted (every
// tracker's let go of its faces, or stopped), rather than every 66ms
let broken = false;
// sessions with a look on its way
const looking = new Set();
// session → {landmarks, missed}, eased in the shown square
const seen = new Map();
// each track(): {wanted, onPoints, points}
const trackers = new Set();
let timer = null;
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

/** a face's landmarks in its circle as it's shown now, or null */
function mapped(session, landmarks) {
  const shown = shownVideo(session);
  if (!landmarks || !shown || !loaded(shown.video)) return null;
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

/** each tracker that wants `session` hears it's at `found` (or null) */
function tell(session, found) {
  for (const tracker of trackers) {
    if (!tracker.wanting.has(session)) continue;
    if (found === null && (tracker.points[session] ?? null) === null) continue;
    tracker.points[session] = found;
    tracker.onPoints({ ...tracker.points });
  }
}

function heard(data) {
  if (data?.type === "points") {
    looking.delete(data.session);
    if (!seen.has(data.session)) return; // not wanted any more
    const next = follow(seen.get(data.session), mapped(data.session, data.landmarks));
    seen.set(data.session, next);
    tell(data.session, next.landmarks);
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
  looking.add(session);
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
    const shown = shownVideo(session);
    if (!shown || !loaded(shown.video)) {
      // nothing to look at: no face, and nothing to ease from when there is
      seen.set(session, { landmarks: null, missed: 0 });
      tell(session, null);
      continue;
    }
    lookAt(session, shown.video);
  }
}

/**
 * the points of the faces `wanted()` (sessions) asks for, every 66ms:
 * `onPoints({[session]: [{x, y, z}] | null})` hears the lot whenever any of
 * it changes. a face that's lost, or not wanted any more, is null. returns
 * stop()
 */
export function track(wanted, onPoints) {
  const tracker = { wanted, onPoints, points: {}, wanting: new Set() };
  trackers.add(tracker);
  timer ??= setInterval(tick, EVERY);
  return () => {
    if (!trackers.delete(tracker)) return;
    if (!trackers.size) {
      clearInterval(timer);
      timer = null;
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
