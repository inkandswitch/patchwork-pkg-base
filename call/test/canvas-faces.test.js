import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { generateAutomergeUrl } from "@automerge/automerge-repo/slim";
import { subscribe } from "@inkandswitch/patchwork-providers";
import { freshPage, settle, tick } from "./fake.js";

const KEY = "lattice-wm:call";
// happy-dom has no web animations: floating faces animate as they arrive
HTMLElement.prototype.animate ??= function () {
  return { finished: Promise.resolve(), cancel() {}, onfinish: null };
};

// the layout docs: plain objects that notice they've been changed
function layoutDoc(url, doc) {
  const listeners = new Set();
  return {
    url,
    doc: () => doc,
    change(fn) {
      fn(doc);
      listeners.forEach((fn) => fn());
    },
    on: (name, fn) => name === "change" && listeners.add(fn),
    off: (name, fn) => listeners.delete(fn),
    listeners,
  };
}

let engine, CallProvider, handles, layouts, host, deep, stop, roomUrl;
beforeEach(async () => {
  handles = freshPage();
  layouts = new Map();
  const find = globalThis.repo.find;
  globalThis.repo.find = vi.fn(async (url) => layouts.get(url) ?? find(url));
  globalThis.repo.create = vi.fn((doc) => {
    const url = generateAutomergeUrl();
    layouts.set(url, layoutDoc(url, structuredClone(doc)));
    return layouts.get(url);
  });
  engine = await import("../src/engine/call.js");
  ({ CallProvider } = await import("../src/provider.js"));
  host = document.createElement("div");
  deep = host.appendChild(document.createElement("div"));
  document.body.append(host);
  stop = CallProvider(host);
  roomUrl = generateAutomergeUrl();
});
afterEach(() => {
  stop?.();
  host.remove();
  engine.hangUp();
  vi.restoreAllMocks();
});

const place = (url, spots) =>
  deep.dispatchEvent(new CustomEvent("patchwork:call", { bubbles: true, composed: true, detail: { action: "place-faces", url, spots } }));
const said = (room) => room.broadcast.mock.calls.map(([message]) => message).filter((message) => message[KEY] === "here");

describe("the subscription", () => {
  test("out of a call: nobody's here", async () => {
    const heard = [];
    const off = subscribe(deep, { type: "patchwork:call-faces", url: generateAutomergeUrl() }, (value) => heard.push(value));
    await settle();
    expect(heard.at(-1)).toEqual({ here: false, people: [], spots: {} });
    off();
  });

  test("in a call: who's in it, you first", async () => {
    await engine.join(roomUrl);
    const heard = [];
    const off = subscribe(deep, { type: "patchwork:call-faces", url: generateAutomergeUrl() }, (value) => heard.push(value));
    await settle();
    const now = heard.at(-1);
    expect(now.here).toBe(true);
    expect(now.people).toHaveLength(1);
    expect(now.people[0]).toMatchObject({ id: "me", me: true, name: "anonymous" });
    expect(now.people[0].key).toBe(engine.call.get().id);
    off();
  });

  test("placing a face says where, to this doc only, and makes the layout", async () => {
    await engine.join(roomUrl);
    const canvas = generateAutomergeUrl();
    const other = generateAutomergeUrl();
    const heard = [];
    const off = subscribe(deep, { type: "patchwork:call-faces", url: canvas }, (value) => heard.push(value));
    await settle();
    expect(engine.call.layoutUrl()).toBe(null);
    const me = engine.call.personKey("me");
    place(canvas, { [me]: { x: 10, y: 20, size: 120 } });
    place(other, { [me]: { x: 1, y: 1, size: 50 } });
    await settle();
    expect(engine.call.layoutUrl()).toMatch(/^automerge:/);
    expect(heard.at(-1).spots).toEqual({ [me]: { x: 10, y: 20, size: 120 } });
    // and taken off
    place(canvas, { [me]: null });
    await settle();
    expect(heard.at(-1).spots).toEqual({});
    off();
  });

  test("with no call, placing does nothing", async () => {
    place(generateAutomergeUrl(), { someone: { x: 1, y: 1, size: 50 } });
    await settle();
    expect(engine.call.layoutUrl()).toBe(null);
    expect(globalThis.repo.create).not.toHaveBeenCalled();
  });
});

