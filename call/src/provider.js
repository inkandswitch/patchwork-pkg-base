// the call provider: put round a frame (threepane mounts it round everything)
// it hears every doc mounted inside it, answers the protocol (protocol.js),
// and draws what floats
import { createEffect, createRoot } from "solid-js";
import { render } from "solid-js/web";
import html from "solid-js/html";
import { accept } from "@inkandswitch/patchwork-providers";
import {
  ask,
  call,
  hangUp,
  hearRoom,
  holdAnswering,
  holdFaces,
  holdVideoSpot,
  onLeaving,
  onMic,
  placeFaces,
  setCamera,
  setDevice,
  setFaces,
  setHint,
  setMic,
  setNoise,
  setPrefer,
  setQuality,
  startScreen,
  stopScreen,
  toggleSharp,
} from "./engine/call.js";
import { holdDoodles } from "./engine/doodles.js";
import { roomUrl } from "./engine/room.js";
import { keeperOf } from "./engine/keeper.js";
import { pointsOfPicture, track } from "./engine/points.js";
import { frameNow, lastFrame } from "./engine/shown.js";
import {
  CALL,
  CALL_CONTROLS,
  CALL_EVENT,
  CALL_FACES,
  CALL_FACE_POINTS,
  CALL_MEDIA,
  CALL_MIC,
  CALL_NOW,
  CALL_ROOM,
  CALL_VIDEO,
  facesState,
  roomState,
} from "./protocol.js";
import { CallFloating, CallQuestion, CallStage } from "./ui/ui.js";
import { stageArea } from "./ui/area.js";
import { holdPip } from "./ui/pip.js";
import { chimes } from "./engine/chimes.js";
import "./ui/styles.css";

/** a person's details, from what's known of the call (gone from it right after they leave) */
function personDetails(session, key) {
  const person = call.people().find((p) => p.session === session && p.key === key);
  const peer = call.peers().find((p) => p.id === session);
  const me = session === call.get()?.id ? call.me() : null;
  return {
    contact: person?.contact ?? me?.contact ?? peer?.contact ?? null,
    name: person?.name ?? me?.name ?? peer?.name ?? "",
    colour: person?.colour ?? me?.colour ?? peer?.colour ?? "",
    avatar: me?.avatar ?? peer?.avatar ?? null,
  };
}

// the face-points subscriptions live, by canvas, oldest first: only the first
// keeps a leaving's still, so two views of one canvas make one still, not two
const holding = new Map();

/**
 * the points of the faces `selector.wanted` asks for go to `onPoints`; and
 * `onLeft` hears of someone with a spot on `selector.url` leaving, if this
 * screen's the one to keep their still. returns what lets go
 */
function holdFacePoints(selector) {
  const canvas = roomUrl(selector.url);
  const stopTracking = track(
    () => selector.wanted ?? [],
    (points) => {
      try {
        selector.onPoints(points);
      } catch (error) {
        console.warn("[call] call-face-points' onPoints threw", error);
      }
    },
  );
  // (read afresh: tldraw changes `doodles` in place)
  const releaseDoodles = holdDoodles(() => selector.doodles);
  const mine = {};
  holding.set(canvas, [...(holding.get(canvas) ?? []), mine]);
  const stopLeaving = onLeaving((leaver) => {
    if (holding.get(canvas)?.[0] !== mine) return;
    // (all of it now: they're gone from the call right after)
    const self = call.get()?.id;
    const remaining = [
      ...call.peers().map((peer) => ({
        session: peer.id,
        key: call.personKey(peer.id),
        faces: peer.faces ?? [],
      })),
      // (holding this is proof this screen shows the canvas)
      { session: self, key: call.personKey("me"), faces: [canvas] },
    ];
    // the canvases they were showing (you: this one)
    const faces =
      leaver.session === self ? [canvas] : (call.peers().find((peer) => peer.id === leaver.session)?.faces ?? []);
    const keeper = keeperOf({
      leaver: { ...leaver, faces },
      how: leaver.how,
      url: canvas,
      me: { session: self },
      remaining,
    });
    if (keeper !== "me") return;
    const spot = call.spots(selector.url)[leaver.key];
    if (!spot) return;
    const details = personDetails(leaver.session, leaver.key);
    const leftAt = Date.now();
    const frame = leaver.how === "hang-up" && leaver.session === self ? frameNow(leaver.session) : lastFrame(leaver.session);
    keepStill(selector, { key: leaver.key, session: leaver.session, ...details, spot, leftAt }, frame);
  });
  return () => {
    stopTracking();
    releaseDoodles();
    stopLeaving();
    const rest = holding.get(canvas).filter((other) => other !== mine);
    if (rest.length) holding.set(canvas, rest);
    else holding.delete(canvas);
  };
}

