// A pen stroke that starts on a face becomes a doodle of that face: once the
// stroke is finished, the draw shape is swapped for a face-doodle whose points
// are kept against the face (see anchor.ts). A live face's doodle goes on the
// page and follows the face; a still's goes in the still. The swap happens in
// the same change as the stroke's end, under the stroke's history mark, so
// one undo takes it all away.
import type { Editor, TLDefaultColorStyle, TLDrawShape, TLParentId, TLShapeId } from "@tldraw/tldraw";
import type { Person, Spot } from "../call-faces.ts";
import { anchorOf, DOODLE_VERSION, type Pt } from "./anchor.ts";
import { livePoints, liveSpots } from "./live.ts";
import { FACE_DOODLE_SHAPE_TYPE, type FaceDoodleShape } from "./FaceDoodleShape.tsx";
import { CALL_STILL_SHAPE_TYPE, type CallStillShape } from "./CallStillShape.tsx";

export type StillSpot = { id: TLShapeId; x: number; y: number; size: number };
export type Face = { kind: "live"; session: string } | { kind: "still"; id: TLShapeId };

const inside = (p: Pt, spot: { x: number; y: number; size: number }) =>
  Math.hypot(p.x - (spot.x + spot.size / 2), p.y - (spot.y + spot.size / 2)) <= spot.size / 2;

/** The face whose circle `p` is in: stills first, topmost first, then live faces. */
export function faceUnder(p: Pt, live: Record<string, Spot>, stills: StillSpot[]): Face | null {
  for (const still of stills) {
    if (inside(p, still)) return { kind: "still", id: still.id };
  }
  for (const [session, spot] of Object.entries(live)) {
    if (inside(p, spot)) return { kind: "live", session };
  }
  return null;
}

// The stills on this page in page space, topmost first
function stillSpots(editor: Editor): StillSpot[] {
  return editor
    .getCurrentPageShapesSorted()
    .filter((shape): shape is CallStillShape => editor.isShapeOfType(shape, CALL_STILL_SHAPE_TYPE))
    .reverse()
    .map((shape) => {
      const { size } = shape.props;
      const centre = editor.getShapePageTransform(shape).applyToPoint({ x: size / 2, y: size / 2 });
      return { id: shape.id, x: centre.x - size / 2, y: centre.y - size / 2, size };
    });
}

/**
 * The sessions whose points we want: everyone's while the pen's out, so a
 * stroke can start on any face; otherwise only the faces that live doodles
 * are drawn on.
 */
export function wantedSessions(doodles: FaceDoodleShape[], toolId: string, people: Person[]): string[] {
  const sessions =
    toolId === "draw"
      ? people.map((person) => person.session)
      : doodles.map((doodle) => doodle.props.face);
  return [...new Set(sessions.filter((session): session is string => !!session))].sort();
}

/** What the call draws of a doodle: the width is a fraction of the face's spot size. */
export type CallDoodle = { version: number; anchors: number[][]; color: string; width: number };

/** The live doodles on the current page (not other pages'). */
export function liveDoodlesOnPage(editor: Editor): FaceDoodleShape[] {
  return editor
    .getCurrentPageShapes()
    .filter((shape): shape is FaceDoodleShape => editor.isShapeOfType(shape, FACE_DOODLE_SHAPE_TYPE));
}

// Records are immutable, so a doodle's anchors (full precision, the bulk of
// the text) are written out once however often the key is made
const anchorsText = new WeakMap<number[][], string>();

/** `JSON.stringify` of doodlesBySession's result, without redoing unchanged anchors. */
export function doodlesKey(bySession: Record<string, CallDoodle[]>): string {
  const sessions = Object.entries(bySession).map(([session, doodles]) => {
    const entries = doodles.map((doodle) => {
      let anchors = anchorsText.get(doodle.anchors);
      if (anchors === undefined) anchorsText.set(doodle.anchors, (anchors = JSON.stringify(doodle.anchors)));
      return `{"version":${JSON.stringify(doodle.version)},"anchors":${anchors},"color":${JSON.stringify(doodle.color)},"width":${JSON.stringify(doodle.width)}}`;
    });
    return `${JSON.stringify(session)}:[${entries.join(",")}]`;
  });
  return `{${sessions.join(",")}}`;
}

