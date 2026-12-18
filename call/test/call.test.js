import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { generateAutomergeUrl } from "@automerge/automerge-repo/slim";

const KEY = "lattice-wm:call";
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function fakeHandle(url, doc = {}) {
  const listeners = new Set();
  const changes = new Set();
  return {
    url,
    doc: () => doc,
    broadcast: vi.fn(),
    on: vi.fn((name, fn) => (name === "ephemeral-message" ? listeners : name === "change" ? changes : new Set()).add(fn)),
    off: vi.fn((name, fn) => (listeners.delete(fn), changes.delete(fn))),
    emit: (message, senderId = "their-tab") => listeners.forEach((fn) => fn({ message, senderId })),
    change: (next) => ((doc = next), changes.forEach((fn) => fn({ doc }))),
    listeners,
    changes,
  };
}

// every test gets the engine as a new page would: nothing lasting, nothing found
let engine, room, handles;
async function fresh() {
  delete globalThis[Symbol.for("patchwork-call:lasting")];
  vi.resetModules();
  handles = new Map();
  globalThis.repo = {
    find: vi.fn(async (url) => {
      if (!handles.has(url)) handles.set(url, fakeHandle(url));
      return handles.get(url);
    }),
  };
  engine = await import("../src/engine/call.js");
  room = await import("../src/engine/room.js");
}

const here = (handle, from = "x", who = { name: "ana" }) => handle.emit({ [KEY]: "here", from, who });

beforeEach(async () => {
  sessionStorage.clear();
  localStorage.clear();
  vi.stubGlobal("navigator", {
    ...globalThis.navigator,
    mediaDevices: { getUserMedia: () => Promise.reject(new Error("no media here")), enumerateDevices: async () => [] },
  });
  // happy-dom's has no tracks
  vi.stubGlobal(
    "MediaStream",
    // (its own kind, so a <video> takes it)
    class extends (globalThis.MediaStream ?? Object) {
      tracks = [];
      getTracks = () => [...this.tracks];
      getVideoTracks = () => this.tracks.filter((t) => t.kind === "video");
      addTrack = (t) => this.tracks.push(t);
      removeTrack = (t) => (this.tracks = this.tracks.filter((x) => x !== t));
    },
  );
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await fresh();
});

