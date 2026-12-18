// a call, in a room: everyone in it sees and hears everyone else, over
// webrtc. a room is a doc (or, one day, a key: room.js), and what's needed to
// connect (offers, answers, candidates) goes over its channel (channel.js),
// the doc's ephemeral messages. made from lattice's call (its wm/call), made
// from patchwork's call experiment (its call-session.js)
//
// there's one call at a time in a tab, and it carries on as you go from doc
// to doc, until you hang up. whoever's in one says so every few seconds, and
// straight away when anyone arrives (their hello), so everyone in the room
// knows there's a call on, in it or not
//
// each pair connects once: the one whose id sorts later offers, with a
// transceiver each for sound, for pictures and for a screen being shared
// (SLOTS), and the other answers. turning a camera on or off, changing mic,
// or sharing your screen swaps the track in those, so nothing's asked again.
// when a connection fails it's dropped, and made again
import { createRoot, createSignal } from "solid-js";
import { createStore } from "solid-js/store";
import { isValidAutomergeUrl } from "@automerge/automerge-repo/slim";
import { faceFrom, watchFace } from "./face.js";
import { lasting } from "./lasting.js";
import { isKeyRoom, pageRepo, roomUrl } from "./room.js";
import { openChannel } from "./channel.js";
import { callToRejoin, forgetCall, keepCall, leavingCall } from "./rejoin.js";
import { listen } from "./speaking.js";
import { createLayout, layoutFrom, spotKey } from "./layout.js";
import { haveModel, isNoise, loadModel, suppressed } from "./noise.js";
import {
  HINTS,
  PREFER,
  STRAIN_MOST,
  askFor,
  captureFor,
  degradeFor,
  isPrefer,
  isQuality,
  seenStep,
  sendFor,
} from "./sizes.js";
import { measureFaces, worthSaying } from "./seen.js";
import { onPipChange, pipWindow } from "./pip.js";
import * as effects from "./effects.js";

// (lattice's name for it: its calls and these hear each other)
export const KEY = "lattice-wm:call";
// lattice's presence says this arriving, and so is answered too
const LATTICE_HELLO = "lattice-wm:hello?";
const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  // over tcp too: some networks (schools) let no udp out at all
  {
    urls: ["turn:sync3.automerge.org:3478", "turn:sync3.automerge.org:3478?transport=tcp"],
    username: "inkandswitch",
    credential: "insecure",
  },
];
// saying you're in it
const HERE_EVERY = 3000;
// how often how big everyone's shown is looked at (seen.js)
const LOOK_EVERY = 600;
// your tab hidden this long, you're not looking: everyone sends you a frame a
// second. (any less, and a moment somewhere else would empty their faces)
const AWAY_AFTER = 5000;
// and forgotten after this long without
const GONE_AFTER = 12000;
// a connection that's only interrupted gets this long to come back
const INTERRUPTED_FOR = 8000;

// what each of a connection's transceivers carries, in the order they're made
const SLOTS = ["audio", "video", "screen"];
const slotOf = (pc, transceiver) => SLOTS[pc.getTransceivers().indexOf(transceiver)];
// a connection's screen's transceiver, or null (one made before there was one)
const screenOf = (pc) => {
  const transceiver = pc.getTransceivers()[SLOTS.indexOf("screen")];
  return transceiver && !transceiver.stopped ? transceiver : null;
};

const string = (value) => (value == null ? "" : String(value));
const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);

// ── what's remembered, in this browser ──────────────────────────────────

// where faces are: floating over everything, or in the sidebar (call-video,
// where a frame can show it)
export const FACES = [
  ["floating", "floating"],
  ["sidebar", "in the sidebar"],
];
// its own, not lattice's (lattice-wm:call): the same choice can mean a
// different place in another frame, and lattice may share the origin
const SETTINGS_KEY = "patchwork-call:settings";
function readSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
    return isObject(saved) ? saved : {};
  } catch {
    return {};
  }
}
function writeSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {}
}

// ── the state, for anything to show ─────────────────────────────────────
//
// it's the page's (../lasting.js), as the session is: a dev server's changes
// are swapped in by importing this again (lattice/dev-swap.js), and the new
// version shows, and hangs up, the call the old one's in. what an old
// version's set going (its listeners, its timers) carries on running its own
// code till the call ends: changes here are for the next one

const {
  state,
  setState,
  settings,
  setSettings,
  heard,
  setHeard,
  version,
  bump,
  asking,
  setAsking,
  rooms,
  setRooms,
  titles,
  setTitles,
  problem,
  setProblem,
  videoSpots,
  setVideoSpots,
  videoShown,
  setVideoShown,
} = lasting("patchwork-call:state", () => createRoot(() => {
    const saved = readSettings();
    const [state, setState] = createStore({
      // the call you're in: {room, name, id, mic, camera, joining, problem}
      call: null,
      // everyone else in it, by their id: {id, peer, contact, name, colour,
      // avatar, mic, camera, connection}
      peers: {},
    });
    const [settings, setSettings] = createStore({
      faces: saved.faces === "sidebar" ? "sidebar" : "floating",
      camera: string(saved.camera),
      mic: string(saved.mic),
      // what's done about the noise round your voice (noise.js): DeepFilterNet,
      // with the browser's while it's downloading or if it can't be had
      noise: isNoise(saved.noisePicked) ? saved.noisePicked : "deepfilternet",
      // what you picked for it, if you did: only that's saved. (it's not
      // saved as noise, which held the browser's, the old default, for
      // anyone who'd saved anything else, and held it after DeepFilterNet
      // was too much just once)
      noisePicked: isNoise(saved.noisePicked) ? saved.noisePicked : undefined,
      // which video effect (effects.js) is drawn on your camera: a plugin's
      // id, or "off"
      effect: string(saved.effect) || "off",
      floating: isObject(saved.floating) ? saved.floating : {},
      // how much video you send, and want from everyone else (sizes.js)
      send: isQuality(saved.send) ? saved.send : "full",
      receive: isQuality(saved.receive) ? saved.receive : "full",
      // what gives, when it's struggling (sizes.js PREFER)
      prefer: isPrefer(saved.prefer) ? saved.prefer : "balanced",
    });
    // who's heard to be on a call, in each room heard: {[room]: {[id]: {who, at}}}
    const [heard, setHeard] = createStore({});
    // streams change in place: this says they have
    const [version, setVersion] = createSignal(0);
    // a call to ask about, because something was pressed: {url, at: {x, y}}
    const [asking, setAsking] = createSignal(null);
    // the rooms heard, by id: {onScreen: how many say it's on screen, names:
    // what they call it, latest last}
    const [rooms, setRooms] = createStore({});
    // what each doc room's doc is called, by id, once it's known
    const [titles, setTitles] = createStore({});
    // what went wrong outside a call (joining one that can't be reached)
    const [problem, setProblem] = createSignal(null);
    // how many places can show the video (call-video), and how many are
    // showing it now
    const [videoSpots, setVideoSpots] = createSignal(0);
    const [videoShown, setVideoShown] = createSignal(0);
    return {
      state,
      setState,
      settings,
      setSettings,
      heard,
      setHeard,
      version,
      bump: () => setVersion((n) => n + 1),
      asking,
      setAsking,
      rooms,
      setRooms,
      titles,
      setTitles,
      problem,
      setProblem,
      videoSpots,
      setVideoSpots,
      videoShown,
      setVideoShown,
    };
  }));

function saveSettings() {
  writeSettings({
    faces: settings.faces,
    camera: settings.camera,
    mic: settings.mic,
    noisePicked: settings.noisePicked,
    effect: settings.effect,
    floating: settings.floating,
    send: settings.send,
    receive: settings.receive,
    prefer: settings.prefer,
  });
}

// the session: what isn't for showing. {session} so every version of this
// has the same one
const live = lasting("patchwork-call:session", () => ({ session: null }));

// whose face fills the panes (their id, "me", or null), and whether it fills
// the screen. a lasting of its own, not more of the state's above: a page that
// swaps in a new version keeps the state it made, with nothing added since
const view = lasting("patchwork-call:view", () =>
  createRoot(() => {
    const [stage, setStage] = createSignal(null);
    const [full, setFull] = createSignal(false);
    return { stage, setStage, full, setFull };
  }),
);
// what of theirs fills the panes: {screen} (whether it's their screen, not
// their face), or null. of its own, for the same reason
const filled = lasting("patchwork-call:filled", () =>
  createRoot(() => {
    const [fill, setFill] = createSignal(null);
    return { fill, setFill };
  }),
);

