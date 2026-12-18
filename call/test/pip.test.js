import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createSignal } from "solid-js";

const [inCall, setInCall] = createSignal(null);
const [peers, setPeers] = createSignal([]);
const [screens, setScreens] = createSignal({});
const [streams, setStreams] = createSignal({});
const [local, setLocal] = createSignal(null);
const setMic = vi.fn((on) => setInCall({ ...inCall(), mic: on }));
const setCamera = vi.fn();
const hangUp = vi.fn(() => setInCall(null));
vi.mock("../src/engine/call.js", () => {
  const call = {
    get: () => inCall(),
    peers: () => peers(),
    me: () => ({ name: "me" }),
    sharp: () => false,
    local: () => local(),
    stream: (id) => streams()[id] ?? null,
    screen: (id) => screens()[id] ?? null,
    nameOf: () => "the project",
    settings: { floating: {} },
    floatKey: (id) => id,
    find: () => null,
  };
  const nothing = () => {};
  return {
    call,
    hangUp,
    setMic,
    setCamera,
    onCallIn: () => [],
    join: nothing,
    setFloating: nothing,
    hideFloating: nothing,
    showFloating: nothing,
    toggleStage: nothing,
    toggleFill: nothing,
    setFull: nothing,
    closeStage: nothing,
    toggleSharp: nothing,
  };
});

// the tracker (points.js): what it's asked for, and a way to say where the
// faces are; and the doodles the canvases say (doodles.js), by session
const { tracking, said } = vi.hoisted(() => ({ tracking: { list: [] }, said: { doodles: {} } }));
vi.mock("../src/engine/points.js", () => ({
  track: vi.fn((wanted, onPoints, options) => {
    const tracker = { wanted, onPoints, options, stop: vi.fn() };
    tracking.list.push(tracker);
    return tracker.stop;
  }),
}));
vi.mock("../src/engine/doodles.js", () => ({
  doodlesOf: (session) => said.doodles[session] ?? [],
  doodledSessions: () => Object.keys(said.doodles),
}));
// doodlePath as it is, seen
vi.mock("../src/ui/doodle-paths.js", async (actual) => {
  const real = await actual();
  return { doodlePath: vi.fn(real.doodlePath) };
});

const { openPip, closePip, holdPip, canPip, pipOpen } = await import("../src/ui/pip.js");
const { pipVideo } = await import("../src/engine/pip-videos.js");
const { doodlePath } = await import("../src/ui/doodle-paths.js");
const { CANONICAL } = await import("./canonical.fixture.js");
const { pipWindow, onPipChange } = await import("../src/engine/pip.js");
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// a window of its own, as chrome's picture in picture gives: a document, and
// closed, it's gone (pagehide)
function fakeWindow() {
  const win = new EventTarget();
  win.document = document.implementation.createHTMLDocument("");
  win.close = vi.fn(() => win.dispatchEvent(new Event("pagehide")));
  // its own frames, which go on while the page's are stopped (it's hidden)
  win.requestAnimationFrame = vi.fn(() => 1);
  win.cancelAnimationFrame = vi.fn();
  win.getComputedStyle = (el) => getComputedStyle(el);
  win.devicePixelRatio = 2;
  win.MutationObserver = MutationObserver;
  Object.defineProperty(win.document, "defaultView", { value: win });
  return win;
}

