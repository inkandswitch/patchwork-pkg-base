// where the points of faces shown on a canvas are found (points.js). a
// classic worker, as effects.worker.js is: mediapipe loads its wasm with
// importScripts, which a module worker won't do. each face has a landmarker
// of its own, so the times it's given only ever rise, and stills have one
// more that looks at one picture at a time
const MEDIAPIPE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

let bytes = null;
let loaded = null; // mediapipe and its wasm: {vision, files}
let modelReady;
const model = new Promise((resolve) => (modelReady = resolve));
// session → {landmarker, last, gone}; landmarker's null while it's made,
// and if it couldn't be (said once, and tried again if it's forgotten and
// wanted again)
const faces = new Map();
let still = null; // the IMAGE one's promise

const say = (message) => postMessage(message);
const problem = (text) => say({ type: "problem", text });

async function make(runningMode) {
  await model;
  loaded ??= (async () => {
    const vision = await import(`${MEDIAPIPE}/vision_bundle.mjs`);
    return { vision, files: await vision.FilesetResolver.forVisionTasks(`${MEDIAPIPE}/wasm`) };
  })().catch((error) => {
    loaded = null;
    throw error;
  });
  const { vision, files } = await loaded;
  return vision.FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: new Uint8Array(bytes) },
    runningMode,
    numFaces: 1,
  });
}

function faceOf(session) {
  let face = faces.get(session);
  if (face) return face;
  face = { landmarker: null, last: 0, gone: false };
  faces.set(session, face);
  make("VIDEO").then(
    (landmarker) => {
      if (face.gone) landmarker.close();
      else face.landmarker = landmarker;
    },
    (error) => {
      problem(`couldn't start the face finder: ${error?.message ?? error}`);
    },
  );
  return face;
}

function look({ session, bitmap, time }) {
  let landmarks = null;
  try {
    const face = faceOf(session);
    if (face.landmarker) {
      face.last = Math.max(time, face.last + 1);
      landmarks = face.landmarker.detectForVideo(bitmap, face.last).faceLandmarks[0] ?? null;
    }
  } catch (error) {
    console.warn("[call] couldn't look for a face", error);
  } finally {
    bitmap.close();
  }
  // always answered, even with nothing: one look at a time is sent
  say({ type: "points", session, landmarks });
}

async function lookAtStill({ id, bitmap }) {
  let landmarks = null;
  try {
    still ??= make("IMAGE").catch((error) => {
      still = null;
      throw error;
    });
    landmarks = (await still).detect(bitmap).faceLandmarks[0] ?? null;
  } catch (error) {
    problem(`couldn't look for a face in a picture: ${error?.message ?? error}`);
  } finally {
    bitmap.close();
  }
  say({ type: "still", id, landmarks });
}

function forget(session) {
  const face = faces.get(session);
  if (!face) return;
  faces.delete(session);
  face.gone = true;
  face.landmarker?.close();
}

onmessage = ({ data }) => {
  if (data.type === "model") {
    bytes ??= data.bytes;
    modelReady();
  } else if (data.type === "look") look(data);
  else if (data.type === "still") lookAtStill(data);
  else if (data.type === "forget") forget(data.session);
};
