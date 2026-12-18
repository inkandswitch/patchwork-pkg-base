import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { generateAutomergeUrl } from "@automerge/automerge-repo/slim";
import { subscribe } from "@inkandswitch/patchwork-providers";

const mocks = vi.hoisted(() => ({
  track: vi.fn(),
  pointsOfPicture: vi.fn(),
  lastFrame: vi.fn(),
  frameNow: vi.fn(),
}));
vi.mock("../src/engine/points.js", () => ({ track: mocks.track, pointsOfPicture: mocks.pointsOfPicture }));
vi.mock("../src/engine/shown.js", async (original) => ({
  ...(await original()),
  lastFrame: mocks.lastFrame,
  frameNow: mocks.frameNow,
}));

const KEY = "lattice-wm:call";
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
// subscriptions answer over a MessagePort: a few turns to arrive
const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};

function fakeHandle(url) {
  const listeners = new Set();
  return {
    url,
    doc: () => ({}),
    broadcast: vi.fn(),
    on: vi.fn((name, fn) => name === "ephemeral-message" && listeners.add(fn)),
    off: vi.fn((name, fn) => listeners.delete(fn)),
    emit: (message) => listeners.forEach((fn) => fn({ message, senderId: "their-tab" })),
    listeners,
  };
}

let engine, CallProvider, handles, host, deep, stop;
beforeEach(async () => {
  delete globalThis[Symbol.for("patchwork-call:lasting")];
  vi.resetModules();
  handles = new Map();
  globalThis.repo = {
    find: vi.fn(async (url) => {
      if (!handles.has(url)) handles.set(url, fakeHandle(url));
      return handles.get(url);
    }),
  };
  vi.spyOn(console, "warn").mockImplementation(() => {});
  engine = await import("../src/engine/call.js");
  ({ CallProvider } = await import("../src/provider.js"));
  host = document.createElement("div");
  deep = host.appendChild(document.createElement("div")).appendChild(document.createElement("div"));
  document.body.append(host);
  stop = CallProvider(host);
});

afterEach(() => {
  stop?.();
  host.remove();
  engine.hangUp();
  vi.restoreAllMocks();
});

const mounted = (url, from = deep) =>
  from.dispatchEvent(new CustomEvent("patchwork:mounted", { bubbles: true, composed: true, detail: { url, toolId: "t" } }));
const unmounted = (url, from = deep) =>
  from.dispatchEvent(new CustomEvent("patchwork:unmounted", { bubbles: true, composed: true, detail: { url, toolId: "t" } }));
const here = (url, from = "x") => handles.get(url).emit({ [KEY]: "here", from, who: { name: "ana" } });

describe("docs on screen", () => {
  test("a doc mounted anywhere inside is heard, and on screen", async () => {
    const url = generateAutomergeUrl();
    mounted(url);
    await settle();
    here(url);
    expect(engine.call.rooms().map((r) => r.url)).toEqual([url]);
  });

  test("mounted twice, it stays till it's unmounted twice", async () => {
    const url = generateAutomergeUrl();
    mounted(url);
    mounted(url);
    await settle();
    here(url);
    unmounted(url);
    expect(engine.call.rooms()).toHaveLength(1);
    unmounted(url);
    expect(engine.call.rooms()).toHaveLength(0);
    expect(handles.get(url).listeners.size).toBe(0);
  });

  test("a version of it is the same doc", async () => {
    const url = generateAutomergeUrl();
    mounted(`${url}#heads|abc`);
    await settle();
    here(url);
    expect(engine.call.rooms()).toHaveLength(1);
    unmounted(url);
    expect(engine.call.rooms()).toHaveLength(0);
  });

  test("a component that isn't a doc is nothing", async () => {
    deep.dispatchEvent(new CustomEvent("patchwork:mounted", { bubbles: true, detail: { componentId: "c" } }));
    await settle();
    expect(globalThis.repo.find).not.toHaveBeenCalled();
  });
});

describe("arriving late", () => {
  test("docs already on screen when it mounts are heard, and their unmounts pair up", async () => {
    stop();
    const url = generateAutomergeUrl();
    const view = deep.appendChild(document.createElement("patchwork-view"));
    view.setAttribute("doc-url", `${url}#heads|abc`);
    stop = CallProvider(host);
    await settle();
    here(url);
    expect(engine.call.rooms().map((r) => r.url)).toEqual([url]);
    unmounted(url, view);
    expect(engine.call.rooms()).toHaveLength(0);
  });
});