// whose video you want in full, whatever you want from everyone else
// (alt clicking their face: toggleSharp): their ids. of its own, as above
const sharpness = lasting("patchwork-call:sharp", () =>
  createRoot(() => {
    const [sharp, setSharp] = createSignal([]);
    return { sharp, setSharp };
  }),
);

// what's done with your camera and mic, beyond what's chosen: a contentHint
// for a moment (setHint: something's seen a page held up), how much the
// computer's struggling (strain: steps, sizes.js), what's captured now, and
// what your mic goes through before it's sent (onMic). of its own, as above
const media = lasting("patchwork-call:media", () =>
  createRoot(() => {
    const [hint, setHint] = createSignal(null);
    const [strain, setStrain] = createSignal(0);
    const [captured, setCaptured] = createSignal(null);
    return { hint, setHint, strain, setStrain, captured, setCaptured, processes: [] };
  }),
);

// the layout the call's faces are placed in (layout.js), once you're in a call,
// and the docs something's showing faces on now (holdFaces): by room id, how
// many hold it. a lasting of its own, for the same reason
const placing = lasting("patchwork-call:placing", () =>
  createRoot(() => {
    const [layout, setLayout] = createSignal(null);
    const [shown, setShown] = createSignal({});
    return { layout, setLayout, shown, setShown };
  }),
);

// ── who you are ─────────────────────────────────────────────────────────

const myContact = () => {
  const account = globalThis.accountDocHandle ?? globalThis.patchwork?.account;
  const url = string(account?.doc()?.contactUrl);
  return isValidAutomergeUrl(url) ? url : "";
};

async function whoAmI(repo) {
  const contactUrl = myContact();
  const who = { contact: contactUrl, name: "anonymous", colour: "", avatar: "" };
  if (!contactUrl || !repo) return who;
  try {
    const doc = (await repo.find(contactUrl)).doc();
    const registered = doc?.type === "registered";
    who.name = (registered && string(doc.name)) || "anonymous";
    who.colour = string(doc?.color);
    who.avatar = (registered && string(doc.avatarUrl)) || "";
  } catch {}
  return who;
}

// what someone said of themselves
function whoFrom(value) {
  if (!isObject(value)) return null;
  return {
    contact: isValidAutomergeUrl(string(value.contact)) ? string(value.contact) : "",
    name: string(value.name).slice(0, 200) || "anonymous",
    colour: string(value.colour).slice(0, 100),
    avatar: isValidAutomergeUrl(string(value.avatar)) ? string(value.avatar) : "",
  };
}

// ── hearing who's on a call in a room, in it or not ─────────────────────

const listening = new Map(); // room id → how many are hearing it
let pruning = null;

function prune() {
  const now = Date.now();
  for (const [room, people] of Object.entries(heard)) {
    for (const [id, person] of Object.entries(people ?? {})) {
      if (now - person.at > GONE_AFTER) setHeard(room, id, undefined);
    }
  }
}

// hear the calls on `channel` (channel.js). returns a way to stop
function hearCalls(channel) {
  const url = channel.id;
  function onMessage(event) {
    const message = event.message;
    if (!isObject(message) || !(KEY in message)) return;
    const from = string(message.from);
    if (!from || from === live.session?.id) return;
    if (message[KEY] === "bye") {
      // (someone never heard here: nothing to forget)
      if (heard[url]?.[from]) setHeard(url, from, undefined);
      return;
    }
    if (message[KEY] !== "here") return;
    const who = whoFrom(message.who);
    if (!who) return;
    if (!heard[url]) setHeard(url, {});
    setHeard(url, from, {
      who,
      peer: string(event.senderId),
      mic: !!message.mic,
      camera: !!message.camera,
      layout: layoutFrom(message.layout) ?? "",
      at: Date.now(),
    });
  }
  channel.on(onMessage);
  pruning ??= setInterval(prune, 2000);
  listening.set(url, (listening.get(url) ?? 0) + 1);
  return () => {
    channel.off(onMessage);
    const count = listening.get(url) - 1;
    if (count > 0) listening.set(url, count);
    else listening.delete(url);
    if (!listening.size) {
      clearInterval(pruning);
      pruning = null;
    }
  };
}

/** who's on a call in the room at `url`, apart from you: [{id, who, peer, mic, camera}] */
export function onCallIn(url) {
  return Object.entries(heard[url] ?? {})
    .filter(([id, person]) => person && id !== state.call?.id)
    .map(([id, { who, peer, mic, camera, layout }]) => ({ id, who, peer, mic, camera, layout }));
}

// ── the rooms heard ─────────────────────────────────────────────────────
//
// each place that wants a room heard holds it (hearRoom), and lets go: the
// room's heard while anything holds it. some say it's on screen (a doc
// that's mounted, a room a frame says is where you are): those are the
// rooms you're asked about (call.rooms), and the ones rejoined after a
// reload. some give it a name

const hearing = new Map(); // room id → {holds, stop}

/**
 * hear the calls in the room `url` names (a doc's url, any version of it;
 * or a key room, which hears nothing yet) until the function this returns
 * is called. `onScreen`: it's where you are. `name`: what it's called, while
 * this holds it
 */
export function hearRoom(url, { onScreen = false, name = "" } = {}) {
  const id = roomUrl(url);
  if (!id) return () => {};
  let entry = hearing.get(id);
  if (!entry) {
    entry = { holds: 0, stop: null };
    hearing.set(id, entry);
    openChannel(id).then((channel) => {
      if (!channel || hearing.get(id) !== entry) return;
      const unhear = hearCalls(channel);
      // its title, kept as it's renamed while it's heard
      const unwatch = channel.watchTitle((title) => setTitles(id, title));
      entry.stop = () => {
        unhear();
        unwatch();
      };
      // anyone in a call here: say so now, not in a few seconds
      channel.send({ [KEY]: "hello" });
    });
  }
  entry.holds++;
  name = string(name);
  setRooms(id, (was) => ({
    onScreen: (was?.onScreen ?? 0) + (onScreen ? 1 : 0),
    names: name ? [...(was?.names ?? []), name] : (was?.names ?? []),
  }));
  if (onScreen && rooms[id].onScreen === 1) rejoin(id);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    setRooms(id, (was) => {
      const names = [...was.names];
      if (name) names.splice(names.lastIndexOf(name), 1);
      return { onScreen: was.onScreen - (onScreen ? 1 : 0), names };
    });
    entry.holds--;
    if (entry.holds > 0) return;
    hearing.delete(id);
    entry.stop?.();
    setRooms(id, undefined);
  };
}

// ── what answers ────────────────────────────────────────────────────────
//
// the places showing a way to join a room's call (the doc-title button for
// its doc, the control panel for every room on screen) say so while they
// do, so anything else that could (a canvas, ringing) knows it needn't. by
// room id, or "*" for every room, how many hold it. a lasting of its own,
// as placing's is

const answering = lasting("patchwork-call:answering", () =>
  createRoot(() => {
    const [held, setHeld] = createSignal({});
    return { held, setHeld };
  }),
);

/**
 * something's showing a way to join the call in the room `url` names
 * ("*": in every room on screen) until the function this returns is called
 */
export function holdAnswering(url) {
  const id = url === "*" ? "*" : roomUrl(url);
  if (!id) return () => {};
  answering.setHeld((was) => ({ ...was, [id]: (was[id] ?? 0) + 1 }));
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    answering.setHeld((was) => {
      const { [id]: n, ...rest } = was;
      return n > 1 ? { ...rest, [id]: n - 1 } : rest;
    });
  };
}

/** whether something's showing a way to join the call in the room `url` names (holdAnswering) */
export function answered(url) {
  const id = roomUrl(url);
  const held = answering.held();
  return !!id && (held[id] > 0 || held["*"] > 0);
}

// the page was reloaded in a call in `id`: back in it, as you were
function rejoin(id) {
  if (live.session) return;
  const back = callToRejoin(id);
  if (!back) return;
  forgetCall();
  join(id, { video: back.camera }).then(() => {
    if (!back.mic) setMic(false);
  });
}

/**
 * ask whether to call (or join the one on) in the room `url` names: `at` is
 * where the question goes ({x, y}, its top left). only for what's pressed
 */
export function ask(url, { at = null } = {}) {
  const id = roomUrl(url);
  if (id) setAsking({ url: id, at });
}

/**
 * a place that can show the video (call-video) is there, till the function
 * this returns is called: faces can be "in the sidebar" while one is.
 * `showing`: it's on screen now (a tab that's open). faces in the sidebar
 * float meanwhile, wherever nothing's showing them
 */
