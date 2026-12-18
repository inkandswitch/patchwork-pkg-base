import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Editor, createShapeId, createTLStore, defaultShapeUtils, type TLShapeId } from "@tldraw/tldraw";
import { CANONICAL } from "./canonical.test-fixture";
import { anchorOf, DOODLE_VERSION } from "./anchor";
import { setLive } from "./live";
import { FaceDoodleShapeUtil, type FaceDoodleShape } from "./FaceDoodleShape";
import { CallStillShapeUtil, type CallStillShape } from "./CallStillShape";
import { buriedUnder, keepFace, mine, orphans, reclaim, reclaimable, type Left } from "./leaving";
import type { Person } from "../call-faces";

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

afterEach(() => {
  vi.restoreAllMocks();
  editor.dispose();
});

// A repo that only makes files
function fakeRepo() {
  let n = 0;
  return {
    create2: vi.fn(async (_doc: unknown) => ({ url: `automerge:file${++n}` })),
  } as any;
}

const doodle = (face: string) => {
  const id = createShapeId();
  editor.createShape({
    id,
    type: "face-doodle",
    props: { version: DOODLE_VERSION, face, anchors: [M[234], M[1], M[454]].map((p) => anchorOf(p, M)) },
  });
  return id;
};

const left = (over: Partial<Left> = {}): Left => ({
  key: "k",
  session: "s",
  contact: "automerge:ada",
  name: "Ada",
  colour: "#c33",
  avatar: null,
  spot: { x: 10, y: 20, size: 100 },
  picture: null,
  points: M.map((p) => ({ x: p.x, y: p.y, z: 0 })),
  leftAt: 1000,
  ...over,
});

const ofType = <T>(type: string) => editor.getCurrentPageShapes().filter((shape) => shape.type === type) as T[];
const stillId = (session: string) => createShapeId("call-still:" + session);

describe("keepFace", () => {
  test("keepFace makes one still at the spot, with the face's doodles on it", async () => {
    const a = doodle("s");
    const b = doodle("s");
    const t = doodle("t");
    await keepFace(editor, fakeRepo(), left());

    const stills = ofType<CallStillShape>("call-still");
    expect(stills).toHaveLength(1);
    const [still] = stills;
    expect(still.id).toBe(stillId("s"));
    expect(still.x).toBe(10);
    expect(still.y).toBe(20);
    expect(still.props).toMatchObject({
      size: 100,
      name: "Ada",
      colour: "#c33",
      contact: "automerge:ada",
      leave: "s",
      leftAt: 1000,
    });
    expect(still.props.points).toEqual(M.map((p) => [p.x, p.y]));

    for (const id of [a, b]) {
      const shape = editor.getShape(id) as FaceDoodleShape;
      expect(shape.parentId).toBe(still.id);
      expect(shape.props.face).toBe("");
      expect(shape.x).toBe(0);
      expect(shape.y).toBe(0);
    }
    const other = editor.getShape(t) as FaceDoodleShape;
    expect(other.parentId).toBe(editor.getCurrentPageId());
    expect(other.props.face).toBe("t");
  });

  test("keepFace twice for one leaving is one still", async () => {
    doodle("s");
    const repo = fakeRepo();
    await keepFace(editor, repo, left());
    await keepFace(editor, repo, left());
    expect(ofType("call-still")).toHaveLength(1);
    expect(editor.getSortedChildIdsForParent(stillId("s"))).toHaveLength(1);
  });

  test("a leaving with no picture makes a still with no image", async () => {
    const repo = fakeRepo();
    await expect(keepFace(editor, repo, left({ picture: null, avatar: null }))).resolves.toBeUndefined();
    const still = editor.getShape(stillId("s")) as CallStillShape;
    expect(still.props.assetId).toBeNull();
    expect(repo.create2).not.toHaveBeenCalled();
    expect(editor.getAssets()).toHaveLength(0);
  });

  test("a picture is faded and saved as a file, and the still shows it", async () => {
    const repo = fakeRepo();
    const faded = new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
    const fade = vi.fn(async (_source: Blob) => faded);
    const picture = new Blob([new Uint8Array([9])], { type: "image/png" });
    await keepFace(editor, repo, left({ picture }), { fade });

    expect(fade).toHaveBeenCalledWith(picture);
    expect(repo.create2).toHaveBeenCalledTimes(1);
    const file = repo.create2.mock.calls[0][0];
    expect(file).toMatchObject({ extension: "png", mimeType: "image/png" });
    expect(file.name).toMatch(/^Ada left .+\.png$/);
    expect([...file.content]).toEqual([1, 2, 3]);

    const still = editor.getShape(stillId("s")) as CallStillShape;
    expect(still.props.assetId).not.toBeNull();
    const asset = editor.getAsset(still.props.assetId!)!;
    expect(asset.type).toBe("image");
    expect(asset.props).toMatchObject({ w: 512, h: 512, mimeType: "image/png" });
    expect((asset.props as { src: string }).src).toContain(encodeURIComponent("automerge:file1"));
  });

  test("with no picture, their avatar is fetched and faded", async () => {
    const avatar = new Blob([new Uint8Array([7])], { type: "image/png" });
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(avatar));
    const fade = vi.fn(async (_source: Blob) => new Blob([new Uint8Array([1])], { type: "image/png" }));
    await keepFace(editor, fakeRepo(), left({ avatar: "automerge:face" }), { fade });
    expect(String(fetch.mock.calls[0][0])).toContain(encodeURIComponent("automerge:face"));
    expect(fade).toHaveBeenCalledTimes(1);
    expect((editor.getShape(stillId("s")) as CallStillShape).props.assetId).not.toBeNull();
  });

  test("a picture that can't be faded saves no image", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(new Blob([new Uint8Array([7])])));
    const repo = fakeRepo();
    const fade = vi.fn(async () => {
      throw new Error("tainted");
    });
    await keepFace(editor, repo, left({ avatar: "https://elsewhere.example/a.png" }), { fade });
    const still = editor.getShape(stillId("s")) as CallStillShape;
    expect(still.props.assetId).toBeNull();
    expect(repo.create2).not.toHaveBeenCalled();
  });
});