afterEach(() => {
  engine.hangUp();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("hearing a room", () => {
  test("says hello once, however many are hearing it", async () => {
    const url = generateAutomergeUrl();
    engine.hearRoom(url);
    engine.hearRoom(url, { onScreen: true });
    await tick();
    const handle = handles.get(url);
    expect(handle.broadcast).toHaveBeenCalledTimes(1);
    expect(handle.broadcast).toHaveBeenCalledWith({ [KEY]: "hello" });
  });

  test("whoever's on a call there is heard, and listed while it's on screen", async () => {
    const url = generateAutomergeUrl();
    const offHearing = engine.hearRoom(url);
    await tick();
    here(handles.get(url));
    expect(engine.onCallIn(url)).toHaveLength(1);
    expect(engine.call.rooms()).toEqual([]);
    const offScreen = engine.hearRoom(url, { onScreen: true });
    expect(engine.call.rooms().map((r) => r.url)).toEqual([url]);
    expect(engine.call.rooms()[0].others).toHaveLength(1);
    offScreen();
    expect(engine.call.rooms()).toEqual([]);
    offHearing();
  });

  test("a bye from someone never heard is nothing", async () => {
    const url = generateAutomergeUrl();
    engine.hearRoom(url);
    await tick();
    expect(() => handles.get(url).emit({ [KEY]: "bye", from: "nobody" })).not.toThrow();
    expect(engine.onCallIn(url)).toEqual([]);
  });

  test("it stops hearing only when the last one stops", async () => {
    const url = generateAutomergeUrl();
    const one = engine.hearRoom(url);
    const two = engine.hearRoom(url);
    await tick();
    const handle = handles.get(url);
    one();
    one(); // twice is once
    expect(handle.off).not.toHaveBeenCalled();
    two();
    expect(handle.off).toHaveBeenCalledWith("ephemeral-message", expect.any(Function));
    expect(handle.listeners.size).toBe(0);
    expect(handle.changes.size).toBe(0);
  });

  test("a version of a doc is the same room", async () => {
    const url = generateAutomergeUrl();
    engine.hearRoom(`${url}#heads|abc`);
    engine.hearRoom(url);
    await tick();
    expect(globalThis.repo.find).toHaveBeenCalledTimes(1);
    expect(handles.get(url).on.mock.calls.filter(([name]) => name === "ephemeral-message")).toHaveLength(1);
  });

  test("a key room is heard as nothing, for now", async () => {
    const key = room.keyRoom(new Uint8Array(32).fill(7));
    const off = engine.hearRoom(key, { onScreen: true });
    await tick();
    expect(() => off()).not.toThrow();
    expect(globalThis.repo.find).not.toHaveBeenCalled();
  });
});

describe("names", () => {
  test("the name it's heard by, else the doc's title", async () => {
    const url = generateAutomergeUrl();
    handles.set(url, fakeHandle(url, { title: "the doc" }));
    const off = engine.hearRoom(url, { onScreen: true, name: "the project" });
    await tick();
    await tick();
    expect(engine.call.nameOf(url)).toBe("the project");
    off();
    expect(engine.call.nameOf(url)).toBe("the doc");
    expect(engine.call.nameOf(generateAutomergeUrl())).toBe("");
  });

  test("the doc's title as it is now, renamed while it's heard", async () => {
    const url = generateAutomergeUrl();
    const handle = fakeHandle(url, { title: "the doc" });
    handles.set(url, handle);
    const off = engine.hearRoom(url, { onScreen: true });
    await vi.waitFor(() => expect(engine.call.nameOf(url)).toBe("the doc"));
    handle.change({ title: "renamed" });
    await vi.waitFor(() => expect(engine.call.nameOf(url)).toBe("renamed"));
    off();
    expect(handle.changes.size).toBe(0);
  });

  test("heard again after a rename it missed, it's the new title", async () => {
    const url = generateAutomergeUrl();
    const handle = fakeHandle(url, { title: "the doc" });
    handles.set(url, handle);
    let off = engine.hearRoom(url, { onScreen: true });
    await vi.waitFor(() => expect(engine.call.nameOf(url)).toBe("the doc"));
    off();
    handle.change({ title: "renamed" });
    off = engine.hearRoom(url, { onScreen: true });
    await vi.waitFor(() => expect(engine.call.nameOf(url)).toBe("renamed"));
    off();
  });
});

describe("joining", () => {
  test("a key room can't be joined yet, and says so", async () => {
    await engine.join(room.keyRoom(new Uint8Array(32)));
    expect(engine.call.get()).toBe(null);
    expect(engine.call.problem()).toBe("calls over a key aren't available yet");
  });

  test("a doc that can't be reached says so", async () => {
    globalThis.repo.find = vi.fn(async () => Promise.reject(new Error("unavailable")));
    await engine.join(generateAutomergeUrl());
    expect(engine.call.get()).toBe(null);
    expect(engine.call.problem()).toBe("couldn't reach that doc");
  });

  test("joining a doc's call starts one there, saying you're here", async () => {
    const url = generateAutomergeUrl();
    await engine.join(url);
    expect(engine.call.get()?.room).toBe(url);
    expect(engine.call.problem()).toBe(null);
    const said = handles.get(url).broadcast.mock.calls.map(([m]) => m[KEY]);
    expect(said).toContain("here");
  });

  test("someone saying hello is answered", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      const url = generateAutomergeUrl();
      await engine.join(url);
      const handle = handles.get(url);
      handle.broadcast.mockClear();
      handle.emit({ [KEY]: "hello" });
      handle.emit({ "lattice-wm:hello?": true });
      vi.advanceTimersByTime(300);
      const said = handle.broadcast.mock.calls.map(([m]) => m[KEY]);
      expect(said.filter((m) => m === "here")).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("how much video you want", () => {
  test("isn't said to the room: who you've alt clicked, or how big anyone is, is between the two of you", async () => {
    const url = generateAutomergeUrl();
    await engine.join(url);
    engine.setQuality("receive", "potato");
    engine.toggleSharp("ana");
    expect(engine.call.sharp("ana")).toBe(true);
    const said = handles.get(url).broadcast.mock.calls.map(([m]) => m);
    for (const message of said) {
      expect(message).not.toHaveProperty("sharp");
      expect(message).not.toHaveProperty("seen");
      expect(message).not.toHaveProperty("wants");
    }
    engine.toggleSharp("ana");
    expect(engine.call.sharp("ana")).toBe(false);
    engine.toggleSharp("me");
    expect(engine.call.sharp("me")).toBe(false);
    engine.setQuality("receive", "full");
  });
});

describe("your mic, for something to go over", () => {
  const fakeTrack = (label) => ({ kind: "audio", label, enabled: true, stop: vi.fn(), getSettings: () => ({}) });

  test("it goes through what's asked before it's sent, and stopped, so is what it was given", async () => {
    const raw = fakeTrack("raw");
    vi.stubGlobal("navigator", {
      ...globalThis.navigator,
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [raw] }), enumerateDevices: async () => [] },
    });
    const url = generateAutomergeUrl();
    await engine.join(url, { video: false });
    expect(engine.call.media().mic).toBe(raw);
    const processed = fakeTrack("processed");
    const done = vi.fn();
    const release = engine.onMic(async (track) => {
      expect(track.label).toBe("raw");
      return { track: processed, stop: done };
    });
    await vi.waitFor(() => expect(engine.call.media().mic).toBe(processed));
    release();
    await vi.waitFor(() => expect(engine.call.media().mic).toBe(raw));
    // the processed one, stopped, stopped what it was given too
    expect(done).toHaveBeenCalled();
    expect(raw.stop).toHaveBeenCalled();
  });

  test("something that fails leaves the mic as it was", async () => {
    const raw = fakeTrack("raw");
    vi.stubGlobal("navigator", {
      ...globalThis.navigator,
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [raw] }), enumerateDevices: async () => [] },
    });
    await engine.join(generateAutomergeUrl(), { video: false });
    const release = engine.onMic(() => {
      throw new Error("nope");
    });
    await vi.waitFor(() => expect(engine.call.media().mic?.label).toBe("raw"));
    release();
  });
});