/**
 * What the call needs to draw each live doodle itself, by the face's session:
 * the stored anchors, the colour as the canvas draws it, and the stroke width
 * as a fraction of the face's spot size. Stills' doodles, and doodles of a face
 * with no spot, are left out.
 */
export function doodlesBySession(
  doodles: FaceDoodleShape[],
  spots: Record<string, Spot>,
  colorOf: (color: TLDefaultColorStyle) => string,
  strokeWidthOf: (shape: FaceDoodleShape) => number,
): Record<string, CallDoodle[]> {
  const bySession: Record<string, CallDoodle[]> = {};
  for (const shape of doodles) {
    const { face, version, anchors, color } = shape.props;
    const spot = face ? spots[face] : undefined;
    if (!spot) continue;
    (bySession[face] ??= []).push({
      version,
      anchors,
      color: colorOf(color),
      width: strokeWidthOf(shape) / spot.size,
    });
  }
  return bySession;
}

/** Turns pen strokes that start on a face into its doodles. Returns what stops it. */
export function registerDoodling(editor: Editor): () => void {
  // The pieces of the stroke going on now that tldraw has finished: it splits
  // a long stroke into several shapes as it's drawn
  let pieces: TLShapeId[] = [];

  return editor.sideEffects.registerAfterChangeHandler("shape", (prev, next, source) => {
    // (someone else's stroke is theirs to turn)
    if (source !== "user") return;
    if (!editor.isShapeOfType(prev, "draw") || !editor.isShapeOfType(next, "draw")) return;
    if (prev.props.isComplete || !next.props.isComplete) return;
    // Still pointing: tldraw is splitting a long stroke and carries on with
    // this piece, so it has to stay till the stroke's done
    if (editor.inputs.getIsPointing()) {
      pieces.push(next.id);
      return;
    }

    // The whole stroke, in order (an interrupted one's pieces are gone)
    const ids = [...new Set([...pieces, next.id])];
    pieces = [];
    const stroke = ids
      .map((id) => editor.getShape(id))
      .filter((shape): shape is TLDrawShape => !!shape && editor.isShapeOfType(shape, "draw"))
      .map((shape) => ({
        shape,
        page: editor.getShapePageTransform(shape).applyToPoints(editor.getShapeGeometry(shape).vertices),
      }))
      .filter(({ page }) => page.length > 0);
    if (stroke.length === 0) return;
    // (where the stroke began, not where tldraw split it)
    const face = faceUnder(stroke[0].page[0], liveSpots.get(), stillSpots(editor));
    if (!face) return;

    let points: Pt[] | null | undefined;
    let toSquare: (p: Pt) => Pt;
    let parentId: TLParentId;
    if (face.kind === "live") {
      points = livePoints.get()[face.session];
      const spot = liveSpots.get()[face.session];
      toSquare = (p) => ({ x: (p.x - spot.x) / spot.size, y: (p.y - spot.y) / spot.size });
      parentId = editor.getCurrentPageId();
    } else {
      const still = editor.getShape<CallStillShape>(face.id)!;
      points = still.props.points?.map(([x, y]) => ({ x, y }));
      const { size } = still.props;
      const toStill = editor.getShapePageTransform(still).clone().invert();
      toSquare = (p) => {
        const q = toStill.applyToPoint(p);
        return { x: q.x / size, y: q.y / size };
      };
      parentId = still.id;
    }
    // (the face is lost just now: it stays an ordinary stroke)
    if (!points) return;
    const facePoints = points;

    // A doodle a piece
    editor.deleteShapes(stroke.map(({ shape }) => shape.id));
    editor.createShapes<FaceDoodleShape>(
      stroke.map(({ shape, page }) => ({
        type: FACE_DOODLE_SHAPE_TYPE,
        parentId,
        x: 0,
        y: 0,
        props: {
          version: DOODLE_VERSION,
          face: face.kind === "live" ? face.session : "",
          anchors: page.map((p) => anchorOf(toSquare(p), facePoints)),
          color: shape.props.color,
          size: shape.props.size,
        },
      })),
    );
  });
}