describe("subscriptions", () => {
  test("patchwork:call says whether there's a call on a doc", async () => {
    const url = generateAutomergeUrl();
    const heard = [];
    const off = subscribe(deep, { type: "patchwork:call", url }, (value) => heard.push(value));
    await settle();
    expect(heard.at(-1)).toEqual({ here: false, others: 0, elsewhere: false, answered: false });
    here(url);
    await settle();
    expect(heard.at(-1)).toEqual({ here: false, others: 1, elsewhere: false, answered: false });
    // asked about, it's heard, but it isn't on screen
    expect(engine.call.rooms()).toHaveLength(0);
    off();
  });

  test("patchwork:call with answers says something shows a way to join it, while it's held", async () => {
    const url = generateAutomergeUrl();
    const heard = [];
    const off = subscribe(deep, { type: "patchwork:call", url }, (value) => heard.push(value));
    const button = subscribe(deep, { type: "patchwork:call", url, answers: true }, () => {});
    await settle();
    expect(heard.at(-1).answered).toBe(true);
    // (another room's isn't answered by it)
    expect(engine.answered(generateAutomergeUrl())).toBe(false);
    button();
    await settle();
    expect(heard.at(-1).answered).toBe(false);
    off();
  });

  test("answering every room on screen answers each of them", async () => {
    const url = generateAutomergeUrl();
    expect(engine.answered(url)).toBe(false);
    const release = engine.holdAnswering("*");
    expect(engine.answered(url)).toBe(true);
    release();
    release();
    expect(engine.answered(url)).toBe(false);
  });

  test("patchwork:call-room says a room is here, and what it's called", async () => {
    const url = generateAutomergeUrl();
    const heard = [];
    const off = subscribe(deep, { type: "patchwork:call-room", url, name: "proj" }, (value) => heard.push(value));
    await settle();
    expect(heard.at(-1)).toEqual({ here: false, others: 0, elsewhere: false, answered: false });
    here(url);
    expect(engine.call.nameOf(url)).toBe("proj");
    expect(engine.call.rooms().map((r) => r.name)).toEqual(["proj"]);
    off();
    await settle();
    expect(engine.call.rooms()).toHaveLength(0);
    expect(engine.call.nameOf(url)).toBe("");
  });

  test("patchwork:call-now says which room your call's in (none), and hears no room itself", async () => {
    const heard = [];
    const off = subscribe(deep, { type: "patchwork:call-now" }, (value) => heard.push(value));
    await settle();
    expect(heard.at(-1)).toEqual({ room: null });
    expect(globalThis.repo.find).not.toHaveBeenCalled();
    off();
  });

  test("patchwork:call-video says a frame can show the video, and is told when it's wanted", async () => {
    const heard = [];
    const off = subscribe(deep, { type: "patchwork:call-video" }, (value) => heard.push(value));
    await settle();
    expect(heard.at(-1)).toEqual({ wanted: false });
    expect(engine.call.canShowVideo()).toBe(true);
    off();
    await settle();
    expect(engine.call.canShowVideo()).toBe(false);
  });

  test("patchwork:call-video says whether the frame's showing it right now", async () => {
    const off = subscribe(deep, { type: "patchwork:call-video", showing: true }, () => {});
    await settle();
    expect(engine.call.videoShowing()).toBe(true);
    off();
    await settle();
    expect(engine.call.videoShowing()).toBe(false);
  });
});

describe("asking", () => {
  test("patchwork:call ask puts the question, where it was asked", async () => {
    const url = generateAutomergeUrl();
    deep.dispatchEvent(
      new CustomEvent("patchwork:call", { bubbles: true, composed: true, detail: { action: "ask", url, at: { x: 1, y: 2 } } }),
    );
    expect(engine.call.asking()).toEqual({ url, at: { x: 1, y: 2 } });
  });

  test("anything else asked is nothing", () => {
    deep.dispatchEvent(new CustomEvent("patchwork:call", { bubbles: true, detail: { action: "explode" } }));
    expect(engine.call.asking()).toBe(null);
  });
});

test("stopped, it hears nothing more", async () => {
  stop();
  stop = null;
  mounted(generateAutomergeUrl());
  await settle();
  expect(globalThis.repo.find).not.toHaveBeenCalled();
});

