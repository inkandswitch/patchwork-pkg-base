// where a doodle's anchors land on a face: on a triangle of the mesh, or on the head.
// a copy of tldraw5's placement (tldraw5/src/face-doodles/anchor.ts), which must match
// it; anchorOf, which makes an anchor from a point, stays in tldraw5.
import { TRIANGLES } from "./triangles.js";

// [t, a, b]: a*P0 + b*P1 + (1-a-b)*P2 of TRIANGLES[t]. [-1, u, v]: the head frame, in face widths
export const DOODLE_VERSION = 1;

// how many points a face needs for anchors to be placed on it (the mesh's;
// mediapipe's 478 add the irises)
export const FACE_POINTS = 468;

const EYE = { left: 33, right: 263 };
const EDGE = { left: 234, right: 454 };

// origin between the eyes, x along the eyes, unit the width of the face, y across
export function headFrame(points) {
  const l = points[EYE.left];
  const r = points[EYE.right];
  const origin = { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2 };
  const length = Math.hypot(r.x - l.x, r.y - l.y) || 1;
  const across = { x: (r.x - l.x) / length, y: (r.y - l.y) / length };
  const down = { x: -across.y, y: across.x };
  const a = points[EDGE.left];
  const b = points[EDGE.right];
  return { origin, across, down, width: Math.hypot(b.x - a.x, b.y - a.y) || 1 };
}

// whether anchor is one this version can place: three finite numbers, on the
// head (-1) or on a triangle the mesh has. a peer's doodle is checked with it
// before it's placed, so a bad one draws nothing rather than throws.
export function isAnchor(anchor) {
  if (!Array.isArray(anchor) || anchor.length !== 3) return false;
  if (!anchor.every((n) => typeof n === "number" && Number.isFinite(n))) return false;
  const [t] = anchor;
  return t === -1 || (Number.isInteger(t) && t >= 0 && t < TRIANGLES.length);
}

export function placeAnchor(anchor, points) {
  const [t, a, b] = anchor;
  if (t < 0) {
    const { origin, across, down, width } = headFrame(points);
    return {
      x: origin.x + (across.x * a + down.x * b) * width,
      y: origin.y + (across.y * a + down.y * b) * width,
    };
  }
  const [i, j, k] = TRIANGLES[t];
  const c = 1 - a - b;
  return {
    x: a * points[i].x + b * points[j].x + c * points[k].x,
    y: a * points[i].y + b * points[j].y + c * points[k].y,
  };
}