let requestWindow, actions;
beforeEach(() => {
  setInCall({ id: "my-session", room: "automerge:room", mic: true, camera: false });
  setPeers([]);
  setScreens({});
  setStreams({});
  setLocal(null);
  tracking.list = [];
  said.doodles = {};
  requestWindow = vi.fn(async () => fakeWindow());
  vi.stubGlobal("documentPictureInPicture", { requestWindow });
  actions = {};
  vi.stubGlobal("navigator", {
    ...globalThis.navigator,
    mediaSession: { setActionHandler: (name, fn) => (actions[name] = fn) },
  });
});
afterEach(() => {
  closePip();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const pipDoc = () => pipWindow()?.document;
const pipButton = (label) => pipDoc().querySelector(`button[aria-label="${label}"]`);

describe("opening it", () => {
  test("only where there's picture in picture", async () => {
    vi.stubGlobal("documentPictureInPicture", undefined);
    expect(canPip()).toBe(false);
    expect(await openPip()).toBe(null);
  });

  test("only in a call", async () => {
    setInCall(null);
    expect(await openPip()).toBe(null);
    expect(requestWindow).not.toHaveBeenCalled();
  });

  test("once, however many times it's asked", async () => {
    const [a, b] = await Promise.all([openPip(), openPip()]);
    expect(a).toBe(b);
    expect(await openPip()).toBe(a);
    expect(requestWindow).toHaveBeenCalledTimes(1);
    expect(pipOpen()).toBe(true);
  });

  test("not allowed (no click to open it with), it's not open", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    requestWindow.mockRejectedValueOnce(new DOMException("no", "NotAllowedError"));
    expect(await openPip()).toBe(null);
    expect(pipOpen()).toBe(false);
  });

  test("the page's styles go with it, and it's named for the call", async () => {
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = ".patchwork-call-pip-test { color: red; }";
    await openPip();
    expect(pipDoc().head.textContent).toContain(".patchwork-call-pip-test");
    expect(pipDoc().title).toBe("the project");
    style.remove();
  });

  test("closed, it's gone, and that's heard", async () => {
    const heard = vi.fn();
    const off = onPipChange(heard);
    const win = await openPip();
    expect(heard).toHaveBeenLastCalledWith(win);
    win.close();
    expect(pipOpen()).toBe(false);
    expect(heard).toHaveBeenLastCalledWith(null);
    off();
  });
});

describe("what's in it", () => {
  test("alone, you fill it", async () => {
    await openPip();
    const pip = pipDoc().querySelector(".patchwork-call-pip");
    expect(pip.hasAttribute("data-alone")).toBe(true);
    expect(pip.querySelector(".patchwork-call-pip-me [data-call-id='me']")).not.toBe(null);
    expect(pip.textContent).toContain("no one else here yet");
  });

  test("everyone else, as many across as down, by name; you in the corner", async () => {
    setPeers([
      { id: "a", name: "ana", mic: true },
      { id: "b", name: "bo", mic: false },
      { id: "c", name: "cy", mic: true },
    ]);
    await openPip();
    const pip = pipDoc().querySelector(".patchwork-call-pip");
    expect(pip.hasAttribute("data-alone")).toBe(false);
    const tiles = [...pip.querySelectorAll(".patchwork-call-pip-tile")];
    expect(tiles.map((tile) => tile.querySelector(".patchwork-call-pip-name-text").textContent)).toEqual(["ana", "bo", "cy"]);
    expect(tiles[1].querySelector("[aria-label='muted']")).not.toBe(null);
    expect(tiles[0].querySelector("[aria-label='muted']")).toBe(null);
    expect(pip.querySelector(".patchwork-call-pip-grid").style.getPropertyValue("--columns")).toBe("2");
    // (each face measured, as the page's are: seen.js)
    expect(pip.querySelector(".patchwork-call-pip-tile [data-call-id='a']")).not.toBe(null);
  });

  test("each face's wiggle is drawn with its window's frames, not the page's", async () => {
    setPeers([{ id: "a", name: "ana", mic: true }]);
    const pages = vi.spyOn(window, "requestAnimationFrame");
    const win = await openPip();
    await tick();
    const wiggles = win.document.querySelectorAll(".patchwork-call-pip-tile .patchwork-call-wiggle, .patchwork-call-pip-me .patchwork-call-wiggle");
    expect(wiggles.length).toBe(2);
    expect(win.requestAnimationFrame).toHaveBeenCalledTimes(2);
    expect(pages).not.toHaveBeenCalled();
    win.close();
    expect(win.cancelAnimationFrame).toHaveBeenCalledTimes(2);
  });

  test("a screen being shared fills it", async () => {
    setPeers([{ id: "a", name: "ana", mic: true, screen: true }]);
    setScreens({ a: new MediaStream() });
    await openPip();
    expect(pipDoc().querySelector(".patchwork-call-pip-screen .patchwork-call-screen")).not.toBe(null);
    expect(pipDoc().querySelector(".patchwork-call-pip-grid")).toBe(null);
  });
});

describe("its buttons, in its own window", () => {
  test("mute, and unmute", async () => {
    await openPip();
    pipButton("mute").click();
    expect(setMic).toHaveBeenCalledWith(false);
    await tick();
    expect(pipButton("unmute").hasAttribute("data-off")).toBe(true);
  });

  test("camera on", async () => {
    await openPip();
    pipButton("camera on").click();
    expect(setCamera).toHaveBeenCalledWith(true);
  });

  test("hang up", async () => {
    await openPip();
    pipButton("hang up").click();
    expect(hangUp).toHaveBeenCalled();
  });
});

describe("held by the provider", () => {
  let stop;
  beforeEach(() => (stop = holdPip(document.body)));
  afterEach(() => stop());

  test("in a call, the browser can open it as you leave the tab; out of one, it can't", () => {
    expect(typeof actions.enterpictureinpicture).toBe("function");
    setInCall(null);
    expect(actions.enterpictureinpicture).toBe(null);
  });

  test("the call over, it's closed", async () => {
    const win = await openPip();
    setInCall(null);
    expect(win.close).toHaveBeenCalled();
    expect(pipOpen()).toBe(false);
  });

  test("opened as you left, it closes as you're back; opened by you, it stays", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get");
    visibility.mockReturnValue("hidden");
    const auto = await actions.enterpictureinpicture();
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(auto.close).toHaveBeenCalled();
    expect(pipOpen()).toBe(false);

    const mine = await openPip();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(mine.close).not.toHaveBeenCalled();
    expect(pipOpen()).toBe(true);
  });

  test("stopped, it's closed", async () => {
    const win = await openPip();
    stop();
    expect(win.close).toHaveBeenCalled();
    stop = () => {};
  });
});