export function holdVideoSpot({ showing = false } = {}) {
  setVideoSpots((n) => n + 1);
  if (showing) setVideoShown((n) => n + 1);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    setVideoSpots((n) => n - 1);
    if (showing) setVideoShown((n) => n - 1);
  };
}

// ── media ───────────────────────────────────────────────────────────────

// the mic's processing, said outright rather than left to the browser:
// echo cancelling and levelling always, its noise suppression only when
// it's what's chosen (DeepFilterNet wants the mic as it is)
const constraint = (kind, device, noiseSuppression) => {
  const picked = device ? { deviceId: { exact: device } } : {};
  if (kind !== "audio") return device ? picked : true;
  return { ...picked, echoCancellation: true, autoGainControl: true, noiseSuppression };
};

async function getTrack(kind, { noiseSuppression = true } = {}) {
  const device = kind === "audio" ? settings.mic : settings.camera;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ [kind]: constraint(kind, device, noiseSuppression) });
    return stream.getTracks()[0] ?? null;
  } catch (error) {
    // the one picked isn't there any more: any will do
    if (device && error?.name === "OverconstrainedError") {
      try {
        const any = constraint(kind, "", noiseSuppression);
        return (await navigator.mediaDevices.getUserMedia({ [kind]: any })).getTracks()[0] ?? null;
      } catch {}
    }
    console.warn(`[call] no ${kind}`, error);
    return null;
  }
}

// your camera, with the video effect that's on drawn on it (effects.js). with
// none on, or none that can be (this browser can't, the plugin's gone, it won't
// start), it's the camera as it is
async function getVideo() {
  const raw = await getTrack("video");
  const wanted = settings.effect;
  if (!raw || wanted === "off" || !effects.supported()) return raw;
  try {
    const effect = await effects.find(wanted);
    if (!effect) return raw;
    return effects.processed(raw, effect, { onProblem: effectProblem });
  } catch (error) {
    console.warn("[call] couldn't start the video effect", error);
    if (live.session) setState("call", "problem", "couldn't start the video effect");
    return raw;
  }
}

// the effect said something's wrong: said to you, and if it can't go on,
// it's off, and your camera's as it is
function effectProblem(text, { drop }) {
  if (!live.session) return;
  setState("call", "problem", text);
  if (drop && settings.effect !== "off") setEffect("off");
}

// your mic, the noise round it dealt with as settings.noise says. with
// DeepFilterNet not downloaded yet, it's the browser's suppression till it
// is: it's downloaded meanwhile, and then the mic's taken again (refreshMic)
async function getAudio() {
  const mode = settings.noise;
  if (mode !== "deepfilternet") return getTrack("audio", { noiseSuppression: mode === "browser" });
  if (!(await haveModel())) {
    loadModel().then(
      () => settings.noise === "deepfilternet" && refreshMic(),
      (error) => console.warn("[call] couldn't get DeepFilterNet", error),
    );
    return getTrack("audio", { noiseSuppression: true });
  }
  const raw = await getTrack("audio", { noiseSuppression: false });
  if (!raw) return null;
  try {
    return await suppressed(raw, {
      // this computer can't keep up: the browser's, then
      onOverload: () => {
        if (!live.session) return;
        setState("call", "problem", "DeepFilterNet's too much for this computer: using the browser's");
        // for now, not saved: DeepFilterNet again next time
        setSettings("noise", "browser");
        refreshMic();
      },
    });
  } catch (error) {
    console.warn("[call] couldn't start DeepFilterNet", error);
    raw.stop();
    if (live.session) setState("call", "problem", "couldn't start DeepFilterNet: using the browser's");
    return getTrack("audio", { noiseSuppression: true });
  }
}

// your mic as it's sent: as settings.noise says (getAudio), then through
// whatever's asked to go over it (onMic), each in turn
async function getMic() {
  let track = await getAudio();
  for (const process of [...media.processes]) {
    if (!track) break;
    track = await through(process, track);
  }
  return track;
}

// `track` through `process`: what it gives (a track, or {track, stop}),
// which, stopped, stops what it was given too. if it fails, or gives
// nothing, the mic's as it was
async function through(process, input) {
  try {
    const out = await process(input);
    const track = out?.kind ? out : out?.track;
    if (!track?.kind || track === input) return input;
    const done = out?.track ? out.stop : null;
    const stop = track.stop.bind(track);
    track.stop = () => {
      stop();
      try {
        done?.();
      } catch {}
      input.stop();
    };
    return track;
  } catch (error) {
    console.warn("[call] something going over your mic failed", error);
    return input;
  }
}

/**
 * `process` (your mic track → a track, or {track, stop}, or a promise of
 * either) goes over your mic before it's sent, after the noise is dealt
 * with, from now till what this returns is called. the mic's taken again
 * each time, a moment's quiet
 */
export function onMic(process) {
  if (typeof process !== "function") return () => {};
  media.processes.push(process);
  refreshMic();
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const at = media.processes.indexOf(process);
    if (at >= 0) media.processes.splice(at, 1);
    refreshMic();
  };
}

// your mic taken again (a different one, or dealt with differently), in
// place of the one you had, muted or not as that was
async function refreshMic() {
  const now = live.session;
  if (!now || state.call?.joining) return;
  // the old one goes first: chrome gives a second track on a mic the first
  // one's processing, whatever it asks for, so the new one would come with
  // the browser's noise suppression still on (or still off). there's a
  // moment's quiet, as it's swapped
  trackOf("audio")?.stop();
  const track = await getMic();
  if (live.session !== now || !track) return track?.stop();
  track.enabled = state.call.mic;
  useTrack("audio", track);
}

/** what's done about the noise round your voice: "browser", "deepfilternet" or "none" (noise.js) */
export function setNoise(mode) {
  if (!isNoise(mode)) return;
  setSettings("noisePicked", mode);
  saveSettings();
  if (settings.noise === mode) return;
  setSettings("noise", mode);
  // downloaded now, chosen out of a call, so it's ready for the next
  if (mode === "deepfilternet" && !live.session) loadModel().catch(() => {});
  refreshMic();
}

const trackOf = (kind) => live.session?.local.getTracks().find((track) => track.kind === kind) ?? null;

// put `track` (or none) in as yours of its kind, everywhere it goes
function useTrack(kind, track) {
  const old = trackOf(kind);
  if (old === track) return;
  if (old) {
    live.session.local.removeTrack(old);
    old.stop();
  }
  if (track) live.session.local.addTrack(track);
  // the face is looked for in the camera itself, not what's drawn on it
  if (kind === "video") watchMine(track?.source ?? track);
  if (kind === "audio") listenMine(track);
  // another camera can be another size, and wants the same hint
  if (kind === "video") {
    hintCamera();
    queueMicrotask(tuneVideo);
  }
  for (const peer of live.session.peers.values()) {
    for (const transceiver of peer.pc.getTransceivers()) {
      if (slotOf(peer.pc, transceiver) === kind && !transceiver.stopped) {
        transceiver.sender.replaceTrack(track).catch((error) => console.warn("[call] couldn't swap a track", error));
      }
    }
  }
  bump();
}

// whether you're speaking, from your mic (speaking.js)
function listenMine(track) {
  const now = live.session;
  now.stopLevel?.();
  now.stopLevel = null;
  setState("call", "speaking", false);
  if (!track) return;
  now.stopLevel = listen(new MediaStream([track]), (speaking) => {
    if (live.session === now) setState("call", "speaking", speaking);
  }, "me");
}

// your face, in your camera's pictures (face.js), while it's on: said to
// everyone as it moves
function watchMine(track) {
  live.session.stopFace?.();
  live.session.stopFace = null;
  setState("call", "face", null);
  if (!track) return;
  live.session.stopFace = watchFace(new MediaStream([track]), (face) => {
    if (!live.session) return;
    setState("call", "face", face);
    send({ [KEY]: "face", face });
  });
}

// ── joining, and hanging up ─────────────────────────────────────────────

/**
 * join the call in the room `url` names, or start one: `video` says
 * whether with your camera. one that can't be reached says so
 * (call.problem), and you're left as you were
 */