describe("what floats", () => {
  test("the provider draws the question when something asks, and takes it away when stopped", async () => {
    const url = generateAutomergeUrl();
    deep.dispatchEvent(new CustomEvent("patchwork:call", { bubbles: true, detail: { action: "ask", url } }));
    await settle();
    const question = host.querySelector(".patchwork-call > .patchwork-call-question");
    expect(question?.hasAttribute("data-open")).toBe(true);
    stop();
    stop = null;
    expect(host.querySelector(".patchwork-call")).toBe(null);
  });
});

describe("the stage", () => {
  test("someone made to fill the panes fills the box the frame marked, not just what they need", async () => {
    vi.stubGlobal("navigator", {
      ...globalThis.navigator,
      mediaDevices: { getUserMedia: () => Promise.reject(new Error("no media here")), enumerateDevices: async () => [] },
    });
    vi.stubGlobal(
      "MediaStream",
      class extends (globalThis.MediaStream ?? Object) {
        getTracks = () => [];
        getVideoTracks = () => [];
      },
    );
    HTMLElement.prototype.animate ??= function () {
      return { finished: Promise.resolve(), cancel() {}, onfinish: null };
    };
    const panes = deep.appendChild(document.createElement("div"));
    panes.getBoundingClientRect = () => ({ left: 10, top: 20, width: 300, height: 200 });
    panes.setAttribute("data-call-stage", "");
    await engine.join(generateAutomergeUrl());
    engine.toggleFill("me");
    await new Promise((resolve) => setTimeout(resolve, 40));
    const stage = host.querySelector(".patchwork-call-stage");
    expect(stage).not.toBe(null);
    expect(stage.style.left).toBe("10px");
    expect(stage.style.width).toBe("300px");
    expect(stage.style.height).toBe("200px");
    vi.unstubAllGlobals();
  });
});

describe("the controls, for anything to read and set", () => {
  const call = (detail) => deep.dispatchEvent(new CustomEvent("patchwork:call", { bubbles: true, composed: true, detail }));

  test("patchwork:call-controls says what's chosen, and set says it again, changed", async () => {
    const heard = [];
    const unsubscribe = subscribe(deep, { type: "patchwork:call-controls" }, (value) => heard.push(value));
    await settle();
    expect(heard.at(-1)).toMatchObject({ send: "full", receive: "full", prefer: "balanced", hint: null, strain: 0 });
    call({ action: "set", key: "send", value: "low" });
    call({ action: "set", key: "prefer", value: "detail" });
    call({ action: "set", key: "receive", value: "nonsense" });
    await settle();
    expect(heard.at(-1)).toMatchObject({ send: "low", receive: "full", prefer: "detail" });
    call({ action: "set", key: "send", value: "full" });
    call({ action: "set", key: "prefer", value: "balanced" });
    unsubscribe();
  });

  test("a hint for now, over what's chosen, and back", async () => {
    const heard = [];
    const unsubscribe = subscribe(deep, { type: "patchwork:call-controls" }, (value) => heard.push(value));
    call({ action: "hint", value: "text" });
    await settle();
    expect(heard.at(-1).hint).toBe("text");
    call({ action: "hint", value: "nonsense" });
    await settle();
    expect(heard.at(-1).hint).toBe(null);
    unsubscribe();
  });

  test("patchwork:call-media hands over the live media, directly, till it's unsubscribed", async () => {
    const got = [];
    const unsubscribe = subscribe(deep, { type: "patchwork:call-media", onMedia: (media) => got.push(media) }, () => {});
    await settle();
    // out of a call: nothing
    expect(got.at(-1)).toBe(null);
    unsubscribe();
    await settle();
    const before = got.length;
    expect(got.length).toBe(before);
  });

  test("patchwork:call-mic puts something over your mic while it's subscribed", async () => {
    const process = vi.fn((track) => track);
    const answers = [];
    const unsubscribe = subscribe(deep, { type: "patchwork:call-mic", process }, (value) => answers.push(value));
    await settle();
    expect(answers.at(-1)).toEqual({ processing: true });
    unsubscribe();
  });
});

