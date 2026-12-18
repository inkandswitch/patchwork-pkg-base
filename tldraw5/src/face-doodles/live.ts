// The faces on the canvas right now, keyed by session: their points (in each
// face's own 0..1 square) and their spots (in page space). Shapes read these
// in their geometry, so a doodle moves when its face does. Nothing here is
// written to the canvas doc.
import { atom, transact } from "@tldraw/state";
import type { Spot } from "../call-faces.ts";
import type { Pt } from "./anchor.ts";

// A session that's missing, or null, has no points: its doodles draw nothing
export const livePoints = atom<Record<string, Pt[] | null>>("livePoints", {});
export const liveSpots = atom<Record<string, Spot>>("liveSpots", {});

// The last points each face was seen with, kept when it's lost: a still whose
// picture has no face found in it (they'd turned away) takes these instead
const lastSeen = new Map<string, Pt[]>();

/** The last points `session`'s face was seen with, or null if it never was. */
export function lastPoints(session: string): Pt[] | null {
  return lastSeen.get(session) ?? null;
}

/** `session`'s gone for good: its last points aren't kept any more. */
export function forgetPoints(session: string) {
  lastSeen.delete(session);
}

export function setLive(points: Record<string, Pt[] | null>, spots: Record<string, Spot>) {
  for (const [session, seen] of Object.entries(points)) if (seen) lastSeen.set(session, seen);
  transact(() => {
    livePoints.set(points);
    liveSpots.set(spots);
  });
}