export async function join(url, { video = false } = {}) {
  setProblem(null);
  const roomId = roomUrl(url);
  if (live.session && live.session.room.id === roomId) return;
  const room = roomId ? await openChannel(roomId) : null;
  if (!room) {
    setProblem(isKeyRoom(roomId) ? "calls over a key aren't available yet" : "couldn't reach that doc");
    return;
  }
  if (live.session?.room.id === roomId) return;
  hangUp();
  const repo = pageRepo();
  const id = crypto.randomUUID();
  const now = {
    id,
    room,
    local: new MediaStream(),
    peers: new Map(),
    pendingIce: new Map(),
    who: { contact: myContact(), name: "anonymous", colour: "", avatar: "" },
    timers: [],
    dead: false,
  };
  live.session = now;
  now.layout = createLayout({ repo, onUrl: sayHere });
  placing.setLayout(now.layout);
  setState({ call: { room: roomId, name: call.nameOf(roomId), id, mic: true, camera: !!video, joining: true, problem: null }, peers: {} });

  // your name and face, when your contact's found: it's said again then,
  // if it wasn't in time to say at first
  const who = whoAmI(repo).then((who) => {
    if (now.dead) return;
    now.who = who;
    bump();
    sayHere();
  });
  const [audio, camera] = await Promise.all([
    getMic(),
    video ? getVideo() : null,
    Promise.race([who, new Promise((resolve) => setTimeout(resolve, 800))]),
  ]);
  if (now.dead) {
    audio?.stop();
    camera?.stop();
    return;
  }
  if (audio) now.local.addTrack(audio);
  if (camera) now.local.addTrack(camera);
  if (camera) watchMine(camera.source ?? camera);
  if (camera) hintCamera();
  if (audio) listenMine(audio);
  const problem = !audio ? (video && !camera ? "no mic or camera" : "no mic") : video && !camera ? "no camera" : null;
  setState("call", { joining: false, camera: !!camera, mic: !!audio, problem });
  bump();

  // what's set going is kept with the session, so any version of this can
  // stop it (see the state, above)
  now.onMessage = onMessage;
  room.on(now.onMessage);
  sayHere();
  // whoever's been heard on it already: no waiting till they say so again
  for (const person of onCallIn(roomId)) onHere(person.id, person.peer, person);
  now.timers.push(setInterval(sayHere, HERE_EVERY));
  now.timers.push(setInterval(forgetGone, GONE_AFTER / 3));
  watchSeen(now);
  watchStrain(now);
  // the effect that's chosen, from a package that's loaded after the camera
  // was taken (a reload rejoins before every package is in): on, once it's in
  if (effects.supported()) now.stopEffects = effects.watch(effectTurnedUp);
  // the page going (a reload, say): you're back in it if it's back soon
  now.onPageHide = () => hangUp({ rejoin: true });
  addEventListener("pagehide", now.onPageHide);
  rememberCall();
}

/**
 * leave the call you're in. `rejoin`: it's the page going, so it's to be
 * joined again if the page comes back soon (rejoin.js)
 */
export function hangUp({ rejoin = false } = {}) {
  const now = live.session;
  if (!now) return;
  // heard first, while your camera's still on to be kept
  leaving({ session: now.id, key: call.personKey("me"), how: rejoin === true ? "page" : "hang-up" });
  now.dead = true;
  live.session = null;
  if (rejoin === true) leavingCall();
  else forgetCall();
  removeEventListener("pagehide", now.onPageHide);
  document.removeEventListener("visibilitychange", now.onVisibility);
  now.offPip?.();
  clearTimeout(now.awayTimer);
  now.timers.forEach(clearInterval);
  now.layout?.close();
  placing.setLayout(null);
  now.room.off(now.onMessage);
  try {
    now.room.send({ [KEY]: "bye", from: now.id, rejoin: rejoin === true });
  } catch {}
  for (const id of [...now.peers.keys()]) drop(id, now);
  now.stopFace?.();
  now.stopEffects?.();
  now.stopLevel?.();
  for (const track of now.local.getTracks()) track.stop();
  now.screen?.stop();
  closeStage();
  sharpness.setSharp([]);
  media.setStrain(0);
  media.setHint(null);
  media.setCaptured(null);
  setState({ call: null, peers: {} });
  bump();
}

// how much of everyone else you show (seen.js), told as it changes: each of
// them sends you no more than that. your tab hidden a while, nothing's
// shown: a frame a second. back, it's said at once. the picture in picture
// (pip.js) open, you're looking at what's in it, the tab hidden or not
function watchSeen(now) {
  now.seen = {};
  let before = null;
  const hidden = () => document.visibilityState === "hidden";
  const looking = () => !hidden() || !!pipWindow();
  const look = () => {
    if (now.dead || now.away || live.session !== now) return;
    const pip = pipWindow()?.document;
    const measured = measureFaces(pip ? (hidden() ? [pip] : [document, pip]) : [document]);
    const steps = {};
    const dpr = globalThis.devicePixelRatio || 1;
    for (const id of now.peers.keys()) steps[id] = seenStep(measured[id], dpr);
    if (worthSaying(now.seen, steps, before)) {
      now.seen = steps;
      tellAll();
    }
    before = steps;
  };
  now.timers.push(setInterval(look, LOOK_EVERY));
  now.onVisibility = () => {
    clearTimeout(now.awayTimer);
    if (!looking()) {
      now.awayTimer = setTimeout(() => {
        if (now.dead || looking()) return;
        now.away = true;
        now.seen = Object.fromEntries([...now.peers.keys()].map((id) => [id, 0]));
        tellAll();
      }, AWAY_AFTER);
    } else if (now.away) {
      now.away = false;
      before = null;
      look();
    }
  };
  document.addEventListener("visibilitychange", now.onVisibility);
  now.offPip = onPipChange(now.onVisibility);
}

// the call you're in, as it is now, kept in the tab for after a reload
function rememberCall() {
  const call = state.call;
  if (!live.session || !call || call.joining) return;
  keepCall({ room: call.room, camera: call.camera, mic: call.mic });
}

/** your mic, on or off */
export function setMic(on) {
  if (!live.session || state.call?.joining) return;
  const track = trackOf("audio");
  if (on && !track) {
    getMic().then((track) => {
      if (!live.session || !track) return setState("call", "problem", "no mic");
      useTrack("audio", track);
      setState("call", { mic: true, problem: null });
      sayHere();
      rememberCall();
    });
    return;
  }
  if (track) track.enabled = on;
  setState("call", "mic", on && !!track);
  sayHere();
  rememberCall();
}

/** your camera, on or off: off, it's let go of (its light goes out) */
export async function setCamera(on) {
  if (!live.session || state.call?.joining) return;
  if (!on) {
    useTrack("video", null);
    setState("call", "camera", false);
    sayHere();
    rememberCall();
    return;
  }
  const now = live.session;
  const track = await getVideo();
  if (live.session !== now) return track?.stop();
  if (!track) return setState("call", "problem", "no camera");
  useTrack("video", track);
  setState("call", { camera: true, problem: null });
  sayHere();
  rememberCall();
}

/** which mic or camera ("audio" or "video") to use: a device id, or "" for any */
export async function setDevice(kind, device) {
  setSettings(kind === "audio" ? "mic" : "camera", string(device));
  saveSettings();
  if (!live.session) return;
  if (kind === "video" && !state.call?.camera) return;
  if (kind === "audio") return refreshMic();
  return refreshCamera();
}

// your camera taken again (a different one, or with another effect on it),
// in place of the one you had
function refreshCamera() {
  const now = live.session;
  if (!now || !state.call?.camera) return;
  // (one at a time: each takes the camera again)
  return (now.refreshingCamera ??= (async () => {
    try {
      const track = await getVideo();
      if (live.session !== now || !track) return track?.stop();
      useTrack("video", track);
    } finally {
      now.refreshingCamera = null;
    }
  })());
}

// the effects there are, changed: the one that's chosen is there now, and
// your camera's going out without it
function effectTurnedUp(list) {
  const now = live.session;
  if (!now || state.call?.joining || !state.call?.camera || settings.effect === "off") return;
  if (trackOf("video")?.setEffect || now.refreshingCamera) return;
  if (list.some((effect) => effect.id === settings.effect)) refreshCamera();
}

/**
 * the video effect drawn on your camera, for everyone to see: the id of a
 * "patchwork:call-effect" plugin (effects.js), or "off"
 */
export async function setEffect(id) {
  id = string(id) || "off";
  // as it is already. but the one that's chosen and isn't on (its package
  // wasn't in yet, say) is put on, chosen again
  if (settings.effect === id && (id === "off" || !state.call?.camera || call.effectOn())) return;
  setSettings("effect", id);
  saveSettings();
  const now = live.session;
  if (!now || !state.call?.camera) return;
  // one already going just draws another: the track's the same
  const going = trackOf("video");
  if (going?.setEffect && id !== "off") {
    const effect = await effects.find(id);
    if (live.session === now && settings.effect === id && effect) return going.setEffect(effect);
  }
  if (live.session === now && settings.effect === id) refreshCamera();
}