describe("rejoining after a reload", () => {
  async function remembered(url) {
    const { keepCall, leavingCall } = await import("../src/engine/rejoin.js");
    keepCall({ room: url, camera: false, mic: true });
    leavingCall();
  }

  test("back in it when its room is on screen again", async () => {
    const url = generateAutomergeUrl();
    await remembered(url);
    engine.hearRoom(url, { onScreen: true });
    await tick();
    await tick();
    expect(engine.call.get()?.room).toBe(url);
  });

  test("not when it's only heard (a button asking about it)", async () => {
    const url = generateAutomergeUrl();
    await remembered(url);
    engine.hearRoom(url);
    await tick();
    await tick();
    expect(engine.call.get()).toBe(null);
  });
});

describe("where faces go", () => {
  test("in the sidebar only while something can show them there", () => {
    engine.setFaces("sidebar");
    expect(engine.call.mode()).toBe("floating");
    expect(engine.call.settings.faces).toBe("floating");
    const release = engine.holdVideoSpot();
    expect(engine.call.canShowVideo()).toBe(true);
    engine.setFaces("sidebar");
    expect(engine.call.mode()).toBe("sidebar");
    release();
    expect(engine.call.canShowVideo()).toBe(false);
    expect(engine.call.mode()).toBe("floating");
    expect(engine.call.settings.faces).toBe("sidebar");
  });

  test("the video's wanted while you're in a call with faces in the sidebar", async () => {
    const release = engine.holdVideoSpot();
    engine.setFaces("sidebar");
    expect(engine.call.videoWanted()).toBe(false);
    await engine.join(generateAutomergeUrl());
    expect(engine.call.videoWanted()).toBe(true);
    release();
    expect(engine.call.videoWanted()).toBe(false);
  });

  test("whether the video's actually showing somewhere, not just able to be", () => {
    const able = engine.holdVideoSpot();
    expect(engine.call.videoShowing()).toBe(false);
    const showing = engine.holdVideoSpot({ showing: true });
    expect(engine.call.videoShowing()).toBe(true);
    expect(engine.call.canShowVideo()).toBe(true);
    showing();
    expect(engine.call.videoShowing()).toBe(false);
    able();
  });

  test("on cursors isn't the call's to say any more", () => {
    expect(engine.call.cursors).toBe(undefined);
    expect(engine.setCursors).toBe(undefined);
    expect(engine.inProject).toBe(undefined);
  });
});