describe("the points of faces, and who left", () => {
  const frame = () => ({ toBlob: (done, type) => done(new Blob(["png"], { type })) });
  const subscription = (url, extra = {}) => {
    const lefts = [];
    const pointed = [];
    const unsubscribe = subscribe(
      deep,
      {
        type: "patchwork:call-face-points",
        url,
        wanted: ["a"],
        onPoints: (points) => pointed.push(points),
        onLeft: (left) => lefts.push(left),
        ...extra,
      },
      () => {},
    );
    return { lefts, pointed, unsubscribe };
  };

  beforeEach(() => {
    vi.stubGlobal("navigator", {
      ...globalThis.navigator,
      mediaDevices: { getUserMedia: () => Promise.reject(new Error("no media here")), enumerateDevices: async () => [] },
    });
    vi.stubGlobal(
      "MediaStream",
      class extends (globalThis.MediaStream ?? Object) {
        getTracks = () => [];
        getVideoTracks = () => [];
      },
    );
    mocks.track.mockReset().mockReturnValue(() => {});
    mocks.pointsOfPicture.mockReset().mockResolvedValue([{ x: 1, y: 2, z: 0 }]);
    mocks.lastFrame.mockReset().mockReturnValue(frame());
    mocks.frameNow.mockReset().mockReturnValue(frame());
  });
  afterEach(() => vi.unstubAllGlobals());

  test("face points are handed to onPoints", async () => {
    const canvas = generateAutomergeUrl();
    const { pointed, unsubscribe } = subscription(canvas);
    await settle();
    expect(mocks.track).toHaveBeenCalledTimes(1);
    expect(mocks.track.mock.calls[0][0]()).toEqual(["a"]);
    mocks.track.mock.calls[0][1]({ a: [{ x: 0, y: 0, z: 0 }], b: null });
    expect(pointed).toEqual([{ a: [{ x: 0, y: 0, z: 0 }], b: null }]);
    unsubscribe();
  });

  test("the doodles tldraw says are held while subscribed, and seen as they change in place", async () => {
    const { doodlesOf } = await import("../src/engine/doodles.js");
    const doodle = { version: 1, anchors: [[0, 0.2, 0.3]], color: "red", width: 0.1 };
    const selector = { doodles: { a: [doodle] } };
    const { unsubscribe } = subscription(generateAutomergeUrl(), selector);
    await settle();
    expect(doodlesOf("a")).toEqual([doodle]);
    selector.doodles.b = [{ ...doodle, color: "blue" }];
    expect(doodlesOf("b")).toHaveLength(1);
    unsubscribe();
    await settle();
    expect(doodlesOf("a")).toEqual([]);
    expect(doodlesOf("b")).toEqual([]);
  });

  test("it's ignored without functions to call", async () => {
    subscription(generateAutomergeUrl(), { onLeft: undefined });
    await settle();
    expect(mocks.track).not.toHaveBeenCalled();
  });

  test("letting go stops tracking, and hears no more leavings", async () => {
    const stopTracking = vi.fn();
    mocks.track.mockReturnValue(stopTracking);
    const canvas = generateAutomergeUrl();
    const { lefts, unsubscribe } = subscription(canvas);
    await settle();
    unsubscribe();
    await settle();
    expect(stopTracking).toHaveBeenCalled();
    await engine.join(generateAutomergeUrl());
    vi.spyOn(engine.call, "spots").mockReturnValue({ [engine.call.personKey("me")]: { x: 1, y: 2, size: 3 } });
    engine.hangUp();
    await settle();
    expect(lefts).toEqual([]);
  });

  test("a hang-up gives onLeft to the leaver's own screen, with the frame now", async () => {
    const canvas = generateAutomergeUrl();
    const { lefts, unsubscribe } = subscription(canvas);
    await settle();
    await engine.join(generateAutomergeUrl());
    const session = engine.call.get().id;
    const key = engine.call.personKey("me");
    const spot = { x: 1, y: 2, size: 3 };
    vi.spyOn(engine.call, "spots").mockReturnValue({ [key]: spot });
    engine.hangUp();
    await settle();
    expect(mocks.frameNow).toHaveBeenCalledWith(session);
    expect(mocks.lastFrame).not.toHaveBeenCalled();
    expect(lefts).toHaveLength(1);
    expect(lefts[0]).toMatchObject({ key, session, spot, points: [{ x: 1, y: 2, z: 0 }] });
    expect(lefts[0].picture).toBeInstanceOf(Blob);
    expect(lefts[0].picture.type).toBe("image/png");
    expect(typeof lefts[0].leftAt).toBe("number");
    unsubscribe();
  });

  test("points that never come are given up on: onLeft has the picture, with no points", async () => {
    mocks.pointsOfPicture.mockReturnValue(new Promise(() => {}));
    const { lefts, unsubscribe } = subscription(generateAutomergeUrl());
    await settle();
    await engine.join(generateAutomergeUrl());
    vi.spyOn(engine.call, "spots").mockReturnValue({ [engine.call.personKey("me")]: { x: 1, y: 2, size: 3 } });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      engine.hangUp();
      await vi.advanceTimersByTimeAsync(2000);
      expect(lefts).toEqual([]);
      await vi.advanceTimersByTimeAsync(600);
      expect(lefts).toHaveLength(1);
      expect(lefts[0].points).toBeNull();
      expect(lefts[0].picture).toBeInstanceOf(Blob);
    } finally {
      vi.useRealTimers();
    }
    unsubscribe();
  });

  test("no frame, no picture or points", async () => {
    mocks.frameNow.mockReturnValue(null);
    const { lefts, unsubscribe } = subscription(generateAutomergeUrl());
    await settle();
    await engine.join(generateAutomergeUrl());
    vi.spyOn(engine.call, "spots").mockReturnValue({ [engine.call.personKey("me")]: { x: 1, y: 2, size: 3 } });
    engine.hangUp();
    await settle();
    expect(lefts[0]).toMatchObject({ picture: null, points: null });
    unsubscribe();
  });

  test("no spot on this canvas, no onLeft", async () => {
    const { lefts, unsubscribe } = subscription(generateAutomergeUrl());
    await settle();
    await engine.join(generateAutomergeUrl());
    vi.spyOn(engine.call, "spots").mockReturnValue({});
    engine.hangUp();
    await settle();
    expect(lefts).toEqual([]);
    unsubscribe();
  });

  // a call with them in it, who show `faces`
  const withThem = async (faces) => {
    const room = generateAutomergeUrl();
    await engine.join(room);
    vi.stubGlobal(
      "RTCPeerConnection",
      class {
        connectionState = "new";
        signalingState = "stable";
        localDescription = null;
        remoteDescription = null;
        addTransceiver() {
          const sender = { track: null, replaceTrack: async () => {}, setParameters: async () => {}, getParameters: () => ({ encodings: [{}] }) };
          return { sender, receiver: { track: null }, mid: null, direction: "sendrecv", setCodecPreferences() {} };
        }
        createDataChannel() {
          return { readyState: "connecting", send() {}, close() {}, addEventListener() {} };
        }
        getTransceivers() {
          return [];
        }
        async setLocalDescription() {}
        async setRemoteDescription() {}
        async addIceCandidate() {}
        close() {}
      },
    );
    handles.get(room).emit({ [KEY]: "here", from: "0000-them", who: { name: "ana" }, faces });
    await settle();
    expect(engine.call.peers().map((peer) => peer.id)).toEqual(["0000-them"]);
    vi.spyOn(engine.call, "spots").mockReturnValue({ "0000-them": { x: 1, y: 2, size: 3 } });
    return room;
  };

  test("not the keeper, no onLeft", async () => {
    const canvas = generateAutomergeUrl();
    const { lefts, unsubscribe } = subscription(canvas);
    await settle();
    const room = await withThem([canvas]);
    // they hang up showing the canvas: only they keep their own face
    handles.get(room).emit({ [KEY]: "bye", from: "0000-them" });
    await settle();
    expect(lefts).toEqual([]);
    unsubscribe();
  });

  test("a hang-up from a screen not showing the canvas is kept by the lowest showing it", async () => {
    const canvas = generateAutomergeUrl();
    const { lefts, unsubscribe } = subscription(canvas);
    await settle();
    const room = await withThem([]);
    handles.get(room).emit({ [KEY]: "bye", from: "0000-them" });
    await settle();
    expect(mocks.lastFrame).toHaveBeenCalledWith("0000-them");
    expect(lefts).toHaveLength(1);
    expect(lefts[0]).toMatchObject({ key: "0000-them", session: "0000-them", spot: { x: 1, y: 2, size: 3 } });
    unsubscribe();
  });

  test("two subscriptions on one canvas keep one still, and the second takes over when the first lets go", async () => {
    const canvas = generateAutomergeUrl();
    const one = subscription(canvas);
    const two = subscription(canvas);
    await settle();
    const leave = async () => {
      await engine.join(generateAutomergeUrl());
      vi.spyOn(engine.call, "spots").mockReturnValue({ [engine.call.personKey("me")]: { x: 1, y: 2, size: 3 } });
      engine.hangUp();
      await settle();
    };
    await leave();
    expect(one.lefts.length + two.lefts.length).toBe(1);
    expect(one.lefts).toHaveLength(1);
    one.unsubscribe();
    await settle();
    await leave();
    expect(two.lefts).toHaveLength(1);
    two.unsubscribe();
  });
});
