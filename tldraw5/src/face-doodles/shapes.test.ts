import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { Editor, createShapeId, createTLStore, defaultShapeUtils, type TLShapeId } from "@tldraw/tldraw";
import { CANONICAL } from "./canonical.test-fixture";
import { anchorOf, DOODLE_VERSION, type Anchor, type Pt } from "./anchor";
import { livePoints, liveSpots, setLive } from "./live";
import {
  FaceDoodleShapeUtil,
  doodlePoints,
  keepPointlessUnselected,
  shapeVisibility,
  type FaceDoodleShape,
} from "./FaceDoodleShape";
import { CallStillShapeUtil } from "./CallStillShape";

const M = CANONICAL;
const shapeUtils = [...defaultShapeUtils, FaceDoodleShapeUtil, CallStillShapeUtil];

let editor: Editor;

beforeEach(() => {
  editor = new Editor({
    store: createTLStore({ shapeUtils }),
    shapeUtils,
    bindingUtils: [],
    tools: [],
    getContainer: () => document.body,
    getShapeVisibility: shapeVisibility,
  });
  setLive({}, {});
});

afterEach(() => editor.dispose());

// A stroke across the face, from cheek to cheek through the nose
const stroke = (): Pt[] => [M[234], M[1], M[454]];
const anchors = (): Anchor[] => stroke().map((p) => anchorOf(p, M));

const doodle = (props: Record<string, unknown>, parentId?: TLShapeId) => {
  const id = createShapeId();
  editor.createShape({
    id,
    type: "face-doodle",
    parentId,
    x: 0,
    y: 0,
    props: { version: DOODLE_VERSION, anchors: anchors(), ...props },
  });
  return id;
};

const still = (size = 100) => {
  const id = createShapeId("call-still:leave");
  editor.createShape({
    id,
    type: "call-still",
    x: 50,
    y: 50,
    props: {
      size,
      name: "Ada",
      colour: "#c33",
      contact: "",
      leave: "leave",
      leftAt: 1,
      points: M.map((p) => [p.x, p.y]),
    },
  });
  return id;
};

describe("face-doodle", () => {
  test("geometry follows live points", () => {
    const id = doodle({ face: "s" });
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    const before = editor.getShapePageBounds(id)!;
    expect(before.width).toBeGreaterThan(0);

    livePoints.set({ s: M.map((p) => ({ x: p.x + 0.1, y: p.y })) });
    const after = editor.getShapePageBounds(id)!;
    expect(after.minX - before.minX).toBeCloseTo(10, 6);
  });

  test("geometry follows the live spot", () => {
    const id = doodle({ face: "s" });
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    const before = editor.getShapePageBounds(id)!;
    liveSpots.set({ s: { x: 0, y: 0, size: 200 } });
    expect(editor.getShapePageBounds(id)!.width).toBeCloseTo(before.width * 2, 6);
  });

  test("no points, no doodle drawn", () => {
    const id = doodle({ face: "s" });
    setLive({ s: null }, { s: { x: 0, y: 0, size: 100 } });
    expect(editor.getShapeGeometry(id).bounds.width).toBe(0);
  });

  test("a face missing from the live points is no points", () => {
    const id = doodle({ face: "s" });
    setLive({}, { s: { x: 0, y: 0, size: 100 } });
    expect(editor.getShapeGeometry(id).bounds.width).toBe(0);
  });

  test("on a still it uses the still's points and size", () => {
    const parent = still(100);
    const id = doodle({ face: "" }, parent);
    const before = editor.getShapePageBounds(id)!;
    expect(before.width).toBeGreaterThan(0);
    // the still is at 50, 50: its transform applied once, not twice
    expect(before.minX).toBeCloseTo(50 + Math.min(...stroke().map((p) => p.x)) * 100, 6);
    expect(before.minY).toBeCloseTo(50 + Math.min(...stroke().map((p) => p.y)) * 100, 6);

    editor.updateShape({ id: parent, type: "call-still", props: { size: 200 } });
    expect(editor.getShapePageBounds(id)!.width).toBeCloseTo(before.width * 2, 6);
  });
});

// (5.2.5 honours a hidden shape in drawing, in getShapeAtPoint and
// getShapesAtPoint, and in the rendering shapes a brush in the viewport
// tests; not in selectAll)
describe("a doodle with no points is hidden", () => {
  const origin = { x: 0, y: 0 };
  test("its face lost, it can't be found at the origin, or drawn", () => {
    const id = doodle({ face: "s" });
    setLive({ s: null }, { s: { x: 0, y: 0, size: 100 } });
    expect(editor.isShapeHidden(id)).toBe(true);
    expect(editor.getShapeAtPoint(origin, { hitInside: true, margin: 10 })).toBeUndefined();
    expect(editor.getShapesAtPoint(origin, { hitInside: true, margin: 10 })).toEqual([]);
    expect(editor.getCurrentPageRenderingShapesSorted().map((shape) => shape.id)).not.toContain(id);
  });

  test("its face found again, it's shown again", () => {
    const id = doodle({ face: "s" });
    setLive({ s: null }, { s: { x: 0, y: 0, size: 100 } });
    expect(editor.isShapeHidden(id)).toBe(true);
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    expect(editor.isShapeHidden(id)).toBe(false);
    expect(editor.getCurrentPageRenderingShapesSorted().map((shape) => shape.id)).toContain(id);
  });

  test("on a still with no points, it's hidden; other shapes aren't", () => {
    const parent = still();
    editor.updateShape({ id: parent, type: "call-still", props: { points: null } });
    const id = doodle({ face: "" }, parent);
    expect(editor.isShapeHidden(id)).toBe(true);
    expect(editor.isShapeHidden(parent)).toBe(false);
  });
});

