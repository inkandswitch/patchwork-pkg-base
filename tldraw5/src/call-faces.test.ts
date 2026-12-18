import { describe, expect, test } from "vitest";
import {
  KEY_JUMP_PX,
  KEY_STEP_PX,
  clear,
  keyed,
  ringing,
  MAX_SIZE,
  MIN_SIZE,
  moved,
  onScreen,
  rowAround,
  sized,
  unplaced,
  type FacesState,
  type Person,
} from "./call-faces.ts";

const person = (key: string, me = false): Person => ({
  key,
  id: key,
  name: key,
  colour: "",
  me,
});

describe("unplaced", () => {
  test("is who's in the call and isn't on the canvas yet", () => {
    const state: FacesState = {
      here: true,
      people: [person("a", true), person("b"), person("c")],
      spots: { b: { x: 0, y: 0, size: 50 } },
    };
    expect(unplaced(state).map((p) => p.key)).toEqual(["a", "c"]);
  });
});

describe("rowAround", () => {
  test("is a row centred on the point, the same size on screen at any zoom", () => {
    const spots = rowAround([person("a"), person("b")], { x: 100, y: 50 }, 0.5, 96);
    expect(spots.a.size).toBe(192);
    expect(spots.b.size).toBe(192);
    // centred: the row's midpoint is the point, and both sit on its row
    const mid = (spots.a.x + spots.b.x + spots.b.size) / 2;
    expect(mid).toBeCloseTo(100);
    expect(spots.a.y + spots.a.size / 2).toBeCloseTo(50);
    expect(spots.b.x).toBeGreaterThan(spots.a.x + spots.a.size);
  });

  test("one person is centred on the point", () => {
    const spots = rowAround([person("a")], { x: 0, y: 0 }, 1, 100);
    expect(spots.a).toEqual({ x: -50, y: -50, size: 100 });
  });
});

describe("moving and sizing", () => {
  const spot = { x: 10, y: 20, size: 100 };
  test("moved by page units", () => {
    expect(moved(spot, 5, -5)).toEqual({ x: 15, y: 15, size: 100 });
  });
  test("sized from the corner, the top left staying", () => {
    expect(sized(spot, 30, 10)).toEqual({ x: 10, y: 20, size: 130 });
    expect(sized(spot, -30, -50)).toEqual({ x: 10, y: 20, size: 70 });
  });
  test("never too small or too big", () => {
    expect(sized(spot, -1000, -1000).size).toBe(MIN_SIZE);
    expect(sized(spot, 1e6, 1e6).size).toBe(MAX_SIZE);
  });
});

describe("onScreen", () => {
  test("pans and zooms with the camera", () => {
    const spot = { x: 10, y: 20, size: 100 };
    expect(onScreen(spot, { x: 0, y: 0, z: 1 })).toEqual({ left: 10, top: 20, size: 100 });
    expect(onScreen(spot, { x: 5, y: -20, z: 2 })).toEqual({ left: 30, top: 0, size: 200 });
  });
});

describe("ringing", () => {
  const room = { here: false, others: 2, elsewhere: false, answered: false };
  test("rings for a call on this doc that you're not in and nothing answers", () => {
    expect(ringing(room)).toBe(true);
    // (in a call somewhere else, it's still ringing here)
    expect(ringing({ ...room, elsewhere: true })).toBe(true);
  });
  test("doesn't ring with no one on it, or when you're in it", () => {
    expect(ringing({ ...room, others: 0 })).toBe(false);
    expect(ringing({ ...room, here: true })).toBe(false);
    expect(ringing(null)).toBe(false);
  });
  test("leaves it to whatever else answers, or to an older call that doesn't say", () => {
    expect(ringing({ ...room, answered: true })).toBe(false);
    const { answered: _, ...older } = room;
    expect(ringing(older)).toBe(false);
  });
});

describe("clear", () => {
  const spot = { x: 0, y: 0, size: 100 };
  test("is the spot when nothing's there", () => {
    expect(clear(spot, [{ x: 500, y: 0, size: 100 }])).toEqual(spot);
  });
  test("steps right past whatever it lands on", () => {
    const taken = [
      { x: 50, y: 0, size: 100 },
      { x: 170, y: 20, size: 100 },
    ];
    const at = clear(spot, taken);
    expect(at.y).toBe(0);
    expect(at.size).toBe(100);
    expect(at.x).toBeGreaterThanOrEqual(270);
    expect(taken.some((other) => at.x < other.x + other.size && other.x < at.x + 100)).toBe(false);
  });
});

describe("keyed", () => {
  const spot = { x: 100, y: 100, size: 100 };
  test("arrows move it a step on screen, shift a jump", () => {
    expect(keyed(spot, "ArrowRight")).toEqual({ x: 100 + KEY_STEP_PX, y: 100, size: 100 });
    expect(keyed(spot, "ArrowUp", { shift: true })).toEqual({ x: 100, y: 100 - KEY_JUMP_PX, size: 100 });
    // zoomed in two times, a step on screen is half as far on the page
    expect(keyed(spot, "ArrowLeft", { zoom: 2 })).toEqual({ x: 100 - KEY_STEP_PX / 2, y: 100, size: 100 });
  });
  test("plus and minus size it, from its top left", () => {
    expect(keyed(spot, "+")).toEqual({ x: 100, y: 100, size: 100 + KEY_STEP_PX });
    expect(keyed(spot, "-")).toEqual({ x: 100, y: 100, size: 100 - KEY_STEP_PX });
    expect(keyed({ ...spot, size: MIN_SIZE }, "-")).toMatchObject({ size: MIN_SIZE });
  });
  test("Delete takes it off; anything else isn't ours", () => {
    expect(keyed(spot, "Delete")).toBe("off");
    expect(keyed(spot, "Backspace")).toBe("off");
    expect(keyed(spot, "a")).toBe(null);
  });
});
