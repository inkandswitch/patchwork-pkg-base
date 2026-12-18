// The faces of the people in your call, in the canvas.
//
// Nothing here knows about the call package. We hold a `patchwork:call-faces`
// subscription for this doc (while it's held, the call's floating faces step
// aside for anyone placed here), and it tells us who's in the call and where
// they've been put. Each face is drawn by `<patchwork-view component="call-face">`.
// Moving, sizing and removing say so with a `patchwork:call` event, and the
// call writes it into the layout doc it shares with everyone else in the call.
// With no call package, nothing answers, `here` stays false, and this renders
// nothing.
//
// It also hears the call on this doc's own room (`patchwork:call`). While
// there's one you're not in and nothing else shows a way to join it (a phone
// button in a title bar, the call's sidebar), the canvas rings. Once you're in
// it, your face is put on the canvas, without asking (each of you puts your
// own, so no two people fight over one face; take it off and it stays off till
// you join again).
//
// And it holds `patchwork:call-face-points`: the points of the faces placed
// here, which the doodles drawn on them are placed from (face-doodles/). When
// someone placed here leaves, one screen in the call is told to keep their
// face: it stays as a faded still with their doodles on it, and if they're back
// within 10 seconds their face goes back where it was and takes them back.
// Doodles of a face that's been gone a while, with no still, are swept away.
import type { AutomergeUrl } from "@automerge/automerge-repo/slim";
import { useRepo } from "@automerge/automerge-repo-react-hooks";
import { getColorValue, useEditor, useValue } from "@tldraw/tldraw";
import { useSubscribe } from "@inkandswitch/patchwork-providers-react";
import { subscribe, type Selector } from "@inkandswitch/patchwork-providers";
import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  NO_FACES,
  clear,
  faceTakesPointer,
  keyed,
  moved,
  ringing,
  rowAround,
  sameSpot,
  shapeOver,
  sized,
  unplaced,
  type FacesState,
  type Person,
  type RoomState,
  type Spot,
} from "./call-faces.ts";
import { liveSpots, setLive } from "./face-doodles/live.ts";
import type { Pt } from "./face-doodles/anchor.ts";
import { doodlesBySession, wantedSessions } from "./face-doodles/convert.ts";
import {
  FACE_DOODLE_SHAPE_TYPE,
  type FaceDoodleShape,
  type FaceDoodleShapeUtil,
} from "./face-doodles/FaceDoodleShape.tsx";
import { CALL_STILL_SHAPE_TYPE, type CallStillShape } from "./face-doodles/CallStillShape.tsx";
import {
  allDoodles,
  buriedUnder,
  keepFace,
  mine,
  orphans,
  reclaim,
  reclaimable,
  type Left,
} from "./face-doodles/leaving.ts";

const CallFacesContext = createContext<{
  docUrl: AutomergeUrl;
  element: HTMLElement;
  state: FacesState;
  room: RoomState | null;
} | null>(null);

/**
 * Holds the call's two subscriptions once, for the faces (under the shapes)
 * and the chrome (in front of them). It wraps `<Tldraw>` rather than going in
 * `components`, because tldraw mounts those two in different places, and a
 * context above the editor reaches both. It needs no editor itself.
 */
export function CallFacesProvider({
  docUrl,
  element,
  children,
}: {
  docUrl: AutomergeUrl;
  element: HTMLElement;
  children: ReactNode;
}) {
  // (nothing answers without a call package: NO_FACES it stays)
  const state: FacesState = useSubscribe<any>(
    element,
    { type: "patchwork:call-faces", url: docUrl },
    NO_FACES,
  );
  // the call on this doc itself, if there's one
  const room: RoomState | null = useSubscribe<any>(
    element,
    { type: "patchwork:call", url: docUrl },
    null,
  );
  const value = useMemo(
    () => ({ docUrl, element, state, room }),
    [docUrl, element, state, room],
  );
  return (
    <CallFacesContext.Provider value={value}>
      {children}
    </CallFacesContext.Provider>
  );
}

/** Goes in tldraw's `components.OnTheCanvas`: under the shapes, in page space. */
export function CallFacesLayer() {
  const context = useContext(CallFacesContext);
  if (!context) return null;
  return <CallFaces {...context} />;
}

/** Goes in tldraw's `components.InFrontOfTheCanvas`: the ring and the put button. */
export function CallFacesChrome() {
  const context = useContext(CallFacesContext);
  if (!context) return null;
  return (
    <>
      <CallFacesButtons {...context} />
      {/* The call's panel (mute, camera, hang up, settings), for a frame
          with no sidebar to show it (threepane's display=minimal): a
          fallback, there only while nothing else shows one. */}
      <div className="tldraw5-call-panel">
        {createElement("patchwork-view", {
          component: "call-control-panel",
          fallback: "",
        })}
      </div>
    </>
  );
}