describe("floating faces step aside", () => {
  test("while something's showing the doc they're placed on, and not after", async () => {
    await engine.join(roomUrl);
    const canvas = generateAutomergeUrl();
    place(canvas, { [engine.call.personKey("me")]: { x: 0, y: 0, size: 100 } });
    await settle();
    // placed, but nothing's showing that doc
    expect(engine.call.onCanvas("me")).toBe(false);
    const off = subscribe(deep, { type: "patchwork:call-faces", url: canvas }, () => {});
    await settle();
    expect(engine.call.onCanvas("me")).toBe(true);
    // somewhere else, they float
    const elsewhere = subscribe(deep, { type: "patchwork:call-faces", url: generateAutomergeUrl() }, () => {});
    await settle();
    off();
    await settle();
    expect(engine.call.onCanvas("me")).toBe(false);
    elsewhere();
  });

  test("someone not placed keeps floating", async () => {
    await engine.join(roomUrl);
    const off = subscribe(deep, { type: "patchwork:call-faces", url: generateAutomergeUrl() }, () => {});
    await settle();
    expect(engine.call.onCanvas("me")).toBe(false);
    off();
  });

  test("two things showing a doc: it's shown till both let go", async () => {
    await engine.join(roomUrl);
    const canvas = generateAutomergeUrl();
    place(canvas, { [engine.call.personKey("me")]: { x: 0, y: 0, size: 100 } });
    const a = subscribe(deep, { type: "patchwork:call-faces", url: canvas }, () => {});
    const b = subscribe(deep, { type: "patchwork:call-faces", url: canvas }, () => {});
    await settle();
    a();
    await settle();
    expect(engine.call.onCanvas("me")).toBe(true);
    b();
    await settle();
    expect(engine.call.onCanvas("me")).toBe(false);
  });
});

describe("agreeing over the room's channel", () => {
  const join = async () => {
    await engine.join(roomUrl);
    return handles.get(roomUrl);
  };
  // a peer who sorts after us, so they're the one to offer (and nothing connects)
  const peerSays = (room, fields) => room.emit({ [KEY]: "here", from: "zzzz-them", who: { name: "bo" }, ...fields });

  test("here says the canvases you're showing", async () => {
    const room = await join();
    const canvas = generateAutomergeUrl();
    const off = engine.holdFaces(canvas);
    room.broadcast.mockClear();
    peerSays(room, {});
    await settle();
    room.emit({ [KEY]: "hello" });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(said(room).at(-1).faces).toEqual([canvas]);
    off();
  });

  test("bye says whether it's the page going", async () => {
    const byes = (room) => room.broadcast.mock.calls.map(([message]) => message).filter((message) => message[KEY] === "bye");
    const room = await join();
    engine.hangUp({ rejoin: true });
    expect(byes(room)).toMatchObject([{ rejoin: true }]);
    room.broadcast.mockClear();
    await engine.join(roomUrl);
    engine.hangUp();
    expect(byes(room)).toMatchObject([{ rejoin: false }]);
  });

  test("says no layout until something needs one", async () => {
    const room = await join();
    await tick();
    expect(said(room).length).toBeGreaterThan(0);
    expect(said(room).every((message) => message.layout === undefined)).toBe(true);
  });

  test("whoever places first announces the layout at once", async () => {
    const room = await join();
    place(generateAutomergeUrl(), { [engine.call.personKey("me")]: { x: 0, y: 0, size: 100 } });
    await settle();
    expect(said(room).at(-1).layout).toBe(engine.call.layoutUrl());
  });

  test("a late joiner takes the one it hears, replayed from before it joined", async () => {
    const theirs = layoutDoc(generateAutomergeUrl(), { spots: { "x|y": { x: 1, y: 2, size: 80 } } });
    layouts.set(theirs.url, theirs);
    const { hearRoom } = engine;
    hearRoom(roomUrl);
    await settle();
    peerSays(handles.get(roomUrl), { layout: theirs.url });
    await engine.join(roomUrl);
    await settle();
    expect(engine.call.layoutUrl()).toBe(theirs.url);
  });

  // a layout of someone else's that sorts below (or above) `than`
  const madeOn = (side, than, spots = {}) => {
    for (;;) {
      const url = generateAutomergeUrl();
      if ((side === "below") === (url < than)) {
        layouts.set(url, layoutDoc(url, { spots }));
        return url;
      }
    }
  };

  test("a lower one heard moves us to it, with what we'd placed", async () => {
    const room = await join();
    const canvas = generateAutomergeUrl();
    const me = engine.call.personKey("me");
    place(canvas, { [me]: { x: 5, y: 5, size: 100 } });
    await settle();
    const mine = engine.call.layoutUrl();
    const lower = madeOn("below", mine, { "k|them": { x: 1, y: 1, size: 60 } });
    peerSays(room, { layout: lower });
    await settle();
    expect(engine.call.layoutUrl()).toBe(lower);
    const spots = layouts.get(lower).doc().spots;
    expect(Object.keys(spots).sort()).toEqual([`${canvas}|${me}`, "k|them"].sort());
    expect(said(room).at(-1).layout).toBe(lower);
  });

  test("a higher one is ignored", async () => {
    const room = await join();
    place(generateAutomergeUrl(), { a: { x: 5, y: 5, size: 100 } });
    await settle();
    const mine = engine.call.layoutUrl();
    peerSays(room, { layout: madeOn("above", mine) });
    await settle();
    expect(engine.call.layoutUrl()).toBe(mine);
  });

  test("hung up, nothing's kept", async () => {
    await join();
    place(generateAutomergeUrl(), { a: { x: 0, y: 0, size: 100 } });
    await settle();
    engine.hangUp();
    expect(engine.call.layoutUrl()).toBe(null);
    expect(engine.call.people()).toEqual([]);
  });

  test("a peer that says no layout (an older call) changes nothing", async () => {
    const room = await join();
    peerSays(room, {});
    await settle();
    expect(engine.call.layoutUrl()).toBe(null);
  });
});