// how long a still's points are waited for: past it, it's kept with none
// (the face model never loaded, say), rather than never kept at all
const POINTS_WAIT = 2500;

/** `pointsOfPicture(frame)`, or null if it's not there in POINTS_WAIT */
function pointsInTime(frame) {
  let timer;
  return Promise.race([
    pointsOfPicture(frame),
    new Promise((resolve) => (timer = setTimeout(() => resolve(null), POINTS_WAIT))),
  ]).finally(() => clearTimeout(timer));
}

/** the still of a leaver: its picture as a png, and where its face is, then onLeft */
async function keepStill(selector, left, frame) {
  let picture = null;
  let points = null;
  try {
    if (frame) {
      picture = await new Promise((resolve) => frame.toBlob(resolve, "image/png"));
      points = await pointsInTime(frame);
    }
  } catch (error) {
    console.warn("[call] a leaver's still couldn't be read", error);
  }
  try {
    selector.onLeft({ ...left, picture, points });
  } catch (error) {
    console.warn("[call] call-face-points' onLeft threw", error);
  }
}

/** answer `event` with `read()` now and whenever it changes, till it's unsubscribed */
function answer(event, read, hold) {
  accept(event, (respond) => {
    const release = hold();
    const dispose = createRoot((dispose) => {
      createEffect(() => respond(read()));
      return dispose;
    });
    return () => {
      dispose();
      release();
    };
  });
}

// however many providers a page has, the sounds play once
let chiming = null;
let chimers = 0;
function holdChimes() {
  if (chimers++ === 0) chiming = chimes();
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    if (--chimers === 0) {
      chiming();
      chiming = null;
    }
  };
}

