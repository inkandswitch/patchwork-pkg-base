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

export function setLive(points: Record<string, Pt[] | null>, spots: Record<string, Spot>) {
  transact(() => {
    livePoints.set(points);
    liveSpots.set(spots);
  });
}