describe("face doodles in it", () => {
  const doodle = { version: 1, anchors: [[0, 1, 0], [0, 0, 1]], color: "#f0a", width: 0.01 };
  // a face, in equal units of a 1280×720 video
  const face = CANONICAL.map(({ x, y }) => ({ x: x + 0.3, y, z: 0 }));
  // the video's size, and its box's (happy-dom gives none)
  const sized = (video, width = 1280, height = 720, box = [200, 150]) => {
    Object.defineProperty(video, "videoWidth", { value: width, configurable: true });
    Object.defineProperty(video, "videoHeight", { value: height, configurable: true });
    Object.defineProperty(video, "clientWidth", { value: box[0], configurable: true });
    Object.defineProperty(video, "clientHeight", { value: box[1], configurable: true });
    return video;
  };
  const tileOf = (id) => pipDoc().querySelector(`[data-call-id='${id}']`).closest(".patchwork-call-pip-tile, .patchwork-call-pip-me");
  const videoIn = (id) => tileOf(id).querySelector(".patchwork-call-face video");
  const pathsIn = (id) => [...tileOf(id).querySelectorAll("svg.patchwork-call-pip-doodles path")];
  const tracker = () => tracking.list[0];

  test("one tracker, in the video's space, wanting the faces shown that have doodles", async () => {
    setPeers([
      { id: "a", name: "ana", mic: true },
      { id: "b", name: "bo", mic: true },
    ]);
    said.doodles = { a: [doodle], "my-session": [doodle], elsewhere: [doodle] };
    const win = await openPip();
    expect(tracking.list.length).toBe(1);
    expect(tracker().options).toEqual({ space: "video" });
    expect([...tracker().wanted()].sort()).toEqual(["a", "my-session"]);
    // (asked afresh: what's doodled changes)
    said.doodles = { b: [doodle] };
    expect([...tracker().wanted()]).toEqual(["b"]);
    win.close();
    expect(tracker().stop).toHaveBeenCalled();
  });

  test("each face's video is shown to the tracker under its session, till the window closes", async () => {
    setPeers([{ id: "a", name: "ana", mic: true, camera: true }]);
    setStreams({ a: new MediaStream() });
    setLocal(new MediaStream());
    const win = await openPip();
    await tick();
    expect(pipVideo("a")).toBe(videoIn("a"));
    expect(pipVideo("my-session")).toBe(videoIn("me"));
    win.close();
    expect(pipVideo("a")).toBe(null);
    expect(pipVideo("my-session")).toBe(null);
  });

  test("a video that comes later is shown when it does, and let go when it goes", async () => {
    setPeers([{ id: "a", name: "ana", mic: true, camera: true }]);
    await openPip();
    await tick();
    expect(pipVideo("a")).toBe(null);
    setStreams({ a: new MediaStream() });
    await tick();
    expect(pipVideo("a")).toBe(videoIn("a"));
    setStreams({});
    await tick();
    expect(pipVideo("a")).toBe(null);
  });

  test("a face's doodle, drawn over its tile as doodlePath has it", async () => {
    setPeers([{ id: "a", name: "ana", mic: true, camera: true }]);
    setStreams({ a: new MediaStream() });
    said.doodles = { a: [doodle] };
    await openPip();
    await tick();
    sized(videoIn("a"));
    tracker().onPoints({ a: face });
    const svg = tileOf("a").querySelector("svg.patchwork-call-pip-doodles");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    const expected = doodlePath(doodle, face, {
      videoWidth: 1280,
      videoHeight: 720,
      boxWidth: 200,
      boxHeight: 150,
      position: [0.5, 0.5],
      mirrored: false,
    });
    const paths = pathsIn("a");
    expect(paths.length).toBe(1);
    expect(paths[0].getAttribute("d")).toBe(expected.d);
    expect(paths[0].getAttribute("stroke")).toBe("#f0a");
    expect(Number(paths[0].getAttribute("stroke-width"))).toBeCloseTo(expected.width);
    expect(paths[0].getAttribute("fill")).toBe("none");
    expect(paths[0].getAttribute("stroke-linecap")).toBe("round");
    expect(paths[0].getAttribute("stroke-linejoin")).toBe("round");

    // lost: nothing drawn
    tracker().onPoints({ a: null });
    expect(pathsIn("a").length).toBe(0);
  });

  test("a doodle that can't be drawn draws nothing", async () => {
    setPeers([{ id: "a", name: "ana", mic: true, camera: true }]);
    setStreams({ a: new MediaStream() });
    said.doodles = { a: [doodle] };
    await openPip();
    await tick();
    sized(videoIn("a"));
    doodlePath.mockReturnValueOnce(null);
    tracker().onPoints({ a: face });
    expect(pathsIn("a").length).toBe(0);
  });

  test("yours, in the corner, mirrored as you're shown", async () => {
    setLocal(new MediaStream());
    said.doodles = { "my-session": [doodle] };
    await openPip();
    await tick();
    sized(videoIn("me"));
    doodlePath.mockClear();
    tracker().onPoints({ "my-session": face });
    expect(doodlePath).toHaveBeenCalledWith(doodle, face, expect.objectContaining({ mirrored: true }));
    expect(pathsIn("me").length).toBe(1);
  });

  test("a screen being shared: no doodles over it, and its face not wanted", async () => {
    setPeers([{ id: "a", name: "ana", mic: true, camera: true, screen: true }]);
    setScreens({ a: new MediaStream() });
    setStreams({ a: new MediaStream() });
    said.doodles = { a: [doodle] };
    await openPip();
    await tick();
    expect(pipDoc().querySelector(".patchwork-call-pip-screen svg.patchwork-call-pip-doodles")).toBe(null);
    expect([...tracker().wanted()]).toEqual([]);
    expect(pipVideo("a")).toBe(null);
  });

  test("a screen shared while it's open: their tile's let go, and back as it stops", async () => {
    setPeers([{ id: "a", name: "ana", mic: true, camera: true }]);
    setStreams({ a: new MediaStream() });
    said.doodles = { a: [doodle] };
    await openPip();
    await tick();
    expect(pipVideo("a")).toBe(videoIn("a"));
    setScreens({ a: new MediaStream() });
    await tick();
    expect(pipDoc().querySelector(".patchwork-call-pip-tile")).toBe(null);
    expect(pipVideo("a")).toBe(null);
    expect([...tracker().wanted()]).toEqual([]);
    setScreens({});
    await tick();
    expect(pipVideo("a")).toBe(videoIn("a"));
    expect([...tracker().wanted()]).toEqual(["a"]);
  });
});
