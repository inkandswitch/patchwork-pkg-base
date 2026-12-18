import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { Editor, createShapeId, createTLStore, defaultShapeUtils, type TLShapeId } from "@tldraw/tldraw";
import { CANONICAL } from "./canonical.test-fixture";
import { anchorOf, DOODLE_VERSION, type Anchor, type Pt } from "./anchor";
import { livePoints, liveSpots, setLive } from "./live";
import { FaceDoodleShapeUtil } from "./FaceDoodleShape";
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
  });
  setLive({}, {});
});

afterEach(() => editor.dispose());

// A stroke across the face, from cheek to cheek through the nose
const anchors = (): Anchor[] =>
  [M[234], M[1], M[454]].map((p: Pt) => anchorOf(p, M));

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

    editor.updateShape({ id: parent, type: "call-still", props: { size: 200 } });
    expect(editor.getShapePageBounds(id)!.width).toBeCloseTo(before.width * 2, 6);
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