/** the mics and cameras there are: {audio: [{id, label}], video: [...]} */
export async function devices() {
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const of = (kind) =>
    all
      .filter((device) => device.kind === kind && device.deviceId)
      .map((device, at) => ({ id: device.deviceId, label: device.label || `${kind === "audioinput" ? "mic" : "camera"} ${at + 1}` }));
  return { audio: of("audioinput"), video: of("videoinput") };
}

/**
 * where faces are shown: "floating", or "sidebar" (the video, call-video),
 * which is only for while something can show it there
 */
export function setFaces(faces) {
  if (faces !== "floating" && faces !== "sidebar") return;
  if (faces === "sidebar" && !call.canShowVideo()) return;
  setSettings("faces", faces);
  saveSettings();
}

/**
 * how much video you send (`which`: "send"), or want sent you ("receive"):
 * `quality`, one of sizes.js's QUALITY. what you want, everyone's told
 */
export function setQuality(which, quality) {
  if ((which !== "send" && which !== "receive") || !isQuality(quality)) return;
  setSettings(which, quality);
  saveSettings();
  if (which === "send") tuneVideo();
  else tellAll();
}

/** what gives when it's struggling: `prefer`, one of sizes.js's PREFER */
export function setPrefer(prefer) {
  if (!isPrefer(prefer)) return;
  setSettings("prefer", prefer);
  saveSettings();
  hintCamera();
  tuneSenders();
}

/**
 * your camera's contentHint for now, over what's chosen (setPrefer), till
 * it's set back (null): "motion", "detail" or "text". for something watching
 * what you're doing, say, that sees a page held up. not remembered
 */
export function setHint(hint) {
  media.setHint(HINTS.includes(hint) ? hint : null);
  hintCamera();
  tuneSenders();
}

/**
 * someone's video (`id`) in full, just for you, or (again) as everyone
 * else's. while anyone's is, everyone else's comes as you've chosen
 * (settings.receive), and if that's full, low: it's theirs that matters
 */
export function toggleSharp(id) {
  if (!id || id === "me") return;
  const now = sharpness.sharp();
  sharpness.setSharp(now.includes(id) ? now.filter((one) => one !== id) : [...now, id]);
  tellAll();
}

/** where someone's floating face is (`key`: call.floatKey's): fractions of the window */
export function setFloating(key, at) {
  setSettings("floating", key, at);
  saveSettings();
}

/** someone's floating face (`key`) put away, or (`at`: where) back */
export function hideFloating(key) {
  setFloating(key, { ...call.settings.floating[key], hidden: true });
}
export function showFloating(key, at) {
  setFloating(key, { ...call.settings.floating[key], ...at, hidden: false });
}

// ── faces placed in a doc (layout.js) ───────────────────────────────────

/**
 * something's showing the faces of the call on the doc `url` names (a canvas)
 * until the function this returns is called. anyone it's placed there
 * (placeFaces) stops floating meanwhile
 */
export function holdFaces(url) {
  const id = roomUrl(url);
  if (!id) return () => {};
  const count = (n) => placing.setShown((was) => ({ ...was, [id]: (was[id] ?? 0) + n }));
  count(1);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    placing.setShown((was) => {
      const { [id]: n, ...rest } = was;
      return n > 1 ? { ...rest, [id]: n - 1 } : rest;
    });
  };
}

/**
 * put faces on the doc `url` names: `spots` by person (call.people's key),
 * each {x, y, size}, or null to take one off. the call's layout is made if
 * there's none. nothing, with no call
 */
export async function placeFaces(url, spots) {
  const id = roomUrl(url);
  const layout = placing.layout();
  if (!id || !layout || !isObject(spots)) return;
  // (a face placed before someone's contact was known is under their call
  // id: placed again under the contact, that one goes)
  const aliases = new Map(call.people().map((person) => [person.key, call.callKey(person.id)]));
  const writes = {};
  for (const [person, spot] of Object.entries(spots)) {
    const alias = aliases.get(person);
    if (alias && alias !== person) writes[spotKey(id, alias)] = null;
    writes[spotKey(id, person)] = spot;
  }
  await layout.set(writes);
}

// ── reading it ──────────────────────────────────────────────────────────

export const call = {
  /** the call you're in, or null: {room, name, id, mic, camera, face, joining, problem} */
  get: () => state.call,
  /** everyone else in it: [{id, peer, contact, name, colour, avatar, mic, camera, face, connection}] */
  peers: () => Object.values(state.peers).filter(Boolean),
  /** someone's pictures and sound (read in an effect: it says when they change) */
  stream(id) {
    version();
    return live.session?.peers.get(id)?.stream ?? null;
  },
  /** someone's screen, while they're sharing it (`id`, or "me"), or null */
  screen(id) {
    version();
    const now = live.session;
    if (!now) return null;
    if (id === "me") {
      if (!now.screen) return null;
      if (now.screenView?.getTracks()[0] !== now.screen) now.screenView = new MediaStream([now.screen]);
      return now.screenView;
    }
    return state.peers[id]?.screen ? (now.peers.get(id)?.screen ?? null) : null;
  },
  /**
   * everything chosen, and what's done about it, as plain data: what's sent
   * and wanted, what gives, noise, faces, which mic and camera, the hint for
   * now, how much the computer's struggling, what's captured, whose video
   * you want in full, and your mic, camera and screen on or off
   */
  controls() {
    const captured = media.captured();
    return {
      send: settings.send ?? "full",
      receive: settings.receive ?? "full",
      prefer: settings.prefer ?? "balanced",
      noise: settings.noise,
      faces: settings.faces,
      camera: settings.camera,
      mic: settings.mic,
      hint: media.hint(),
      strain: media.strain(),
      captured: captured ? { width: captured.width ?? null, height: captured.height ?? null, frameRate: captured.frameRate ?? null } : null,
      sharp: [...sharpness.sharp()],
      on: { mic: !!state.call?.mic, camera: !!state.call?.camera, screen: !!state.call?.screen },
    };
  },
  /**
   * the live media (read in an effect: it says when it changes): your mic as
   * it's sent, your camera, your screen, and everyone else's sound and
   * pictures, by their id
   */
  media() {
    version();
    const now = live.session;
    if (!now) return null;
    return {
      mic: trackOf("audio"),
      camera: trackOf("video"),
      screen: now.screen ?? null,
      peers: Object.fromEntries([...now.peers].map(([id, peer]) => [id, { stream: peer.stream, screen: peer.screen ?? null }])),
    };
  },
  /** whether you want `id`'s video in full (toggleSharp) */
  sharp: (id) => sharpness.sharp().includes(id),
  /** whether what you're sending is drawn on by an effect (settings.effect's) */
  effectOn() {
    version();
    return !!trackOf("video")?.setEffect;
  },
  /** yours */
  local() {
    version();
    return live.session && state.call?.camera ? live.session.local : null;
  },
  /** who you are in it */
  me: () => (live.session ? { ...live.session.who } : null),
  settings,
  /** where faces are: "sidebar" while that's chosen and something can show it, else "floating" */
  mode: () => (settings.faces === "sidebar" && call.canShowVideo() ? "sidebar" : "floating"),
  /** whether something can show the video (call-video): holdVideoSpot */
  canShowVideo: () => videoSpots() > 0,
  /** whether something's showing the video right now */
  videoShowing: () => videoShown() > 0,
  /** whether the video's to be shown: you're in a call, with faces in the sidebar */
  videoWanted: () => !!state.call && call.mode() === "sidebar",
  /** what went wrong outside a call, or null */
  problem,
  /**
   * the calls on screen you're not in: [{url, name, others}], others as
   * onCallIn's. the rooms held as on screen (hearRoom), with someone in a call
   */
  rooms: () =>
    Object.entries(rooms)
      .filter(([url, room]) => room?.onScreen > 0 && url !== state.call?.room)
      .map(([url]) => ({ url, name: call.nameOf(url), others: onCallIn(url) }))
      .filter((room) => room.others.length > 0),
  /** what the room `url` is called: the latest name it's held by, else its doc's title, else "" */
  nameOf(url) {
    const id = roomUrl(url);
    if (!id) return "";
    const names = rooms[id]?.names;
    return names?.length ? names[names.length - 1] : (titles[id] ?? "");
  },
  /**
   * what someone's floating face is kept by: who they are, so it's theirs
   * next call too. `screen`: their screen's, while they share it
   */
  floatKey: (id, screen = false) => `${id === "me" ? "me" : state.peers[id]?.contact || id}${screen ? "/screen" : ""}`,
  asking,
  stopAsking: () => setAsking(null),
  /**
   * what someone's placed by (the layout's): who they are, else their id in
   * the call. `id` is theirs, or "me"
   */
  personKey: (id) => (id === "me" ? (call.me()?.contact || state.call?.id || "") : state.peers[id]?.contact || id),
  /**
   * what someone was placed by before their contact was known: their id in
   * the call. a spot under it is still theirs (spots, onCanvas) till they're
   * placed again (placeFaces)
   */
  callKey: (id) => (id === "me" ? state.call?.id || "" : id),
  /**
   * everyone in the call, you first: [{key, id, name, colour, me}], one each:
   * someone in it from two tabs is the first of them (you, if one's yours)
   */
  people() {
    if (!state.call) return [];
    const me = call.me();
    const all = [
      {
        key: call.personKey("me"),
        id: "me",
        name: me?.name ?? "",
        colour: me?.colour ?? "",
        me: true,
        contact: me?.contact || null,
        session: state.call.id,
      },
      ...call.peers().map((peer) => ({
        key: call.personKey(peer.id),
        id: peer.id,
        name: peer.name ?? "",
        colour: peer.colour ?? "",
        me: false,
        contact: peer.contact || null,
        session: peer.id,
      })),
    ];
    const seen = new Set();
    return all.filter((person) => !seen.has(person.key) && seen.add(person.key));
  },
  /** where faces are placed in the doc `url` names: {[person key]: {x, y, size}} */
  spots(url) {
    const id = roomUrl(url);
    const all = placing.layout()?.spots() ?? {};
    const prefix = spotKey(id, "");
    const here = {};
    if (!id) return here;
    for (const [key, spot] of Object.entries(all)) if (key.startsWith(prefix)) here[key.slice(prefix.length)] = spot;
    // placed by their call id, then their contact was heard: theirs still
    for (const person of call.people()) {
      const alias = call.callKey(person.id);
      if (alias === person.key || !(alias in here)) continue;
      here[person.key] ??= here[alias];
      delete here[alias];
    }
    return here;
  },
  /** whether someone's face is on a doc being shown (holdFaces), so it needn't float */
  onCanvas(id) {
    const keys = [call.personKey(id), call.callKey(id)];
    const all = placing.layout()?.spots() ?? {};
    return Object.keys(placing.shown()).some((room) => keys.some((key) => spotKey(room, key) in all));
  },
  /** the url of the layout the call's faces are in, or null */
  layoutUrl: () => placing.layout()?.url() ?? null,
  /** whose face fills the panes (one still in the call, or "me"), or null */
  stage: () => {
    const id = view.stage();
    return id && (state.peers[id] || (id === "me" && state.call)) ? id : null;
  },
  /** what's filling the panes, or null: {id, screen}, `screen` whether it's their screen */
  filling: () => {
    const id = call.stage();
    return id ? { id, screen: !!filled.fill()?.screen } : null;
  },
  /** whether it fills the screen */
  full: () => view.full() && !!call.stage(),
  /**
   * the one in your call who's `person` from presence ({peer, contact}): by
   * the tab they're in, or else by who they are
   */
  find(person) {
    const peers = call.peers();
    return (
      peers.find((peer) => person.peer && peer.peer === person.peer) ??
      peers.find((peer) => person.contact && peer.contact === person.contact) ??
      null
    );
  },
};