describe("keepFace, with no face found in the picture", () => {
  test("the still has the last points the face was seen with", async () => {
    const seen = M.map((p) => ({ x: p.x + 0.01, y: p.y, z: 0 }));
    setLive({ s: seen }, { s: { x: 10, y: 20, size: 100 } });
    // (turned away just as they left: lost from the live points, and the picture)
    setLive({ s: null }, { s: { x: 10, y: 20, size: 100 } });
    await keepFace(editor, fakeRepo(), left({ points: null }));
    const still = editor.getShape(stillId("s")) as CallStillShape;
    expect(still.props.points).toEqual(seen.map((p) => [p.x, p.y]));
  });

  test("the picture's own points come first", async () => {
    setLive({ s: M.map((p) => ({ x: p.x + 0.01, y: p.y, z: 0 })) }, {});
    await keepFace(editor, fakeRepo(), left());
    const still = editor.getShape(stillId("s")) as CallStillShape;
    expect(still.props.points).toEqual(M.map((p) => [p.x, p.y]));
  });

  test("never seen, it has none", async () => {
    await keepFace(editor, fakeRepo(), left({ session: "never", points: null }));
    const still = editor.getShape(stillId("never")) as CallStillShape;
    expect(still.props.points).toBeNull();
  });
});

describe("keepFace, while the picture's made", () => {
  const picture = new Blob([new Uint8Array([9])], { type: "image/png" });

  test("the still is kept (onKept) before the picture's done", () => {
    const repo = fakeRepo();
    const onKept = vi.fn(() => {
      expect(editor.getShape(stillId("s"))).toBeDefined();
    });
    // a picture that never comes
    const fade = vi.fn(() => new Promise<Blob>(() => {}));
    void keepFace(editor, repo, left({ picture }), { fade, onKept });
    expect(onKept).toHaveBeenCalledTimes(1);
    expect(repo.create2).not.toHaveBeenCalled();
  });

  test("a still taken back while its picture's made saves no file", async () => {
    const repo = fakeRepo();
    const fade = vi.fn(async () => {
      editor.deleteShape(stillId("s"));
      return new Blob([new Uint8Array([1])], { type: "image/png" });
    });
    await keepFace(editor, repo, left({ picture }), { fade });
    expect(repo.create2).not.toHaveBeenCalled();
    expect(editor.getAssets()).toHaveLength(0);
  });

  test("a second keeping doesn't put back a still that's been moved or sized", async () => {
    const repo = fakeRepo();
    await keepFace(editor, repo, left());
    editor.updateShape({ id: stillId("s"), type: "call-still", x: 300, y: 400, props: { size: 250 } });
    await keepFace(editor, repo, left({ points: null, name: "Ada L" }));
    const still = editor.getShape(stillId("s")) as CallStillShape;
    expect(still.x).toBe(300);
    expect(still.y).toBe(400);
    expect(still.props.size).toBe(250);
    expect(still.props.name).toBe("Ada L");
    // (no points this time: the first's are kept)
    expect(still.props.points).toEqual(M.map((p) => [p.x, p.y]));
  });
});

