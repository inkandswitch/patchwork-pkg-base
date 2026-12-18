import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Editor, createShapeId, createTLStore, defaultShapeUtils, type TLShapeId } from "@tldraw/tldraw";
import { compressLegacySegments } from "@tldraw/tlschema";
import { CANONICAL } from "./canonical.test-fixture";
import { setLive } from "./live";
import { FaceDoodleShapeUtil, type FaceDoodleShape } from "./FaceDoodleShape";
import { CallStillShapeUtil } from "./CallStillShape";
import { doodlesBySession, doodlesKey, faceUnder, liveDoodlesOnPage, registerDoodling, wantedSessions } from "./convert";
import type { Person } from "../call-faces";

const M = CANONICAL;
const shapeUtils = [...defaultShapeUtils, FaceDoodleShapeUtil, CallStillShapeUtil];

let editor: Editor;
let stop: () => void;

beforeEach(() => {
  editor = new Editor({
    store: createTLStore({ shapeUtils }),
    shapeUtils,
    bindingUtils: [],
    tools: [],
    getContainer: () => document.body,
  });
  setLive({}, {});
  stop = registerDoodling(editor);
});

afterEach(() => {
  vi.restoreAllMocks();
  stop();
  editor.dispose();
});

// A pen stroke at (x, y) in the page, through these points relative to it,
// drawn and then finished as the draw tool does
function stroke(x: number, y: number, points?: { x: number; y: number }[]) {
  editor.markHistoryStoppingPoint("stroke");
  return chunk(x, y, points);
}

// One shape of a stroke, drawn and finished: tldraw splits a long stroke into
// several, all under the stroke's one history mark
function chunk(x: number, y: number, points = [{ x: 0, y: 0 }, { x: 10, y: 4 }, { x: 20, y: 0 }]) {
  const id = createShapeId();
  editor.createShape({
    id,
    type: "draw",
    x,
    y,
    props: {
      color: "red",
      size: "l",
      isComplete: false,
      segments: compressLegacySegments([{ type: "free", points: points.map((p) => ({ ...p, z: 0.5 })) }]),
    },
  });
  editor.updateShape({ id, type: "draw", props: { isComplete: true } });
  return id;
}

const ofType = (type: string) => editor.getCurrentPageShapes().filter((shape) => shape.type === type);