describe("who's who", () => {
  // connections that go nowhere: enough for someone to be in the call
  class NoConnection {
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
  }
  let had;
  beforeEach(() => {
    had = globalThis.RTCPeerConnection;
    globalThis.RTCPeerConnection = NoConnection;
  });
  afterEach(() => {
    engine.hangUp();
    globalThis.RTCPeerConnection = had;
  });
  // someone in the call, heard over the room (they sort before us, so we offer)
  const they = (from, who) => handles.get(roomUrl).emit({ [KEY]: "here", from, who: { name: "bo", ...who } });

  test("someone in it from two tabs is one face", async () => {
    await engine.join(roomUrl);
    const contact = generateAutomergeUrl();
    they("0000-one", { contact });
    they("0000-two", { contact });
    await settle();
    const people = engine.call.people().filter((person) => !person.me);
    expect(people.map((person) => person.key)).toEqual([contact]);
    expect(people[0].id).toBe("0000-one");
  });

  test("placed before their contact was heard, the face is still theirs, and moves over when it's placed again", async () => {
    await engine.join(roomUrl);
    const canvas = generateAutomergeUrl();
    they("0000-them", {});
    await settle();
    expect(engine.call.personKey("0000-them")).toBe("0000-them");
    place(canvas, { "0000-them": { x: 1, y: 2, size: 80 } });
    await settle();

    const contact = generateAutomergeUrl();
    they("0000-them", { contact });
    await settle();
    expect(engine.call.personKey("0000-them")).toBe(contact);
    expect(engine.call.spots(canvas)).toEqual({ [contact]: { x: 1, y: 2, size: 80 } });
    const off = subscribe(deep, { type: "patchwork:call-faces", url: canvas }, () => {});
    await settle();
    expect(engine.call.onCanvas("0000-them")).toBe(true);

    place(canvas, { [contact]: { x: 5, y: 5, size: 80 } });
    await settle();
    const all = engine.call.layoutUrl() && layouts.get(engine.call.layoutUrl()).doc().spots;
    expect(Object.keys(all).filter((key) => key.startsWith(canvas))).toEqual([`${canvas}|${contact}`]);
    expect(engine.call.spots(canvas)).toEqual({ [contact]: { x: 5, y: 5, size: 80 } });
    off();
  });

  test("people carry contact and session", async () => {
    await engine.join(roomUrl);
    const contact = generateAutomergeUrl();
    they("0000-them", { contact });
    await settle();
    const [me, them] = engine.call.people();
    expect(me.session).toBe(engine.call.get().id);
    expect(them).toMatchObject({ contact, session: "0000-them" });
  });

  test("a peer's faces are what their here says", async () => {
    await engine.join(roomUrl);
    const canvas = generateAutomergeUrl();
    handles.get(roomUrl).emit({ [KEY]: "here", from: "0000-them", who: { name: "bo" }, faces: [canvas] });
    await settle();
    expect(engine.call.peers()[0].faces).toEqual([canvas]);
  });

  describe("onLeaving hears how", () => {
    test("a bye is the page going, when it says so", async () => {
      await engine.join(roomUrl);
      const contact = generateAutomergeUrl();
      they("0000-them", { contact });
      await settle();
      const heard = [];
      const off = engine.onLeaving((leaving) => heard.push(leaving));
      handles.get(roomUrl).emit({ [KEY]: "bye", from: "0000-them", rejoin: true });
      expect(heard).toEqual([{ session: "0000-them", key: contact, how: "page" }]);
      off();
    });

    test("a bye with nothing said is hanging up", async () => {
      await engine.join(roomUrl);
      they("0000-them", {});
      await settle();
      const heard = [];
      engine.onLeaving((leaving) => heard.push(leaving));
      handles.get(roomUrl).emit({ [KEY]: "bye", from: "0000-them" });
      expect(heard).toEqual([{ session: "0000-them", key: "0000-them", how: "hang-up" }]);
    });

    test("the one other person not heard from is dropped", async () => {
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      try {
        await engine.join(roomUrl);
        const contact = generateAutomergeUrl();
        they("0000-them", { contact });
        const heard = [];
        engine.onLeaving((leaving) => heard.push(leaving));
        vi.advanceTimersByTime(30000);
        expect(heard).toEqual([{ session: "0000-them", key: contact, how: "drop" }]);
      } finally {
        vi.useRealTimers();
      }
    });

    test("someone not heard from, while others are, is dropped", async () => {
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      try {
        await engine.join(roomUrl);
        const contact = generateAutomergeUrl();
        they("0000-them", { contact });
        they("0000-still");
        const heard = [];
        engine.onLeaving((leaving) => heard.push(leaving));
        for (let i = 0; i < 6; i++) {
          vi.advanceTimersByTime(5000);
          they("0000-still");
        }
        expect(heard).toEqual([{ session: "0000-them", key: contact, how: "drop" }]);
      } finally {
        vi.useRealTimers();
      }
    });

    test("two or more, and everyone, not heard from at once are lost: it's likely you who's gone", async () => {
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      try {
        await engine.join(roomUrl);
        const contact = generateAutomergeUrl();
        they("0000-them", { contact });
        they("0000-also");
        const heard = [];
        engine.onLeaving((leaving) => heard.push(leaving));
        vi.advanceTimersByTime(30000);
        expect(heard).toEqual([
          { session: "0000-them", key: contact, how: "lost" },
          { session: "0000-also", key: "0000-also", how: "lost" },
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    test("your own hang up is heard while your camera's still on", async () => {
      const video = { kind: "video", label: "cam", enabled: true, stop: vi.fn(), getSettings: () => ({}) };
      vi.stubGlobal("navigator", {
        ...globalThis.navigator,
        mediaDevices: { getUserMedia: async () => ({ getTracks: () => [video] }), enumerateDevices: async () => [] },
      });
      await engine.join(roomUrl);
      expect(engine.call.media().camera).toBe(video);
      const id = engine.call.get().id;
      const key = engine.call.personKey("me");
      const heard = [];
      engine.onLeaving((leaving) => heard.push({ ...leaving, stopped: video.stop.mock.calls.length }));
      engine.hangUp();
      expect(heard).toEqual([{ session: id, key, how: "hang-up", stopped: 0 }]);
      expect(video.stop).toHaveBeenCalled();
    });

    test("your own page going is a page", async () => {
      await engine.join(roomUrl);
      const heard = [];
      engine.onLeaving((leaving) => heard.push(leaving.how));
      engine.hangUp({ rejoin: true });
      expect(heard).toEqual(["page"]);
    });
  });
});