describe("settings", () => {
  test("its own, not lattice's: faces put away there aren't put away here", async () => {
    localStorage.setItem("lattice-wm:call", JSON.stringify({ faces: "sidebar", floating: { "automerge:c1": { hidden: true } } }));
    await fresh();
    expect(engine.call.settings.faces).toBe("floating");
    expect(engine.call.settings.floating).toEqual({});
    engine.setFloating("me", { x: 0.5, y: 0.5 });
    expect(JSON.parse(localStorage.getItem("patchwork-call:settings")).floating.me).toEqual({ x: 0.5, y: 0.5 });
    expect(JSON.parse(localStorage.getItem("lattice-wm:call")).faces).toBe("sidebar");
  });

  test("noise is DeepFilterNet to begin with", () => {
    expect(engine.call.settings.noise).toBe("deepfilternet");
  });

  test("the browser's, saved back when it was the default, isn't kept", async () => {
    localStorage.setItem("patchwork-call:settings", JSON.stringify({ noise: "browser", faces: "sidebar" }));
    await fresh();
    expect(engine.call.settings.noise).toBe("deepfilternet");
    expect(engine.call.settings.faces).toBe("sidebar");
  });

  test("saving anything else doesn't save the noise you didn't pick", async () => {
    engine.setFloating("me", { x: 0.5, y: 0.5 });
    const saved = JSON.parse(localStorage.getItem("patchwork-call:settings"));
    expect(saved.noise).toBe(undefined);
    expect(saved.noisePicked).toBe(undefined);
  });

  test("DeepFilterNet too much just once is the browser's for now, not saved", async () => {
    let overload;
    vi.doMock("../src/engine/noise.js", async (original) => ({
      ...(await original()),
      haveModel: async () => true,
      suppressed: async (raw, { onOverload }) => ((overload = onOverload), raw),
    }));
    const track = () => ({ kind: "audio", enabled: true, stop() {}, getSettings: () => ({}) });
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = new MediaStream();
      stream.addTrack(track());
      return stream;
    };
    await fresh();
    await engine.join(generateAutomergeUrl());
    await vi.waitFor(() => expect(overload).toBeTypeOf("function"));
    overload();
    expect(engine.call.settings.noise).toBe("browser");
    engine.setFloating("me", { x: 0.5, y: 0.5 });
    engine.hangUp();
    vi.doUnmock("../src/engine/noise.js");
    await fresh();
    expect(engine.call.settings.noise).toBe("deepfilternet");
  });

  test("noise you pick is kept", async () => {
    engine.setNoise("none");
    await fresh();
    expect(engine.call.settings.noise).toBe("none");
    engine.setNoise("deepfilternet");
    await fresh();
    expect(engine.call.settings.noise).toBe("deepfilternet");
  });
});

describe("filling the panes", () => {
  test("a floating face fills it, and again floats", async () => {
    await engine.join(generateAutomergeUrl());
    expect(engine.call.filling()).toBe(null);
    engine.toggleFill("me");
    expect(engine.call.stage()).toBe("me");
    expect(engine.call.filling()).toEqual({ id: "me", screen: false });
    engine.toggleFill("me");
    expect(engine.call.stage()).toBe(null);
    expect(engine.call.filling()).toBe(null);
    // clicked in the call bar, as it's big, it floats again too
    engine.toggleFill("me");
    engine.toggleStage("me");
    expect(engine.call.stage()).toBe(null);
    expect(engine.call.filling()).toBe(null);
    // clicked in the call bar, it's their face (they're not sharing)
    engine.toggleStage("me");
    expect(engine.call.filling()).toEqual({ id: "me", screen: false });
  });

  test("hanging up, nothing fills it", async () => {
    await engine.join(generateAutomergeUrl());
    engine.toggleFill("me");
    engine.hangUp();
    expect(engine.call.filling()).toBe(null);
  });

  test("a screen's floating face is kept apart from theirs", () => {
    expect(engine.call.floatKey("me")).toBe("me");
    expect(engine.call.floatKey("me", true)).toBe("me/screen");
  });
});

describe("asking", () => {
  test("asking about a room, at a place", () => {
    const url = generateAutomergeUrl();
    engine.ask(`${url}#h`, { at: { x: 1, y: 2 } });
    expect(engine.call.asking()).toEqual({ url, at: { x: 1, y: 2 } });
    engine.call.stopAsking();
    expect(engine.call.asking()).toBe(null);
  });
});
