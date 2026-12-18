// Points kept against a face: on a triangle of the mesh, or on the head
import { TRIANGLES } from "./triangles";

export type Pt = { x: number; y: number };
// [t, a, b]: a·P0 + b·P1 + (1−a−b)·P2 of TRIANGLES[t]. [-1, u, v]: the head frame, in face widths
export type Anchor = [number, number, number];

export const DOODLE_VERSION = 1;

const EYE = { left: 33, right: 263 };
const EDGE = { left: 234, right: 454 };
const EPSILON = 1e-9;

// Origin between the eyes, x along the eyes, unit the width of the face, y across
export function headFrame(points: Pt[]) {
  const l = points[EYE.left];
  const r = points[EYE.right];
  const origin = { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2 };
  const length = Math.hypot(r.x - l.x, r.y - l.y) || 1;
  const across = { x: (r.x - l.x) / length, y: (r.y - l.y) / length };
  const down = { x: -across.y, y: across.x };
  const a = points[EDGE.left];
  const b = points[EDGE.right];
  return { origin, across, down, width: Math.hypot(b.x - a.x, b.y - a.y) };
}

function weights(p: Pt, a: Pt, b: Pt, c: Pt): [number, number, number] | null {
  const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
  if (area === 0) return null;
  const wa = ((b.x - p.x) * (c.y - p.y) - (c.x - p.x) * (b.y - p.y)) / area;
  const wb = ((c.x - p.x) * (a.y - p.y) - (a.x - p.x) * (c.y - p.y)) / area;
  return [wa, wb, 1 - wa - wb];
}

export function anchorOf(p: Pt, points: Pt[]): Anchor {
  for (let t = 0; t < TRIANGLES.length; t++) {
    const [i, j, k] = TRIANGLES[t];
    const w = weights(p, points[i], points[j], points[k]);
    if (w && w[0] >= -EPSILON && w[1] >= -EPSILON && w[2] >= -EPSILON) return [t, w[0], w[1]];
  }
  const { origin, across, down, width } = headFrame(points);
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  return [-1, (dx * across.x + dy * across.y) / width, (dx * down.x + dy * down.y) / width];
}

export function placeAnchor(anchor: Anchor, points: Pt[]): Pt {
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
