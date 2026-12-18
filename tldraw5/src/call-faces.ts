// The arithmetic of faces in the canvas. Spots are in page space (the canvas's
// own coordinates): the top left of the face, and its diameter.
//
// This knows nothing of the call package: what a spot is, and who's in the
// call, arrive over the `patchwork:call-faces` subscription (CallFaces.tsx).
import type { Editor, VecLike } from "@tldraw/tldraw";

export type Spot = { x: number; y: number; size: number };
export type Person = {
  key: string;
  id: string;
  name: string;
  colour: string;
  me: boolean;
  /** Their contact doc, when known. Older call packages don't send it. */
  contact?: string | null;
  /** Their per-join call id. Older call packages don't send it. */
  session?: string;
};
export type FacesState = {
  here: boolean;
  people: Person[];
  spots: Record<string, Spot>;
};

export const NO_FACES: FacesState = { here: false, people: [], spots: {} };

/** What `patchwork:call` says of this doc's own room (the call package's protocol.js). */
export type RoomState = {
  /** You're in the call that's on this doc. */
  here: boolean;
  /** How many others are. */
  others: number;
  /** You're in a call on some other doc. */
  elsewhere: boolean;
  /** Something else shows a way to join it (a phone button). Missing from an older call. */
  answered?: boolean;
};

/**
 * Whether the canvas should ring: there's a call on this doc that you're not
 * in, and nothing else is showing a way to join it. (An older call doesn't say
 * what's answered: then it's left to the call.)
 */
export const ringing = (room: RoomState | null | undefined) =>
  !!room && !room.here && room.others > 0 && room.answered === false;

/** Whether two spots overlap. */
const overlaps = (a: Spot, b: Spot) =>
  a.x < b.x + b.size && b.x < a.x + a.size && a.y < b.y + b.size && b.y < a.y + a.size;

/**
 * `spot`, or as near it to the right as clears every one of `taken`, so a
 * face put down on its own doesn't land on another.
 */
export function clear(spot: Spot, taken: Spot[]): Spot {
  let at = spot;
  for (let tries = 0; tries < 100; tries++) {
    const hit = taken.find((other) => overlaps(at, other));
    if (!hit) return at;
    at = { ...at, x: hit.x + hit.size + spot.size * 0.2 };
  }
  return at;
}

export const MIN_SIZE = 32;
export const MAX_SIZE = 2000;
// How big a face starts, on screen, however far in or out the view is.
export const START_PX = 96;

export const clampSize = (size: number) =>
  Math.min(MAX_SIZE, Math.max(MIN_SIZE, size));

/** The people in the call who haven't been put on this canvas. */
export function unplaced(state: FacesState): Person[] {
  return state.people.filter((person) => !state.spots[person.key]);
}

/**
 * Spots in a row, centred on `center` (a page point), `px` wide on screen at
 * `zoom`, for the people given, in order.
 */
export function rowAround(
  people: Person[],
  center: { x: number; y: number },
  zoom: number,
  px = START_PX,
): Record<string, Spot> {
  const size = px / zoom;
  const gap = size * 0.2;
  const width = people.length * size + (people.length - 1) * gap;
  const spots: Record<string, Spot> = {};
  people.forEach((person, index) => {
    spots[person.key] = {
      x: center.x - width / 2 + index * (size + gap),
      y: center.y - size / 2,
      size,
    };
  });
  return spots;
}

/** A spot moved by a distance in page units. */
export const moved = (spot: Spot, dx: number, dy: number): Spot => ({
  ...spot,
  x: spot.x + dx,
  y: spot.y + dy,
});

/** A spot sized from its bottom right corner, which is dragged by `d` (page units): the top left stays. */
export const sized = (spot: Spot, dx: number, dy: number): Spot => ({
  ...spot,
  size: clampSize(spot.size + Math.max(dx, dy)),
});

// How far a key moves or sizes a face, on screen: a little, or with shift a lot.
export const KEY_STEP_PX = 8;
export const KEY_JUMP_PX = 48;

/**
 * What a key does to a focused face: a spot moved (arrows) or sized (+ and −),
 * "off" (Delete or Backspace: take it off the canvas), or null (not ours).
 */
export function keyed(
  spot: Spot,
  key: string,
  { shift = false, zoom = 1 }: { shift?: boolean; zoom?: number } = {},
): Spot | "off" | null {
  const step = (shift ? KEY_JUMP_PX : KEY_STEP_PX) / zoom;
  switch (key) {
    case "ArrowLeft":
      return moved(spot, -step, 0);
    case "ArrowRight":
      return moved(spot, step, 0);
    case "ArrowUp":
      return moved(spot, 0, -step);
    case "ArrowDown":
      return moved(spot, 0, step);
    case "+":
    case "=":
      return sized(spot, step, step);
    case "-":
    case "_":
      return sized(spot, -step, -step);
    case "Delete":
    case "Backspace":
      return "off";
    default:
      return null;
  }
}

/** Where a spot is on screen, given the camera and its zoom. */
export function onScreen(
  spot: Spot,
  camera: { x: number; y: number; z: number },
) {
  return {
    left: (spot.x + camera.x) * camera.z,
    top: (spot.y + camera.y) * camera.z,
    size: spot.size * camera.z,
  };
}

export const sameSpot = (a?: Spot, b?: Spot) =>
  !!a && !!b && a.x === b.x && a.y === b.y && a.size === b.size;

/**
 * Whether a press on a live face is the face's own (a drag): only with the
 * select tool, and only where nothing's drawn over it. Faces are under the
 * shapes, but shapes don't take pointer events, so the face is what's
 * pressed even where a shape is over it: anything else (the pen drawing on
 * it, the eraser, a shape drawn over it being picked) is the canvas's.
 */
export const faceTakesPointer = (toolId: string, shapeHit: boolean) =>
  toolId === "select" && !shapeHit;

/**
 * Whether a shape's over page point `at`, as the select tool would pick it: a
 * filled shape anywhere in it, a stroke near it, a hollow shape only on its
 * edge (a frame drawn round a face doesn't cover it). Hidden shapes (a doodle
 * whose face is lost) aren't.
 */
export const shapeOver = (editor: Editor, at: VecLike) =>
  !!editor.getShapeAtPoint(at, { hitInside: false, margin: 0 });