type Changes = Record<string, Spot | null>;

function sendSpots(element: HTMLElement, docUrl: AutomergeUrl, spots: Changes) {
  element.dispatchEvent(
    new CustomEvent("patchwork:call", {
      bubbles: true,
      composed: true,
      detail: { action: "place-faces", url: docUrl, spots },
    }),
  );
}

type Context = {
  docUrl: AutomergeUrl;
  element: HTMLElement;
  state: FacesState;
  room: RoomState | null;
};

function CallFacesButtons({ docUrl, element, state, room }: Context) {
  const editor = useEditor();
  const send = useCallback(
    (spots: Changes) => sendSpots(element, docUrl, spots),
    [element, docUrl],
  );

  // Your face, put on the canvas once you're in the call that's on it. A
  // moment after joining, so the layout the call already has is heard first.
  const me = state.people.find((person) => person.me);
  const mePlaced = !!me && !!state.spots[me.key];
  const autoPlaced = useRef(false);
  const spotsNow = useRef(state.spots);
  spotsNow.current = state.spots;
  // Back within a moment of leaving (a reload, a slip of the hang-up button),
  // your face goes where its still is and takes it back, doodles and all.
  // Back later, the still stays as a memory, and your face is put fresh
  // beside it rather than under it. Looked for once a join, a moment in (so
  // the still's been heard), even if the call still has a spot for you: a
  // hang-up keeps its still on its own screen, which can't take your spot off
  // a call it's left.
  const stillLookedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!room?.here) {
      autoPlaced.current = false;
      return;
    }
    if (mePlaced) autoPlaced.current = true;
    if (!me) return;
    const { key, contact, session } = me;
    const lookForStill = !!contact && !!session && stillLookedFor.current !== session;
    if (autoPlaced.current && !lookForStill) return;
    // Where a new joiner goes, clear of the faces and stills already there
    const placeFresh = (stills: CallStillShape[]) => {
      const spot = rowAround(
        [me],
        editor.getViewportPageBounds().center,
        editor.getZoomLevel(),
      )[key];
      const { [key]: _mine, ...others } = spotsNow.current;
      const taken = [
        ...Object.values(others),
        ...stills.map((still) => ({ x: still.x, y: still.y, size: still.props.size })),
      ];
      send({ [key]: clear(spot, taken) });
    };
    const timer = setTimeout(() => {
      const stills = editor
        .getCurrentPageShapes()
        .filter((shape): shape is CallStillShape =>
          editor.isShapeOfType(shape, CALL_STILL_SHAPE_TYPE),
        );
      if (lookForStill) {
        stillLookedFor.current = session;
        const now = Date.now();
        const still = reclaimable(stills, contact, now);
        if (still) {
          autoPlaced.current = true;
          return send({ [key]: reclaim(editor, still, session) });
        }
        const at = spotsNow.current[key];
        if (at && buriedUnder(stills, contact, at, now)) {
          autoPlaced.current = true;
          return placeFresh(stills);
        }
      }
      if (autoPlaced.current || spotsNow.current[key]) return;
      autoPlaced.current = true;
      placeFresh(stills);
    }, 800);
    return () => clearTimeout(timer);
  }, [room?.here, me?.key, me?.contact, me?.session, mePlaced, editor, send]);

  // Kept while you were away but never gone: your screen lost the call a
  // while (the network, a sleep) and the others kept your face and took your
  // spot off. The call takes you back with the same session, not as a join,
  // so it's looked for whenever your spot's gone: a still of your session now
  // is yours to take back, however old it is.
  const myStill = useValue(
    "my still",
    () =>
      mine(
        editor
          .getCurrentPageShapes()
          .filter((shape): shape is CallStillShape =>
            editor.isShapeOfType(shape, CALL_STILL_SHAPE_TYPE),
          ),
        me?.session,
      ),
    [editor, me?.session],
  );
  useEffect(() => {
    if (!state.here || !me?.session || mePlaced || !myStill) return;
    autoPlaced.current = true;
    send({ [me.key]: reclaim(editor, myStill, me.session) });
  }, [state.here, me?.key, me?.session, mePlaced, myStill, editor, send]);

  const ring = ringing(room) ? (
    <button
      type="button"
      className="tldraw5-call-ring"
      aria-label={`Join the call on this canvas (${room!.others} in it)`}
      title="Join the call on this canvas"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        element.dispatchEvent(
          new CustomEvent("patchwork:call", {
            bubbles: true,
            composed: true,
            detail: {
              action: "ask",
              url: docUrl,
              at: { x: box.left, y: box.bottom + 6 },
            },
          }),
        );
      }}
    >
      <svg
        className="tldraw5-call-ring-phone"
        viewBox="0 0 24 24"
        width="14"
        height="14"
        aria-hidden="true"
      >
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"
        />
      </svg>
      Join the call
      <span className="tldraw5-call-ring-count">{room!.others}</span>
    </button>
  ) : null;

  if (!state.here) return ring;

  // In the call on this canvas, everyone puts their own face here: you're
  // only asked about yours, once it's been taken off.
  const left = unplaced(state).filter(
    (person) => !room?.here || (person.me && autoPlaced.current),
  );

  const putOnCanvas = () => {
    const bounds = editor.getViewportPageBounds();
    send(rowAround(left, bounds.center, editor.getZoomLevel()));
  };

  return (
    <>
      {ring}
      {!ring && left.length > 0 && (
        <button
          type="button"
          className="tldraw5-call-put"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={putOnCanvas}
        >
          {left.length === 1
            ? left[0].me
              ? "Put your face on the canvas"
              : `Put ${left[0].name || "a face"} on the canvas`
            : `Put ${left.length} faces on the canvas`}
        </button>
      )}
    </>
  );
}

