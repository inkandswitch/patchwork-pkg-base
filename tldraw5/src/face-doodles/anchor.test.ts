import { describe, expect, test } from "vitest";
import { CANONICAL } from "./canonical.test-fixture";
import { TRIANGLES } from "./triangles";
import { DOODLE_VERSION, anchorOf, headFrame, placeAnchor, type Pt } from "./anchor";

const M = CANONICAL;

// A few deterministic points inside the mesh: centroids and blends of triangles
const insidePoints = (): Pt[] => {
  const points: Pt[] = [];
  for (let i = 0; i < 50; i++) {
    const [a, b, c] = TRIANGLES[(i * 17) % TRIANGLES.length];
    const u = 0.2 + (i % 5) * 0.1;
    const v = 0.15 + (i % 3) * 0.1;
    points.push({
      x: u * M[a].x + v * M[b].x + (1 - u - v) * M[c].x,
      y: u * M[a].y + v * M[b].y + (1 - u - v) * M[c].y,
    });
  }
  return points;
};

describe("face mesh anchors", () => {
  test("version is 1", () => {
    expect(DOODLE_VERSION).toBe(1);
  });

  test("every triangle's corners are face points", () => {
    const seen = new Set<number>();
    for (const tri of TRIANGLES) {
      for (const i of tri) {
        expect(i).toBeGreaterThanOrEqual(0);
        expect(i).toBeLessThanOrEqual(467);
        seen.add(i);
      }
    }
    expect(seen.size).toBe(468);
  });

  test("a point on the face comes back where it was", () => {
    for (const p of insidePoints()) {
      const anchor = anchorOf(p, M);
      expect(anchor[0]).toBeGreaterThanOrEqual(0);
      const back = placeAnchor(anchor, M);
      expect(Math.abs(back.x - p.x)).toBeLessThan(1e-9);
      expect(Math.abs(back.y - p.y)).toBeLessThan(1e-9);
    }
  });

  test("it bends with the face", () => {
    const moved = M.map((p, i) => (i === 13 ? { x: p.x, y: p.y + 0.02 } : p));
    const tri = TRIANGLES.find((t) => t.includes(13))!;
    const p = {
      x: (M[tri[0]].x + M[tri[1]].x + M[tri[2]].x) / 3,
      y: (M[tri[0]].y + M[tri[1]].y + M[tri[2]].y) / 3,
    };
    const placed = placeAnchor(anchorOf(p, M), moved);
    expect(placed.y - p.y).toBeGreaterThan(0);
    expect(placed.y - p.y).toBeLessThan(0.02);
  });

  test("off the face, it moves as one with the head", () => {
    const minY = Math.min(...M.map((p) => p.y));
    const p = { x: 0.5, y: minY - 0.1 };
    const transform = (q: Pt): Pt => {
      const s = { x: (q.x + 0.1) * 2, y: q.y * 2 };
      const c = Math.cos(0.3);
      const n = Math.sin(0.3);
      return { x: s.x * c - s.y * n, y: s.x * n + s.y * c };
    };
    const anchor = anchorOf(p, M);
    const placed = placeAnchor(anchor, M.map(transform));
    const want = transform(p);
    expect(Math.abs(placed.x - want.x)).toBeLessThan(1e-9);
    expect(Math.abs(placed.y - want.y)).toBeLessThan(1e-9);
  });

  test("a head anchor is [-1, u, v]", () => {
    const minY = Math.min(...M.map((p) => p.y));
    const anchor = anchorOf({ x: 0.5, y: minY - 0.1 }, M);
    expect(anchor[0]).toBe(-1);
    const frame = headFrame(M);
    expect(frame.width).toBeGreaterThan(0);
    expect(frame.down.y).toBeGreaterThan(0);
  });
});