// ── sharing your screen ─────────────────────────────────────────────────

/** whether there's a screen to share, here */
export const canShare = () => !!navigator.mediaDevices?.getDisplayMedia;

/** share a screen (the browser asks which), to everyone in the call */
export async function startScreen() {
  const now = live.session;
  if (!now || now.screen || state.call?.joining) return;
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } }, audio: false });
  } catch {
    // not picked
    return;
  }
  const track = stream.getVideoTracks()[0];
  if (live.session !== now || !track) return stream.getTracks().forEach((track) => track.stop());
  // it's to be read: kept sharp rather than smooth
  track.contentHint = "detail";
  // the browser's own "stop sharing"
  track.addEventListener("ended", () => now.screen === track && stopScreen());
  now.screen = track;
  for (const [id, peer] of now.peers) {
    const transceiver = screenOf(peer.pc);
    if (transceiver) transceiver.sender.replaceTrack(track).catch((error) => console.warn("[call] couldn't share", error));
    // a connection from before there was room for a screen: made again
    else lost(id);
  }
  setState("call", "screen", true);
  sharingScreen("me", true);
  bump();
  sayHere();
}

/** stop sharing your screen */
export function stopScreen() {
  const now = live.session;
  const track = now?.screen;
  if (!track) return;
  now.screen = null;
  for (const peer of now.peers.values()) screenOf(peer.pc)?.sender.replaceTrack(null).catch(() => {});
  track.stop();
  setState("call", "screen", false);
  sharingScreen("me", false);
  bump();
  sayHere();
}

// ── who's big ───────────────────────────────────────────────────────────

/**
 * fill the panes with `id` (their screen, while they're sharing it, else
 * their face), or, theirs already, put the panes back
 */
export function toggleStage(id) {
  if (view.stage() === id) return closeStage();
  fill(id, !!call.screen(id));
}

/**
 * fill the panes with a floating face (`id`'s, or with `screen`, their
 * screen), the rest floating over it; or, filling them already, it floats again
 */
export function toggleFill(id, screen = false) {
  const now = call.filling();
  if (now && now.id === id && now.screen === !!screen) return closeStage();
  fill(id, screen);
}

function fill(id, screen) {
  filled.setFill({ screen: !!screen });
  view.setStage(id);
}

// someone's (`id`, or "me") started sharing their screen: it floats, a face
// of its own, out again if it was put away last time. or stopped: filling
// the panes, it doesn't now
function sharingScreen(id, sharing) {
  if (sharing) {
    const key = call.floatKey(id, true);
    if (settings.floating[key]?.hidden) showFloating(key, {});
    return;
  }
  const filling = call.filling();
  if (filling?.id === id && filling.screen) closeStage();
}

/** the face that's big, filling the screen or not */
export function setFull(full) {
  view.setFull(!!full && !!view.stage());
}

/** nobody big */
export function closeStage() {
  view.setStage(null);
  filled.setFill(null);
  view.setFull(false);
}

// ── how much is sent, and captured ──────────────────────────────────────

// each camera as it was opened: its size and frame rate, and what it was
// asked for (its device), so it can be put back as it was
const opened = new WeakMap();
function openedAs(track) {
  if (!opened.has(track)) {
    const { width, height, frameRate } = track.getSettings?.() ?? {};
    const asked = { ...(track.getConstraints?.() ?? {}) };
    for (const key of ["width", "height", "frameRate", "resizeMode", "aspectRatio"]) delete asked[key];
    opened.set(track, { width, height, frameRate, asked, applied: "null" });
  }
  return opened.get(track);
}

// what each of them has asked of you ({wants, seen}: tell)
const asks = () => [...(live.session?.peers.keys() ?? [])].map((id) => ({ wants: state.peers[id]?.wants, seen: state.peers[id]?.seen }));

// your camera's hint: what something's said for now (setHint), else what
// gives when it's struggling, as chosen
const cameraHint = () => media.hint() ?? PREFER.find(([id]) => id === settings.prefer)?.[2] ?? "";
function hintCamera() {
  const camera = trackOf("video");
  if (camera && "contentHint" in camera) camera.contentHint = cameraHint();
}

// how much of your camera's captured (sizes.js captureFor): as much as the
// one who wants most of it, no more than you'll send, nor than this
// computer manages. then what's sent each of them (tuneSenders)
function tuneVideo() {
  const now = live.session;
  if (!now) return;
  const camera = trackOf("video");
  if (!camera || camera.readyState === "ended") {
    media.setCaptured(null);
    return tuneSenders();
  }
  const at = openedAs(camera);
  const wanted = captureFor({
    native: at,
    count: now.peers.size + 1,
    send: settings.send,
    strain: media.strain(),
    peers: asks(),
  });
  const said = JSON.stringify(wanted);
  if (said === at.applied) return tuneSenders();
  at.applied = said;
  const height = wanted?.height ?? at.height;
  const aspect = at.width && at.height ? at.width / at.height : 4 / 3;
  const constraints = {
    ...at.asked,
    height: { ideal: height },
    width: { ideal: Math.round(height * aspect) },
    frameRate: wanted?.frameRate ? { ideal: wanted.frameRate, max: wanted.frameRate } : { ideal: at.frameRate },
    resizeMode: "crop-and-scale",
  };
  Promise.resolve(camera.applyConstraints?.(constraints))
    .catch((error) => console.warn("[call] couldn't change what's captured", error))
    .finally(() => {
      if (live.session !== now) return;
      media.setCaptured(camera.getSettings?.() ?? null);
      tuneSenders();
    });
}

