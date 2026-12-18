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
// here, which the doodles drawn on them are placed from (face-doodles/).
import type { AutomergeUrl } from "@automerge/automerge-repo/slim";
import { useEditor, useValue } from "@tldraw/tldraw";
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
  keyed,
  moved,
  ringing,
  rowAround,
  sameSpot,
  sized,
  unplaced,
  type FacesState,
  type Person,
  type RoomState,
  type Spot,
} from "./call-faces.ts";
import { liveSpots, setLive } from "./face-doodles/live.ts";
import type { Pt } from "./face-doodles/anchor.ts";
import { wantedSessions } from "./face-doodles/convert.ts";
import { FACE_DOODLE_SHAPE_TYPE, type FaceDoodleShape } from "./face-doodles/FaceDoodleShape.tsx";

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
  return <CallFacesButtons {...context} />;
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
  useEffect(() => {
    if (!room?.here) {
      autoPlaced.current = false;
      return;
    }
    if (mePlaced) autoPlaced.current = true;
    if (autoPlaced.current || !me) return;
    const timer = setTimeout(() => {
      if (spotsNow.current[me.key]) return;
      autoPlaced.current = true;
      const spot = rowAround(
        [me],
        editor.getViewportPageBounds().center,
        editor.getZoomLevel(),
      )[me.key];
      send({ [me.key]: clear(spot, Object.values(spotsNow.current)) });
    }, 800);
    return () => clearTimeout(timer);
  }, [room?.here, me?.key, mePlaced, editor, send]);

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

function CallFaces({ docUrl, element, state }: Context) {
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
            onPointerDown={(event) => drag(event, person, "move")}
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

  // One subscription for the canvas, its `wanted` changed in place: the call
  // reads it afresh each time it samples, so picking up the pen doesn't
  // subscribe again (which would start every face's tracking over)
  const selector = useRef<FacePointsSelector | null>(null);
  const wantedNow = useRef(wanted);
  wantedNow.current = wanted;
  useEffect(() => {
    if (selector.current) selector.current.wanted = wanted;
  }, [wanted]);
  useEffect(() => {
    const held: FacePointsSelector = {
      type: "patchwork:call-face-points",
      url: docUrl,
      wanted: wantedNow.current,
      onPoints: (points) => setLive(points, spotsNow.current),
      // Faces that stay are kept by Task 11's keepFace
      onLeft: () => {},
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
  onPoints: (points: Record<string, Pt[] | null>) => void;
  onLeft: (leaving: unknown) => void;
};
