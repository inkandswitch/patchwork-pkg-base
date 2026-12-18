import { describe, expect, test } from "vitest";
import { CANONICAL } from "./canonical.fixture.js";
import { TRIANGLES } from "../src/engine/triangles.js";
import { DOODLE_VERSION, FACE_POINTS, isAnchor, placeAnchor } from "../src/engine/anchor.js";

const M = CANONICAL;

describe("face doodle placement", () => {
  test("the constants", () => {
    expect(DOODLE_VERSION).toBe(1);
    expect(FACE_POINTS).toBe(468);
    expect(TRIANGLES.length).toBe(898);
  });

  test("a triangle anchor sits on its corners", () => {
    for (const t of [0, 100, 897]) {
      const first = placeAnchor([t, 1, 0], M);
      expect(first).toEqual({ x: M[TRIANGLES[t][0]].x, y: M[TRIANGLES[t][0]].y });
      const third = placeAnchor([t, 0, 0], M);
      expect(third).toEqual({ x: M[TRIANGLES[t][2]].x, y: M[TRIANGLES[t][2]].y });
    }
  });

  // between the eyes is (0.438326, 0.316883); the face is 0.867718 wide
  test("a head anchor's numbers are pinned", () => {
    const placed = placeAnchor([-1, 0.25, -0.5], M);
    expect(placed.x).toBeCloseTo(0.438326 + 0.867718 * 0.25, 9);
    expect(placed.y).toBeCloseTo(0.316883 - 0.867718 * 0.5, 9);
  });

  test("a head anchor moves as one with the head", () => {
    const transform = (q) => {
      const s = { x: (q.x + 0.1) * 2, y: q.y * 2 };
      const c = Math.cos(0.3);
      const n = Math.sin(0.3);
      return { x: s.x * c - s.y * n, y: s.x * n + s.y * c };
    };
    const anchor = [-1, 0.1, -0.4];
    const placed = placeAnchor(anchor, M.map(transform));
    const want = transform(placeAnchor(anchor, M));
    expect(Math.abs(placed.x - want.x)).toBeLessThan(1e-9);
    expect(Math.abs(placed.y - want.y)).toBeLessThan(1e-9);
  });

  test("isAnchor accepts what it can place", () => {
    expect(isAnchor([-1, 0.2, 0.3])).toBe(true);
    expect(isAnchor([897, 0.2, 0.3])).toBe(true);
    for (const bad of [[898, 0, 0], [1.5, 0, 0], [0, NaN, 0], [0, 0], "x"]) {
      expect(isAnchor(bad)).toBe(false);
    }
  });

  test("a face with no width places finite numbers", () => {
    const flat = M.map((p, i) => (i === 454 ? { ...M[234] } : p));
    const placed = placeAnchor([-1, 0.2, -0.4], flat);
    expect(Number.isFinite(placed.x) && Number.isFinite(placed.y)).toBe(true);
  });
});