describe("reclaimable", () => {
  const still = (contact: string, leftAt: number, session = "s") =>
    ({ id: stillId(session), props: { contact, leftAt } }) as CallStillShape;

  test("reclaims across a small clock skew", () => {
    const stills = [still("automerge:ada", 1000)];
    expect(reclaimable(stills, "automerge:ada", 7000)).toBe(stills[0]);
    expect(reclaimable(stills, "automerge:ada", 12_001)).toBeNull();
    // the returner's clock 3s behind the keeper's
    expect(reclaimable(stills, "automerge:ada", -2000)).toBe(stills[0]);
  });

  test("the newest of their stills, and only theirs", () => {
    const old = still("automerge:ada", 1000, "a");
    const newer = still("automerge:ada", 3000, "b");
    const someoneElse = still("automerge:bea", 4000, "c");
    expect(reclaimable([old, newer, someoneElse], "automerge:ada", 5000)).toBe(newer);
  });

  test("no contact, nothing to reclaim", () => {
    const stills = [still("", 1000)];
    expect(reclaimable(stills, "", 2000)).toBeNull();
    expect(reclaimable(stills, null, 2000)).toBeNull();
  });
});

describe("mine", () => {
  // (a still of a leaving of your session now: someone kept you while you
  // were away, but you never left the call)
  const still = (leave: string, leftAt: number) =>
    ({ id: stillId(leave), props: { contact: "automerge:ada", leave, leftAt } }) as CallStillShape;

  test("the still of my session now, however old", () => {
    const old = still("now", 0);
    expect(mine([still("before", 0), old], "now")).toBe(old);
  });

  test("a still of an earlier session of mine isn't", () => {
    expect(mine([still("before", Date.now())], "now")).toBeNull();
  });

  test("no session, none", () => {
    expect(mine([still("", 0)], "")).toBeNull();
    expect(mine([still("now", 0)], undefined)).toBeNull();
  });
});

describe("buriedUnder", () => {
  const still = (contact: string, leftAt: number, x = 100, y = 100, size = 100) =>
    ({ id: stillId(contact + leftAt), x, y, props: { contact, leftAt, size } }) as CallStillShape;
  const mySpot = { x: 110, y: 90, size: 120 };

  test("a still of mine at my spot, a minute old, buries me", () => {
    const mine = still("automerge:ada", 0);
    expect(buriedUnder([mine], "automerge:ada", mySpot, 60_000)).toBe(mine);
  });

  test("a still of mine 5 s old is for taking back, not burying", () => {
    expect(buriedUnder([still("automerge:ada", 0)], "automerge:ada", mySpot, 5000)).toBeNull();
  });

  test("someone else's still at my spot doesn't bury me", () => {
    expect(buriedUnder([still("automerge:bea", 0)], "automerge:ada", mySpot, 60_000)).toBeNull();
  });

  test("my still elsewhere doesn't bury me", () => {
    expect(buriedUnder([still("automerge:ada", 0, 1000, 1000)], "automerge:ada", mySpot, 60_000)).toBeNull();
    // (the squares' corners touch, the circles don't)
    expect(buriedUnder([still("automerge:ada", 0, 0, 0)], "automerge:ada", { x: 95, y: 95, size: 100 }, 60_000)).toBeNull();
  });

  test("no contact, nothing buries", () => {
    expect(buriedUnder([still("", 0)], "", mySpot, 60_000)).toBeNull();
  });
});