// what's sent each of them: voice first, then a screen, then your camera
// (its priority, when there's not room for everything), and your camera
// for what each of them has asked (sizes.js sendFor). a screen's sent as it
// is: it's to be read
const PRIORITY = { audio: "high", screen: "medium", video: "low" };
function tuneSenders() {
  const now = live.session;
  if (!now) return;
  const camera = trackOf("video");
  const native = camera ? openedAs(camera).height || 720 : 720;
  const captured = camera?.getSettings?.().height || native;
  const degrade = degradeFor(cameraHint());
  for (const peer of now.peers.values()) {
    const them = state.peers[peer.id];
    for (const transceiver of peer.pc.getTransceivers()) {
      const slot = slotOf(peer.pc, transceiver);
      if (!slot || transceiver.stopped) continue;
      const sender = transceiver.sender;
      const parameters = sender.getParameters();
      // none till it's been negotiated: it's tuned when it's connected
      const encoding = parameters.encodings?.[0];
      if (!encoding) continue;
      encoding.priority = PRIORITY[slot];
      encoding.networkPriority = PRIORITY[slot];
      if (slot === "video") {
        const wanted = sendFor({
          native,
          captured,
          count: now.peers.size + 1,
          send: settings.send,
          wants: them?.wants,
          seen: them?.seen,
        });
        for (const key of ["maxBitrate", "scaleResolutionDownBy", "maxFramerate"]) {
          if (wanted?.[key] != null) encoding[key] = wanted[key];
          else delete encoding[key];
        }
        parameters.degradationPreference = degrade;
      }
      sender.setParameters(parameters).catch((error) => console.warn(`[call] couldn't tune ${slot}`, error));
    }
  }
}

// whether this computer's struggling to send your camera (the browser says,
// qualityLimitationReason): twice running, it's captured a step less; calm
// for half a minute, a step more again
const STRAIN_EVERY = 3000;
const STRAIN_AFTER = 2;
const CALM_AFTER = 10;
function watchStrain(now) {
  let struggling = 0;
  let calm = 0;
  now.timers.push(
    setInterval(async () => {
      if (now.dead || live.session !== now) return;
      const reasons = [];
      for (const peer of now.peers.values()) {
        for (const transceiver of peer.pc.getTransceivers()) {
          if (slotOf(peer.pc, transceiver) !== "video" || transceiver.stopped || !transceiver.sender.track) continue;
          try {
            const stats = await transceiver.sender.getStats();
            stats.forEach((report) => report.type === "outbound-rtp" && reasons.push(report.qualityLimitationReason));
          } catch {}
        }
      }
      if (live.session !== now || !reasons.length) return;
      if (reasons.includes("cpu")) {
        calm = 0;
        if (++struggling >= STRAIN_AFTER && media.strain() < STRAIN_MOST) {
          struggling = 0;
          media.setStrain(media.strain() + 1);
          tuneVideo();
        }
      } else {
        struggling = 0;
        if (++calm >= CALM_AFTER && media.strain() > 0) {
          calm = 0;
          media.setStrain(media.strain() - 1);
          tuneVideo();
        }
      }
    }, STRAIN_EVERY),
  );
}

// ── talking ─────────────────────────────────────────────────────────────

function send(message) {
  if (!live.session || live.session.dead) return;
  try {
    live.session.room.send({ ...message, from: live.session.id });
  } catch (error) {
    console.warn("[call] couldn't say", message[KEY], error);
  }
}

// who you are, and your mic and camera: in what you say
const about = () => ({
  who: live.session.who,
  mic: !!state.call?.mic,
  camera: !!state.call?.camera,
  screen: !!live.session?.screen,
  face: state.call?.camera ? (state.call.face ?? null) : null,
  // where faces are placed, once something's placed them (layout.js)
  layout: live.session.layout?.url() ?? undefined,
  // the canvases you're showing faces on
  faces: Object.keys(placing.shown()).filter((room) => placing.shown()[room] > 0),
});

// ── between just the two of you ─────────────────────────────────────────
//
// what you ask each of them for (sizes.js: askFor): how much video, and how
// much of them you're showing. over the connection's own data channel, not
// the room: nobody else hears it (who you've alt clicked, who you've put
// away, whether you're looking), and it says no more than they need

// told them, if it's not what they were told last (or `again`)
function tell(peer, again = false) {
  if (!live.session || peer.channel?.readyState !== "open") return;
  const sharp = sharpness.sharp();
  const ask = askFor({
    receive: settings.receive ?? "full",
    sharpened: sharp.includes(peer.id),
    anySharp: sharp.length > 0,
    seen: live.session.seen?.[peer.id],
  });
  const said = JSON.stringify(ask);
  if (!again && said === peer.told) return;
  try {
    peer.channel.send(said);
    peer.told = said;
  } catch (error) {
    console.warn("[call] couldn't tell them", error);
  }
}
function tellAll() {
  for (const peer of live.session?.peers.values() ?? []) tell(peer);
}

// what they've asked of you: what's sent them is tuned to it
function onAsk(id, data) {
  let ask;
  try {
    ask = JSON.parse(data);
  } catch {
    return;
  }
  if (!isObject(ask)) return;
  const wants = isQuality(ask.wants) ? ask.wants : "full";
  const seen = ask.seen === 0 || ask.seen > 0 ? Number(ask.seen) : null;
  const had = state.peers[id];
  if (had?.wants === wants && had?.seen === seen) return;
  showPeer(id, { wants, seen });
  tuneVideo();
}

function sayHere() {
  if (!live.session || state.call?.joining) return;
  send({ [KEY]: "here", ...about() });
}

// whoever says bye, as they go: they've left, not only lost their
// connection a moment (chimes.js)
const byes = new Set();
/** hear `fn(person)` as anyone in your call says bye, till what this returns is called */
export function onBye(fn) {
  byes.add(fn);
  return () => byes.delete(fn);
}

// whoever's leaving, and how: "hang-up", "page" (it's going, and may be
// back soon), "drop" (not heard from) or "lost" (two or more, and nobody's
// been heard from: likely it's you who's gone). said before they're forgotten, so
// what's known of them is still there to ask
const leavings = new Set();
/** hear `fn({session, key, how})` as anyone in your call leaves, you too, till what this returns is called */
export function onLeaving(fn) {
  leavings.add(fn);
  return () => leavings.delete(fn);
}
function leaving(who) {
  for (const heard of leavings) {
    try {
      heard(who);
    } catch (error) {
      console.warn("call: something hearing a leaving failed", error);
    }
  }
}

function forgetGone() {
  const now = Date.now();
  const peers = [...(live.session?.peers ?? [])];
  const gone = peers.filter(([, peer]) => now - peer.heard > GONE_AFTER);
  // two or more, and nobody heard at all: it's likelier you've lost the
  // network (or slept) than that they've all gone at once. they're "lost",
  // and nobody keeps a still of them (keeper.js), so their faces are there
  // when you're back. the one other person in a call going quiet is a drop,
  // kept as any is: if it was you that went, they find their still has their
  // own session on it, and take it back (tldraw5's mine())
  const how = gone.length >= 2 && gone.length === peers.length ? "lost" : "drop";
  for (const [id] of gone) {
    leaving({ session: id, key: call.personKey(id), how });
    drop(id);
  }
}

function onMessage(event) {
  const message = event.message;
  if (!live.session || !isObject(message)) return;
  // someone's arriving: say you're here, so they know there's a call on
  if (message[LATTICE_HELLO] || message[KEY] === "hello") {
    setTimeout(sayHere, Math.random() * 200);
    return;
  }
  if (!(KEY in message)) return;
  // the tab they're in, as presence knows it
  const peer = string(event.senderId);
  const from = string(message.from);
  if (!from || from === live.session.id) return;
  if (message.to && message.to !== live.session.id) return;
  switch (message[KEY]) {
    case "here":
      return onHere(from, peer, message);
    case "bye":
      for (const heard of byes) heard(state.peers[from] ?? { id: from });
      leaving({ session: from, key: call.personKey(from), how: message.rejoin === true ? "page" : "hang-up" });
      return drop(from);
    case "face":
      return showPeer(from, { face: faceFrom(message.face) });
    case "again":
      // they lost us: start again
      drop(from);
      return onHere(from, peer, message);
    case "offer":
      onOffer(from, message);
      // what they said of themselves with it
      return onHere(from, peer, message);
    case "answer":
      return onAnswer(from, message);
    case "ice":
      return onIce(from, message);
  }
}