export function CallProvider(element) {
  // what each doc mounted inside holds: by room id, a release each time
  const mounts = new Map();

  function hold(url) {
    const id = roomUrl(url);
    if (!id) return;
    if (!mounts.has(id)) mounts.set(id, []);
    mounts.get(id).push(hearRoom(id, { onScreen: true }));
  }

  function onMounted(event) {
    if ("url" in (event.detail ?? {})) hold(event.detail.url);
  }

  function onUnmounted(event) {
    const id = "url" in (event.detail ?? {}) ? roomUrl(event.detail.url) : null;
    const held = id && mounts.get(id);
    if (!held) return;
    held.pop()();
    if (!held.length) mounts.delete(id);
  }

  function onSubscribe(event) {
    const selector = event.detail?.selector ?? {};
    switch (selector.type) {
      case CALL:
        return answer(
          event,
          () => roomState(selector.url),
          () => {
            const unhear = hearRoom(selector.url);
            const unanswer = selector.answers ? holdAnswering(selector.url) : () => {};
            return () => {
              unanswer();
              unhear();
            };
          },
        );
      case CALL_ROOM:
        return answer(
          event,
          () => roomState(selector.url),
          () => hearRoom(selector.url, { onScreen: true, name: selector.name }),
        );
      case CALL_NOW:
        // (it holds nothing: the room your call's in is heard already)
        return answer(event, () => ({ room: call.get()?.room ?? null }), () => () => {});
      case CALL_FACES:
        return answer(event, () => facesState(selector.url), () => holdFaces(selector.url));
      case CALL_VIDEO:
        return answer(
          event,
          () => ({ wanted: call.videoWanted() }),
          () => holdVideoSpot({ showing: !!selector.showing }),
        );
      case CALL_CONTROLS:
        return answer(event, () => call.controls(), () => () => {});
      case CALL_MEDIA: {
        const onMedia = selector.onMedia;
        if (typeof onMedia !== "function") return;
        // (the media's handed over as it changes, directly: the answer's
        // only that it's being)
        return answer(
          event,
          () => ({ listening: true }),
          () =>
            createRoot((dispose) => {
              createEffect(() => {
                const media = call.media();
                try {
                  onMedia(media);
                } catch (error) {
                  console.warn("[call] call-media's listener threw", error);
                }
              });
              return dispose;
            }),
        );
      }
      case CALL_FACE_POINTS: {
        const { onPoints, onLeft } = selector;
        if (typeof onPoints !== "function" || typeof onLeft !== "function") return;
        return answer(
          event,
          () => ({ tracking: true }),
          () => holdFacePoints(selector),
        );
      }
      case CALL_MIC:
        if (typeof selector.process !== "function") return;
        return answer(event, () => ({ processing: true }), () => onMic(selector.process));
    }
  }

  // one of what's chosen, set (an event: {action: "set", key, value})
  const SETTERS = {
    send: (value) => setQuality("send", value),
    receive: (value) => setQuality("receive", value),
    prefer: setPrefer,
    noise: setNoise,
    faces: setFaces,
    mic: (value) => setDevice("audio", value),
    camera: (value) => setDevice("video", value),
  };

  function onCall(event) {
    const { action, url, at, key, value, id, on, spots } = event.detail ?? {};
    if (action === "ask") ask(url, { at: at ?? null });
    else if (action === "hang-up") hangUp();
    else if (action === "set") SETTERS[key]?.(value);
    else if (action === "hint") setHint(value ?? null);
    else if (action === "sharp") toggleSharp(id);
    else if (action === "mic") setMic(!!on);
    else if (action === "camera") setCamera(!!on);
    else if (action === "screen") (on ? startScreen : stopScreen)();
    else if (action === "place-faces") placeFaces(url, spots);
  }

  // what floats: the question, faces, and whoever's on the stage, in a layer
  // of their own (each its own popover, over the frame)
  const layer = document.createElement("div");
  layer.className = "patchwork-call";
  element.append(layer);
  // the sounds of people coming and going (one frame, one set of them)
  const stopChimes = holdChimes();
  // picture in picture, as you leave the tab while you're in a call
  const stopPip = holdPip(element);
  const unrender = render(() => {
    // passed as it is: html calls it for the prop (a getter). wrapped in
    // another function, the prop would be this, not the box
    const area = stageArea(element, () => !!call.get());
    return html`<${CallQuestion} /><${CallFloating} area=${area} /><${CallStage} area=${area} />`;
  }, layer);

  element.addEventListener("patchwork:mounted", onMounted);
  element.addEventListener("patchwork:unmounted", onUnmounted);
  element.addEventListener("patchwork:subscribe", onSubscribe);
  element.addEventListener(CALL_EVENT, onCall);
  // what was mounted before this was (it was loaded late, or swapped in
  // anew): on screen already, and unmounted like the rest later
  for (const view of element.querySelectorAll("patchwork-view[doc-url]")) hold(view.getAttribute("doc-url"));

  return () => {
    element.removeEventListener("patchwork:mounted", onMounted);
    element.removeEventListener("patchwork:unmounted", onUnmounted);
    element.removeEventListener("patchwork:subscribe", onSubscribe);
    element.removeEventListener(CALL_EVENT, onCall);
    for (const held of mounts.values()) for (const release of held) release();
    mounts.clear();
    unrender();
    stopChimes();
    stopPip();
    layer.remove();
  };
}