describe("a doodle with no points can't be selected", () => {
  let stop: () => void;
  beforeEach(() => (stop = keepPointlessUnselected(editor)));
  afterEach(() => stop());

  test("select all takes the rectangle, not the doodle no one can see", () => {
    const rectangle = createShapeId();
    editor.createShape({ id: rectangle, type: "geo", x: 10, y: 10, props: { w: 50, h: 50 } });
    doodle({ face: "s" });
    setLive({ s: null }, {});
    editor.selectAll();
    expect(editor.getSelectedShapeIds()).toEqual([rectangle]);
  });

  test("a doodle on a face it's drawn on can be", () => {
    const id = doodle({ face: "s" });
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    editor.selectAll();
    expect(editor.getSelectedShapeIds()).toEqual([id]);
  });

  test("stopped, it lets them be", () => {
    stop();
    const id = doodle({ face: "s" });
    editor.selectAll();
    expect(editor.getSelectedShapeIds()).toEqual([id]);
  });
});

describe("a doodle from somewhere else", () => {
  const points = (id: TLShapeId) => doodlePoints(editor.getShape(id) as FaceDoodleShape, editor);
  beforeEach(() => setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } }));

  test("a version this doesn't know draws nothing", () => {
    const id = doodle({ face: "s", version: 2 });
    expect(points(id)).toBeNull();
    expect(editor.getShapeGeometry(id).bounds.width).toBe(0);
  });

  test("a triangle the mesh doesn't have draws nothing, and doesn't throw", () => {
    const id = doodle({ face: "s", anchors: [...anchors(), [99999, 0.3, 0.3]] });
    expect(points(id)).toBeNull();
    expect(() => editor.getShapeGeometry(id)).not.toThrow();
  });

  // (NaN and Infinity the store won't take: T.number turns them away)
  test("an anchor that isn't one draws nothing", () => {
    for (const bad of [[0.5, 0.3, 0.3], [-2, 0, 0], [3, 0.2]]) {
      const id = doodle({ face: "s", anchors: [anchors()[0], bad] });
      expect(points(id)).toBeNull();
    }
  });

  test("a still's points that aren't a whole face draw nothing", () => {
    const parent = still();
    editor.updateShape({ id: parent, type: "call-still", props: { points: [[0.5, 0.5]] } });
    const id = doodle({ face: "" }, parent);
    expect(points(id)).toBeNull();
    expect(() => editor.getShapeGeometry(id)).not.toThrow();
  });
});

describe("a doodle stays on its face", () => {
  test("moving it doesn't move it", () => {
    const id = doodle({ face: "s" });
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    const before = editor.getShapePageBounds(id)!;
    editor.updateShape({ id, type: "face-doodle", x: 40, y: -20 });
    editor.nudgeShapes([id], { x: 10, y: 10 });
    const shape = editor.getShape(id)!;
    expect([shape.x, shape.y]).toEqual([0, 0]);
    expect(editor.getShapePageBounds(id)!.minX).toBeCloseTo(before.minX, 6);
    expect(editor.getShapePageBounds(id)!.minY).toBeCloseTo(before.minY, 6);
  });

  test("rotating it doesn't rotate it", () => {
    const id = doodle({ face: "s" });
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    const before = editor.getShapePageBounds(id)!;
    editor.updateShape({ id, type: "face-doodle", rotation: 1 });
    expect(editor.getShape(id)!.rotation).toBe(0);
    expect(editor.getShapePageBounds(id)!.minX).toBeCloseTo(before.minX, 6);
  });

  test("it's made at 0, 0", () => {
    const id = createShapeId();
    editor.createShape({ id, type: "face-doodle", x: 30, y: 30, rotation: 1, props: { face: "s" } });
    const shape = editor.getShape(id)!;
    expect([shape.x, shape.y, shape.rotation]).toEqual([0, 0, 0]);
  });
});

describe("call-still", () => {
  test("a still stays square", () => {
    const id = still(100);
    editor.resizeShape(id, { x: 3, y: 1 });
    const shape = editor.getShape(id)!;
    expect(shape.type === "call-still" && shape.props.size).toBe(300);
  });

  test("deleting a still deletes its doodles", () => {
    const parent = still();
    const a = doodle({ face: "" }, parent);
    const b = doodle({ face: "" }, parent);
    editor.deleteShapes([parent]);
    expect(editor.getShape(a)).toBeUndefined();
    expect(editor.getShape(b)).toBeUndefined();
  });
});