const still = (x: number, y: number, size = 100) => {
  const id = createShapeId("call-still:leave");
  editor.createShape({
    id,
    type: "call-still",
    x,
    y,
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

describe("faceUnder", () => {
  test("faceUnder finds a live face by its circle", () => {
    const live = { s: { x: 0, y: 0, size: 100 } };
    expect(faceUnder({ x: 50, y: 50 }, live, [])).toEqual({ kind: "live", session: "s" });
    expect(faceUnder({ x: 2, y: 2 }, live, [])).toBeNull();
  });

  test("faceUnder prefers a still over a live face beneath it", () => {
    const live = { s: { x: 0, y: 0, size: 100 } };
    const id = "shape:call-still:a" as TLShapeId;
    expect(faceUnder({ x: 50, y: 50 }, live, [{ id, x: 10, y: 10, size: 80 }])).toEqual({ kind: "still", id });
  });

  test("faceUnder takes the topmost still first", () => {
    const top = "shape:call-still:top" as TLShapeId;
    const below = "shape:call-still:below" as TLShapeId;
    const stills = [
      { id: top, x: 0, y: 0, size: 100 },
      { id: below, x: 0, y: 0, size: 100 },
    ];
    expect(faceUnder({ x: 50, y: 50 }, {}, stills)).toEqual({ kind: "still", id: top });
  });
});

describe("registerDoodling", () => {
  test("a stroke starting on a face becomes its doodle", () => {
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    const id = stroke(50, 50);
    const doodles = ofType("face-doodle") as FaceDoodleShape[];
    expect(doodles).toHaveLength(1);
    const [doodle] = doodles;
    expect(doodle.props.face).toBe("s");
    expect(doodle.props.version).toBe(1);
    expect(doodle.props.color).toBe("red");
    expect(doodle.props.size).toBe("l");
    expect(doodle.parentId).toBe(editor.getCurrentPageId());
    expect(ofType("draw")).toHaveLength(0);
    expect(editor.getShape(id)).toBeUndefined();
    // it was drawn where the stroke was
    const bounds = editor.getShapePageBounds(doodle.id)!;
    expect(bounds.minX).toBeCloseTo(50, 1);
    expect(bounds.maxX).toBeCloseTo(70, 1);
  });

  test("anchors as long as the stroke's vertices", () => {
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    const points = [{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 0 }, { x: 15, y: 5 }];
    // the same stroke, off the face, says how many vertices it has
    const plain = stroke(500, 500, points);
    const vertices = editor.getShapeGeometry(plain).vertices.length;
    stroke(40, 40, points);
    const [doodle] = ofType("face-doodle") as FaceDoodleShape[];
    expect(doodle.props.anchors).toHaveLength(vertices);
  });

  test("no points: stays a draw shape", () => {
    setLive({ s: null }, { s: { x: 0, y: 0, size: 100 } });
    let id!: TLShapeId;
    expect(() => (id = stroke(50, 50))).not.toThrow();
    expect(editor.getShape(id)?.type).toBe("draw");
    expect(ofType("face-doodle")).toHaveLength(0);
  });

  test("a stroke starting off any face stays a draw shape", () => {
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    const id = stroke(300, 300);
    expect(editor.getShape(id)?.type).toBe("draw");
    expect(ofType("face-doodle")).toHaveLength(0);
  });

  test("a stroke starting on a still becomes the still's doodle", () => {
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    const parent = still(20, 20, 100);
    stroke(60, 60);
    const [doodle] = ofType("face-doodle") as FaceDoodleShape[];
    expect(doodle.parentId).toBe(parent);
    expect(doodle.props.face).toBe("");
    expect(ofType("draw")).toHaveLength(0);
    const bounds = editor.getShapePageBounds(doodle.id)!;
    expect(bounds.minX).toBeCloseTo(60, 1);
    expect(bounds.maxX).toBeCloseTo(80, 1);
  });

  test("one undo takes the stroke away", () => {
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    stroke(50, 50);
    expect(ofType("face-doodle")).toHaveLength(1);
    editor.undo();
    expect(ofType("face-doodle")).toHaveLength(0);
    expect(ofType("draw")).toHaveLength(0);
  });

  test("redo brings the doodle back, and it isn't turned twice", () => {
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    stroke(50, 50);
    const [before] = ofType("face-doodle");
    editor.undo();
    editor.redo();
    const after = ofType("face-doodle");
    expect(after).toHaveLength(1);
    expect(after[0].id).toBe(before.id);
    expect(ofType("draw")).toHaveLength(0);
  });

  test("a long stroke tldraw splits becomes doodles, every piece of it", () => {
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    const pointing = vi.spyOn(editor.inputs, "getIsPointing");
    editor.markHistoryStoppingPoint("stroke");
    pointing.mockReturnValue(true);
    chunk(30, 50);
    pointing.mockReturnValue(false);
    // (it carries on from the split, here off the face)
    chunk(300, 300);
    const doodles = ofType("face-doodle") as FaceDoodleShape[];
    expect(doodles).toHaveLength(2);
    expect(doodles.every((doodle) => doodle.props.face === "s")).toBe(true);
    expect(ofType("draw")).toHaveLength(0);

    editor.undo();
    expect(ofType("face-doodle")).toHaveLength(0);
    expect(ofType("draw")).toHaveLength(0);
    editor.redo();
    expect(ofType("face-doodle")).toHaveLength(2);
    expect(ofType("draw")).toHaveLength(0);
  });

  test("a split stroke that started off any face stays drawn, though it ends on one", () => {
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    const pointing = vi.spyOn(editor.inputs, "getIsPointing");
    editor.markHistoryStoppingPoint("stroke");
    pointing.mockReturnValue(true);
    chunk(300, 300);
    pointing.mockReturnValue(false);
    chunk(50, 50);
    expect(ofType("draw")).toHaveLength(2);
    expect(ofType("face-doodle")).toHaveLength(0);
  });

  test("pieces of a stroke that are gone are forgotten", () => {
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    const pointing = vi.spyOn(editor.inputs, "getIsPointing");
    editor.markHistoryStoppingPoint("stroke");
    pointing.mockReturnValue(true);
    const gone = chunk(50, 50);
    // (an interrupted stroke: tldraw bails back to before it)
    editor.deleteShapes([gone]);
    pointing.mockReturnValue(false);
    const id = stroke(300, 300);
    expect(editor.getShape(id)?.type).toBe("draw");
    expect(ofType("face-doodle")).toHaveLength(0);
  });

  test("a stroke tldraw splits mid-draw isn't taken away from it", () => {
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    vi.spyOn(editor.inputs, "getIsPointing").mockReturnValue(true);
    const id = stroke(50, 50);
    expect(editor.getShape(id)?.type).toBe("draw");
  });

  test("a stroke from someone else stays theirs", () => {
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    const id = createShapeId();
    editor.store.mergeRemoteChanges(() => {
      editor.createShape({
        id,
        type: "draw",
        x: 50,
        y: 50,
        props: {
          isComplete: false,
          segments: compressLegacySegments([{ type: "free", points: [{ x: 0, y: 0, z: 0.5 }, { x: 9, y: 9, z: 0.5 }] }]),
        },
      });
    });
    // (finished in a change of its own, as it arrives)
    editor.store.mergeRemoteChanges(() => {
      editor.updateShape({ id, type: "draw", props: { isComplete: true } });
    });
    expect(editor.getShape(id)?.type).toBe("draw");
  });

  test("once let go, strokes stay draw shapes", () => {
    setLive({ s: M }, { s: { x: 0, y: 0, size: 100 } });
    stop();
    const id = stroke(50, 50);
    expect(editor.getShape(id)?.type).toBe("draw");
    stop = () => {};
  });
});

describe("wantedSessions", () => {
  const person = (key: string, session?: string): Person => ({
    key,
    id: key,
    name: key,
    colour: "",
    me: false,
    session,
  });
  const people = [person("a", "sa"), person("b", "sb"), person("c")];
  const doodle = (face: string) => ({ type: "face-doodle", props: { face } }) as FaceDoodleShape;
  const doodles = [doodle("sb"), doodle("sb"), doodle(""), doodle("gone")];

  test("with the pen out, every person's session", () => {
    expect(wantedSessions(doodles, "draw", people)).toEqual(["sa", "sb"]);
  });

  test("otherwise only the faces of live doodles", () => {
    expect(wantedSessions(doodles, "select", people)).toEqual(["gone", "sb"]);
  });
});

describe("doodlesBySession", () => {
  const doodle = (face: string, anchors: number[][], color = "red", version = 1) =>
    ({ type: "face-doodle", props: { face, anchors, color, size: "m", version } }) as unknown as FaceDoodleShape;
  const spots = { a: { x: 0, y: 0, size: 200 }, b: { x: 0, y: 0, size: 100 } };
  const colorOf = (color: string) => `#${color}`;
  const strokeWidthOf = () => 3.5;

  test("groups live doodles by their face's session", () => {
    const one = doodle("a", [[0, 0.2, 0.3]]);
    const two = doodle("a", [[1, 0.1, 0.1]]);
    const three = doodle("b", [[-1, 0, 1]], "blue");
    const result = doodlesBySession([one, two, three], spots, colorOf, strokeWidthOf);
    expect(Object.keys(result).sort()).toEqual(["a", "b"]);
    expect(result.a).toHaveLength(2);
    expect(result.b).toHaveLength(1);
  });

  test("leaves out stills' doodles and doodles of a face with no spot", () => {
    const result = doodlesBySession(
      [doodle("", [[0, 0, 0]]), doodle("gone", [[0, 0, 0]]), doodle("a", [[0, 0, 0]])],
      spots,
      colorOf,
      strokeWidthOf,
    );
    expect(Object.keys(result)).toEqual(["a"]);
    expect(result.a).toHaveLength(1);
  });

  test("width is the stroke width over the face's size; colour, anchors and version as stored", () => {
    const result = doodlesBySession([doodle("a", [[2, 0.5, 0.25]], "green", 1)], spots, colorOf, strokeWidthOf);
    expect(result.a).toEqual([{ version: 1, anchors: [[2, 0.5, 0.25]], color: "#green", width: 3.5 / 200 }]);
    expect(result.a[0].width).toBeCloseTo(0.0175);
  });
});

describe("liveDoodlesOnPage", () => {
  const addDoodle = (face: string, parentId: string) =>
    editor.createShape({
      type: "face-doodle",
      parentId: parentId as any,
      props: { version: 1, face, anchors: [[0, 0.5, 0.5]], color: "red", size: "m" },
    });

  test("is the current page's doodles only, and follows the current page", () => {
    const first = editor.getCurrentPageId();
    editor.createPage({ name: "second" });
    const second = editor.getPages().find((page) => page.id !== first)!.id;
    addDoodle("a", first);
    addDoodle("b", second);
    expect(liveDoodlesOnPage(editor).map((d) => d.props.face)).toEqual(["a"]);
    editor.setCurrentPage(second);
    expect(liveDoodlesOnPage(editor).map((d) => d.props.face)).toEqual(["b"]);
  });
});

describe("doodlesKey", () => {
  const entry = { version: 1, anchors: [[0, 0.1234567890123, 0.5]], color: "#f00", width: 0.0175 };

  test("is the JSON of what it's given", () => {
    const bySession = { a: [entry, { ...entry, anchors: [[1, 0, 0]] }], b: [] };
    expect(doodlesKey(bySession)).toBe(JSON.stringify(bySession));
    expect(doodlesKey({})).toBe("{}");
  });

  test("writes a doodle's anchors out once, however often it's asked", () => {
    const fresh = { ...entry, anchors: [[0, 0.3, 0.7]] };
    const spy = vi.spyOn(JSON, "stringify");
    doodlesKey({ a: [fresh] });
    const calls = () => spy.mock.calls.filter(([value]) => value === fresh.anchors).length;
    expect(calls()).toBe(1);
    doodlesKey({ a: [{ ...fresh, width: 0.02 }] });
    expect(calls()).toBe(1);
  });
});