// ── connections ─────────────────────────────────────────────────────────

const offers = (theirs) => live.session.id > theirs;

function showPeer(id, fields) {
  if (!live.session?.peers.has(id)) return;
  setState("peers", id, (had) => ({ ...(had ?? { id }), ...fields }));
}

function onHere(from, tab, message) {
  // (said by anyone, even someone not connected yet)
  live.session.layout?.hear(message.layout);
  const who = whoFrom(message.who);
  if (!who) return;
  let peer = live.session.peers.get(from);
  if (!peer && offers(from)) peer = connect(from, crypto.randomUUID());
  const fields = {
    ...who,
    peer: tab,
    mic: !!message.mic,
    camera: !!message.camera,
    face: faceFrom(message.face),
    screen: !!message.screen,
    faces: Array.isArray(message.faces) ? message.faces.filter((room) => typeof room === "string") : [],
  };
  if (peer) {
    peer.heard = Date.now();
    const was = !!state.peers[from]?.screen;
    showPeer(from, fields);
    if (fields.screen !== was) onSharing(from, fields.screen);
  } else {
    // they'll offer: until they do, they're on the call, connecting
    live.session.waiting ??= new Map();
    live.session.waiting.set(from, fields);
  }
}

// someone's started sharing their screen, or stopped (sharingScreen). with
// faces in the sidebar, it fills the panes too, unless something's there
// already: faces float over it meanwhile
function onSharing(id, sharing) {
  sharingScreen(id, sharing);
  if (sharing && call.mode() === "sidebar" && !view.stage()) fill(id, true);
  bump();
}

// a connection to `id`, made fresh: `conn` is which one (the offerer's
// pick), so what's said about an old one is left alone
function connect(id, conn) {
  drop(id);
  const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  const stream = new MediaStream();
  const audio = new Audio();
  audio.autoplay = true;
  audio.srcObject = stream;
  const peer = { id, conn, pc, stream, audio, heard: Date.now(), interrupted: null };
  live.session.peers.set(id, peer);
  setState("peers", id, { id, connection: "connecting", ...(live.session.waiting?.get(id) ?? {}) });
  live.session.waiting?.delete(id);

  pc.ontrack = (event) => {
    // their screen's, when they share it: a stream of its own
    if (slotOf(pc, event.transceiver) === "screen") {
      peer.screen ??= new MediaStream();
      if (!peer.screen.getTrackById(event.track.id)) peer.screen.addTrack(event.track);
      event.track.onunmute = bump;
      bump();
      return;
    }
    if (!stream.getTrackById(event.track.id)) stream.addTrack(event.track);
    // who's speaking: theirs, once there's sound to hear
    if (event.track.kind === "audio" && !peer.stopLevel) {
      peer.stopLevel = listen(stream, (speaking) =>
        showPeer(id, speaking ? { speaking, spoke: Date.now() } : { speaking }),
        id,
      );
    }
    event.track.onunmute = bump;
    audio.play().catch(() => {});
    bump();
  };
  pc.onicecandidate = (event) => {
    if (event.candidate) send({ [KEY]: "ice", to: id, conn, candidate: event.candidate.toJSON() });
  };
  pc.onconnectionstatechange = () => {
    const now = pc.connectionState;
    clearTimeout(peer.interrupted);
    if (now === "connected") {
      showPeer(id, { connection: "connected" });
      tuneVideo();
    }
    else if (now === "disconnected") {
      showPeer(id, { connection: "interrupted" });
      peer.interrupted = setTimeout(() => pc.connectionState === "disconnected" && lost(id), INTERRUPTED_FOR);
    } else if (now === "failed") lost(id);
  };

  if (offers(id)) {
    for (const slot of SLOTS) {
      const transceiver = pc.addTransceiver(slot === "audio" ? "audio" : "video", { direction: "sendrecv" });
      const track = slot === "screen" ? live.session.screen : trackOf(slot);
      if (track) transceiver.sender.replaceTrack(track);
    }
  }
  // between just the two of you (tell): made alike on both sides, so it's in
  // the offer, and the answer, with nothing more to say about it
  try {
    peer.channel = pc.createDataChannel("patchwork-call", { negotiated: true, id: 0 });
    peer.channel.onopen = () => tell(peer, true);
    peer.channel.onmessage = (event) => onAsk(id, event.data);
  } catch (error) {
    console.warn("[call] no channel between you", error);
  }
  if (offers(id)) {
    pc.onnegotiationneeded = async () => {
      try {
        if (pc.signalingState !== "stable") return;
        await pc.setLocalDescription();
        send({ [KEY]: "offer", to: id, conn, sdp: pc.localDescription.toJSON(), ...about() });
      } catch (error) {
        console.warn("[call] couldn't offer", error);
      }
    };
  }
  return peer;
}

// a connection that's failed: let it go, and start again (the one who
// offers does that on hearing them next; the other asks them to)
function lost(id) {
  const peer = live.session?.peers.get(id);
  if (!peer) return;
  const offering = offers(id);
  drop(id);
  if (!offering) send({ [KEY]: "again", to: id, ...about() });
}

function drop(id, from = live.session) {
  const peer = from?.peers.get(id);
  from?.pendingIce.delete(id);
  if (!peer) {
    if (from === live.session) setState("peers", id, undefined);
    return;
  }
  from.peers.delete(id);
  clearTimeout(peer.interrupted);
  try {
    peer.pc.close();
  } catch {}
  peer.audio.srcObject = null;
  peer.stopLevel?.();
  if (from === live.session) {
    setState("peers", id, undefined);
    if (sharpness.sharp().includes(id)) sharpness.setSharp(sharpness.sharp().filter((one) => one !== id));
    if (view.stage() === id) closeStage();
    bump();
    tuneVideo();
  }
}

async function onOffer(from, { conn, sdp }) {
  if (offers(from) || !isObject(sdp) || sdp.type !== "offer" || typeof sdp.sdp !== "string") return;
  let peer = live.session.peers.get(from);
  if (!peer || peer.conn !== conn) peer = connect(from, string(conn));
  const { pc } = peer;
  try {
    await pc.setRemoteDescription(sdp);
    for (const transceiver of pc.getTransceivers()) {
      const kind = transceiver.receiver.track?.kind;
      if (!kind) continue;
      transceiver.direction = "sendrecv";
      const slot = slotOf(pc, transceiver) ?? kind;
      await transceiver.sender.replaceTrack(slot === "screen" ? (live.session.screen ?? null) : trackOf(kind));
    }
    await pc.setLocalDescription();
    send({ [KEY]: "answer", to: from, conn, sdp: pc.localDescription.toJSON() });
    await addPendingIce(peer);
  } catch (error) {
    console.warn("[call] couldn't answer", error);
  }
}

async function onAnswer(from, { conn, sdp }) {
  const peer = live.session.peers.get(from);
  if (!peer || peer.conn !== conn || !isObject(sdp) || sdp.type !== "answer") return;
  if (peer.pc.signalingState !== "have-local-offer") return;
  try {
    await peer.pc.setRemoteDescription(sdp);
    await addPendingIce(peer);
  } catch (error) {
    console.warn("[call] couldn't take their answer", error);
  }
}

// candidates can come before what they're for: kept till it's in
async function onIce(from, { conn, candidate }) {
  if (!isObject(candidate)) return;
  const peer = live.session.peers.get(from);
  if (!peer || peer.conn !== conn || !peer.pc.remoteDescription) {
    const pending = live.session.pendingIce.get(from) ?? [];
    pending.push({ conn, candidate });
    live.session.pendingIce.set(from, pending.slice(-50));
    return;
  }
  try {
    await peer.pc.addIceCandidate(candidate);
  } catch (error) {
    console.warn("[call] couldn't take a candidate", error);
  }
}

async function addPendingIce(peer) {
  const pending = live.session?.pendingIce.get(peer.id) ?? [];
  live.session?.pendingIce.set(
    peer.id,
    pending.filter((ice) => ice.conn !== peer.conn),
  );
  for (const { candidate } of pending.filter((ice) => ice.conn === peer.conn)) {
    try {
      await peer.pc.addIceCandidate(candidate);
    } catch {}
  }
}