function CallFaces({ docUrl, element, state, room }: Context) {
  const editor = useEditor();
  const send = useCallback(
    (spots: Changes) => sendSpots(element, docUrl, spots),
    [element, docUrl],
  );

  // What's being dragged now, ahead of what the call has told us, so a face
  // follows the pointer rather than the round trip.
  const [pending, setPending] = useState<Record<string, Spot>>({});
  const dragging = useRef(new Set<string>());
  // How to stop each drag that's going: the canvas going away (or turning to
  // another doc) mid-drag stops them, so no listener's left on the window and
  // nothing's placed from a canvas that's gone.
  const drags = useRef(new Set<() => void>());
  useEffect(() => {
    const now = drags.current;
    return () => {
      for (const stop of [...now]) stop();
    };
  }, [docUrl, element]);
  useEffect(() => {
    // The call has caught up: the answer is what we asked for.
    setPending((now) => {
      const keys = Object.keys(now).filter(
        (key) => !dragging.current.has(key) && sameSpot(now[key], state.spots[key]),
      );
      if (!keys.length) return now;
      const next = { ...now };
      for (const key of keys) delete next[key];
      return next;
    });
  }, [state.spots]);

  useFacePoints({ docUrl, element, state, pending });
  useOrphanSweep(state, room);
  // which tool's out: only the select tool grabs a face
  const tool = useValue("call faces tool", () => editor.getCurrentToolId(), [editor]);

  if (!state.here) return null;
  const placed = state.people.filter((person) => state.spots[person.key]);

  const drag = (
    event: ReactPointerEvent,
    person: Person,
    kind: "move" | "size",
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const key = person.key;
    const start = pending[key] ?? state.spots[key];
    if (!start) return;
    const zoom = editor.getZoomLevel();
    const x0 = event.clientX;
    const y0 = event.clientY;
    let latest = start;
    let frame = 0;
    dragging.current.add(key);
    const onMove = (move: PointerEvent) => {
      const dx = (move.clientX - x0) / zoom;
      const dy = (move.clientY - y0) / zoom;
      latest = kind === "move" ? moved(start, dx, dy) : sized(start, dx, dy);
      setPending((now) => ({ ...now, [key]: latest }));
      // Everyone sees it move, one write a frame.
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        send({ [key]: latest });
      });
    };
    const stop = () => {
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", onUp);
      removeEventListener("pointercancel", onUp);
      cancelAnimationFrame(frame);
      dragging.current.delete(key);
      drags.current.delete(stop);
    };
    const onUp = () => {
      stop();
      if (latest !== start) send({ [key]: latest });
      // (if the call never answers, don't keep it here for ever)
      setTimeout(
        () =>
          setPending((now) => {
            if (dragging.current.has(key) || !(key in now)) return now;
            const { [key]: _gone, ...rest } = now;
            return rest;
          }),
        1500,
      );
    };
    drags.current.add(stop);
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", onUp);
    addEventListener("pointercancel", onUp);
  };

  return (
    <>
      {placed.map((person) => {
        const spot = pending[person.key] ?? state.spots[person.key];
        return (
          <div
            key={person.key}
            className="tldraw5-call-face"
            data-me={person.me ? "" : undefined}
            data-dragging={dragging.current.has(person.key) ? "" : undefined}
            data-canvas-cursor={tool === "select" ? undefined : ""}
            tabIndex={0}
            role="group"
            aria-label={`${person.me ? "Your" : `${person.name || "Someone"}'s`} face. Arrow keys move it, plus and minus size it, Delete takes it off the canvas.`}
            onKeyDown={(event) => {
              const next = keyed(spot, event.key, {
                shift: event.shiftKey,
                zoom: editor.getZoomLevel(),
              });
              if (!next) return;
              // (ours, not the canvas's: arrows would nudge its shapes, and
              // Delete delete them)
              event.preventDefault();
              event.stopPropagation();
              if (next === "off") return send({ [person.key]: null });
              setPending((now) => ({ ...now, [person.key]: next }));
              send({ [person.key]: next });
            }}
            style={{
              left: spot.x,
              top: spot.y,
              width: spot.size,
              height: spot.size,
            }}
            onPointerDown={(event) => {
              const at = editor.screenToPage({ x: event.clientX, y: event.clientY });
              if (faceTakesPointer(editor.getCurrentToolId(), shapeOver(editor, at))) {
                return drag(event, person, "move");
              }
              // The canvas's (the pen, the eraser, a shape drawn over the
              // face): it bubbles on to tldraw's own handlers. The default's
              // still stopped, so the face isn't focused, and Delete or an
              // arrow goes to what's selected, not to the face
              event.preventDefault();
            }}
          >
            {createElement("patchwork-view", {
              component: "call-face",
              person: person.id,
              // page px: the camera scales it once, and the call measures
              // the on-screen size itself for the video's quality
              size: String(Math.round(spot.size)),
              // tells the call this face is on a canvas, so it tracks its points
              points: "",
              // you, as everyone else in the canvas sees you
              "no-mirror": person.me ? "" : undefined,
            })}
            <button
              type="button"
              className="tldraw5-call-face-off"
              title={`Take ${person.me ? "your" : `${person.name}'s`} face off the canvas`}
              aria-label={`Take ${person.me ? "your" : `${person.name}'s`} face off the canvas`}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => send({ [person.key]: null })}
            >
              ×
            </button>
            <span
              className="tldraw5-call-face-size"
              role="presentation"
onPointerDown={(event) => {
                event.stopPropagation();
                drag(event, person, "size");
              }}
            />
          </div>
        );
      })}
    </>
  );
}

/**
 * The points of the faces the doodles want, fed to them with where each face
 * is shown (by session, as the doodles know them). With the pen out that's
 * every face, so a stroke can start on any of them; otherwise only the faces
 * live doodles are drawn on.
 */
function useFacePoints({
  docUrl,
  element,
  state,
  pending,
}: {
  docUrl: AutomergeUrl;
  element: HTMLElement;
  state: FacesState;
  pending: Record<string, Spot>;
}) {
  const editor = useEditor();
  const repo = useRepo();
  // (held, so the subscription's onLeft needn't change with them)
  const keep = useRef((left: Left, onKept: () => void) => keepFace(editor, repo, left, { onKept }));
  keep.current = (left: Left, onKept: () => void) => keepFace(editor, repo, left, { onKept });

  // (a string, so it only changes when the sessions do)
  const wantedKey = useValue(
    "wanted face points",
    () => {
      const doodles = editor
        .getCurrentPageShapes()
        .filter((shape): shape is FaceDoodleShape =>
          editor.isShapeOfType(shape, FACE_DOODLE_SHAPE_TYPE),
        );
      return JSON.stringify(
        wantedSessions(doodles, editor.getCurrentToolId(), state.people),
      );
    },
    [editor, state.people],
  );
  const wanted: string[] = useMemo(() => JSON.parse(wantedKey), [wantedKey]);

  // Where each face is shown, by session: a drag's spot ahead of the call's
  const spots = useMemo(() => {
    const bySession: Record<string, Spot> = {};
    if (!state.here) return bySession;
    for (const person of state.people) {
      if (!person.session || !state.spots[person.key]) continue;
      bySession[person.session] = pending[person.key] ?? state.spots[person.key];
    }
    return bySession;
  }, [state, pending]);
  const spotsNow = useRef(spots);
  spotsNow.current = spots;
  // (and between points too, so a doodle keeps up with its face being dragged)
  useEffect(() => {
    liveSpots.set(spots);
  }, [spots]);
  useEffect(() => () => setLive({}, {}), []);

  // The current page's live doodles for the call to draw in its picture in
  // picture window (a string, so it only changes when they do)
  const doodlesKey = useValue(
    "face doodles for the call",
    () => {
      const shapes = editor
        .getCurrentPageShapes()
        .filter((shape): shape is FaceDoodleShape =>
          editor.isShapeOfType(shape, FACE_DOODLE_SHAPE_TYPE),
        );
      const util = editor.getShapeUtil(FACE_DOODLE_SHAPE_TYPE) as FaceDoodleShapeUtil;
      const colors = editor.getCurrentTheme().colors[editor.getColorMode()];
      return JSON.stringify(
        doodlesBySession(
          shapes,
          spots,
          (color) => getColorValue(colors, color, "solid"),
          (shape) => util.strokeWidth(shape),
        ),
      );
    },
    [editor, spots],
  );
  const doodles: FacePointsSelector["doodles"] = useMemo(() => JSON.parse(doodlesKey), [doodlesKey]);

  // One subscription for the canvas, its `wanted` changed in place: the call
  // reads it afresh each time it samples, so picking up the pen doesn't
  // subscribe again (which would start every face's tracking over)
  const selector = useRef<FacePointsSelector | null>(null);
  const wantedNow = useRef(wanted);
  wantedNow.current = wanted;
  useEffect(() => {
    if (selector.current) selector.current.wanted = wanted;
  }, [wanted]);
  // (and its `doodles`, the same way)
  const doodlesNow = useRef(doodles);
  doodlesNow.current = doodles;
  useEffect(() => {
    if (selector.current) selector.current.doodles = doodles;
  }, [doodles]);
  useEffect(() => {
    const held: FacePointsSelector = {
      type: "patchwork:call-face-points",
      url: docUrl,
      wanted: wantedNow.current,
      doodles: doodlesNow.current,
      onPoints: (points) => setLive(points, spotsNow.current),
      // The still takes their spot as soon as it's there (before its picture
      // is made, so a quick return's spot isn't taken off after it's back):
      // back later, they're placed afresh beside it
      onLeft: (left) => {
        keep
          .current(left, () => sendSpots(element, docUrl, { [left.key]: null }))
          .catch((error) =>
            console.warn("[tldraw5] couldn't keep the face of someone who left", error),
          );
      },
    };
    selector.current = held;
    // (functions aren't JSON, but the call reads them off the selector itself)
    const stop = subscribe(element, held as unknown as Selector, () => {});
    return () => {
      stop();
      if (selector.current === held) selector.current = null;
    };
  }, [element, docUrl]);
}

type FacePointsSelector = {
  type: "patchwork:call-face-points";
  url: AutomergeUrl;
  wanted: string[];
  // By session: what the call draws on each face (width is a fraction of the
  // face's spot size)
  doodles: Record<string, { version: number; anchors: number[][]; color: string; width: number }[]>;
  onPoints: (points: Record<string, Pt[] | null>) => void;
  onLeft: (left: Left) => void;
};

/**
 * Every 5 seconds in the call, deletes the live doodles of faces that have
 * been gone from it for 15 (someone left and nobody kept their face). Only
 * faces this screen has seen in its own call, and only while that call is
 * using this canvas (it's the call on this canvas, or it's placed faces
 * here): someone in another call, looking at a canvas where a group doodles,
 * sweeps none of theirs. A call package that doesn't say people's sessions
 * can't tell who's gone, so then nothing's swept.
 */
function useOrphanSweep(state: FacesState, room: RoomState | null) {
  const editor = useEditor();
  const peopleNow = useRef(state.people);
  peopleNow.current = state.people;
  const usingNow = useRef(false);
  usingNow.current = !!room?.here || Object.keys(state.spots).length > 0;
  // (seen afresh each call you join: your session's new each time)
  const mySession = state.people.find((person) => person.me)?.session;
  useEffect(() => {
    if (!state.here) return;
    const firstMissing = new Map<string, number>();
    const seen = new Set<string>();
    const timer = setInterval(() => {
      const people = peopleNow.current;
      if (people.some((person) => !person.session)) return;
      if (!usingNow.current) {
        // (it starts again from nothing when it's used again)
        firstMissing.clear();
        return;
      }
      const doodles = allDoodles(editor).filter((doodle) => doodle.props.face);
      const gone = orphans(doodles, people, firstMissing, seen, Date.now());
      if (!gone.length) return;
      editor.run(() => editor.deleteShapes(gone), {
        history: "ignore",
        ignoreShapeLock: true,
      });
    }, 5000);
    return () => clearInterval(timer);
  }, [state.here, mySession, editor]);
}