describe("reclaim", () => {
  test("reclaim puts the doodles back on the live face and the still goes", async () => {
    const a = doodle("s");
    const b = doodle("s");
    await keepFace(editor, fakeRepo(), left());
    const still = editor.getShape(stillId("s")) as CallStillShape;

    const spot = reclaim(editor, still, "s2");
    expect(spot).toEqual({ x: 10, y: 20, size: 100 });
    expect(editor.getShape(still.id)).toBeUndefined();
    for (const id of [a, b]) {
      const shape = editor.getShape(id) as FaceDoodleShape;
      expect(shape).toBeDefined();
      expect(shape.parentId).toBe(editor.getCurrentPageId());
      expect(shape.props.face).toBe("s2");
      expect(shape.x).toBe(0);
      expect(shape.y).toBe(0);
    }
  });
});

describe("orphans", () => {
  const doodleOf = (id: string, face: string) =>
    ({ id: `shape:${id}` as TLShapeId, type: "face-doodle", props: { face } }) as FaceDoodleShape;
  const person = (session: string) => ({ key: session, id: session, name: "", colour: "", me: false, session }) as Person;

  test("orphans after 15 s, not before", () => {
    const doodles = [doodleOf("a", "gone"), doodleOf("b", "here"), doodleOf("c", "")];
    const missing = new Map<string, number>();
    const seen = new Set<string>();
    expect(orphans(doodles, [person("here"), person("gone")], missing, seen, -5000)).toEqual([]);
    const people = [person("here")];
    expect(orphans(doodles, people, missing, seen, 0)).toEqual([]);
    expect(missing.get("gone")).toBe(0);
    expect(orphans(doodles, people, missing, seen, 15_000)).toEqual([]);
    expect(orphans(doodles, people, missing, seen, 15_001)).toEqual(["shape:a"]);
  });

  test("a face back in the call is no orphan", () => {
    const doodles = [doodleOf("a", "s")];
    const missing = new Map<string, number>();
    const seen = new Set(["s"]);
    const others = [person("t")];
    expect(orphans(doodles, others, missing, seen, 0)).toEqual([]);
    expect(orphans(doodles, [...others, person("s")], missing, seen, 10_000)).toEqual([]);
    expect(missing.has("s")).toBe(false);
    // and gone again, the wait starts over
    expect(orphans(doodles, others, missing, seen, 20_000)).toEqual([]);
    expect(orphans(doodles, others, missing, seen, 30_000)).toEqual([]);
    expect(orphans(doodles, others, missing, seen, 35_001)).toEqual(["shape:a"]);
  });

  test("a face never seen in this call is never an orphan (it's someone else's call's)", () => {
    const doodles = [doodleOf("a", "theirs")];
    const missing = new Map<string, number>();
    const seen = new Set<string>();
    for (const now of [0, 15_001, 60_000, 600_000]) {
      expect(orphans(doodles, [person("me")], missing, seen, now)).toEqual([]);
    }
    expect(missing.has("theirs")).toBe(false);
  });

  test("alone in the call, nobody's an orphan: it's likelier you've lost them", () => {
    const doodles = [doodleOf("a", "s")];
    const missing = new Map<string, number>();
    const seen = new Set(["s"]);
    const me = { ...person("me"), me: true };
    expect(orphans(doodles, [me], missing, seen, 0)).toEqual([]);
    expect(orphans(doodles, [me], missing, seen, 60_000)).toEqual([]);
    expect(missing.size).toBe(0);
    // someone else heard, the wait starts then
    expect(orphans(doodles, [me, person("t")], missing, seen, 70_000)).toEqual([]);
    expect(orphans(doodles, [me, person("t")], missing, seen, 85_001)).toEqual(["shape:a"]);
  });

  test("whoever's in the call is seen, kept up in place", () => {
    const seen = new Set<string>();
    orphans([], [person("a"), person("b")], new Map(), seen, 0);
    expect([...seen].sort()).toEqual(["a", "b"]);
  });
});
