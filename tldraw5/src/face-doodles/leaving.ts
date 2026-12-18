// When someone leaves the call, their face stays: a faded still where their
// face was, holding the doodles drawn on it. Come back within 10 seconds and
// you take it back. Doodles of a face long gone, with nobody keeping them, are
// swept away.
import type { AutomergeUrl, Repo } from "@automerge/automerge-repo/slim";
import type { UnixFileEntry } from "@inkandswitch/patchwork-filesystem";
import { automergeUrlToServiceWorkerUrl } from "@inkandswitch/patchwork-filesystem";
import {
  AssetRecordType,
  createShapeId,
  type Editor,
  type TLParentId,
  type TLShapeId,
} from "@tldraw/tldraw";
import type { Person, Spot } from "../call-faces.ts";
import { CALL_STILL_SHAPE_TYPE, type CallStillShape } from "./CallStillShape.tsx";
import { FACE_DOODLE_SHAPE_TYPE, type FaceDoodleShape } from "./FaceDoodleShape.tsx";
import { STILL_PX, paleSquare } from "./pale.ts";
import { forgetPoints, lastPoints } from "./live.ts";

/** What the call says of someone who left (its protocol.js, `onLeft`). */
export type Left = {
  key: string;
  session: string;
  contact: string | null;
  name: string;
  colour: string;
  /** Their avatar's automerge url, or an http one */
  avatar: string | null;
  spot: Spot;
  /** Their last frame, a png */
  picture: Blob | null;
  points: { x: number; y: number; z: number }[] | null;
  leftAt: number;
};

export const RECLAIM_MS = 10_000;
export const ORPHAN_MS = 15_000;

const stillIdOf = (session: string) => createShapeId("call-still:" + session);

/** A picture, faded into a still's square png. */
export async function paleBlob(picture: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(picture);
  try {
    return await paleSquare(bitmap);
  } finally {
    bitmap.close();
  }
}

async function avatarBlob(avatar: string): Promise<Blob> {
  const url = avatar.startsWith("http") ? avatar : automergeUrlToServiceWorkerUrl(avatar as AutomergeUrl);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`avatar: ${response.status}`);
  return response.blob();
}

// The faded picture, or their avatar faded, or null: a still with no image
// shows their initial on their colour
async function stillImage(left: Left, fade: (picture: Blob) => Promise<Blob>) {
  try {
    if (left.picture) return await fade(left.picture);
    if (left.avatar) return await fade(await avatarBlob(left.avatar));
  } catch (error) {
    console.warn("[tldraw5] couldn't keep a picture of a face that left", error);
  }
  return null;
}

/**
 * Keeps the face of someone who left as a still at their spot, with the
 * doodles drawn on their face moved onto it, then gives it their picture.
 * `onKept` hears as soon as the still's there, before the picture's made.
 * `fade` turns a picture into the still's png (it's only swapped out by tests).
 */
export async function keepFace(
  editor: Editor,
  repo: Pick<Repo, "create2">,
  left: Left,
  {
    fade = paleBlob,
    onKept,
  }: { fade?: (picture: Blob) => Promise<Blob>; onKept?: () => void } = {},
): Promise<void> {
  const id = stillIdOf(left.session);
  const about = {
    name: left.name,
    colour: left.colour,
    contact: left.contact ?? "",
    leave: left.session,
    leftAt: left.leftAt,
  };
  // (no face found in the picture, as they'd turned away: the last points
  // their face was seen with, in the same square, or its doodles never draw)
  const found = left.points ?? lastPoints(left.session);
  forgetPoints(left.session);
  const points = found ? found.map((p) => [p.x, p.y]) : null;
  // The still and its doodles first, so they're kept even while the picture's
  // being made
  editor.run(
    () => {
      if (editor.getShape(id)) {
        // (kept again: what it says of them, but not where it's been moved
        // to, or what it's been sized to, or a picture or points it has)
        editor.updateShape<CallStillShape>({
          id,
          type: CALL_STILL_SHAPE_TYPE,
          props: points ? { ...about, points } : about,
        });
      } else {
        editor.createShape<CallStillShape>({
          id,
          type: CALL_STILL_SHAPE_TYPE,
          parentId: editor.getCurrentPageId(),
          x: left.spot.x,
          y: left.spot.y,
          props: { ...about, size: left.spot.size, points, assetId: null },
        });
      }
      moveDoodles(editor, doodlesOf(editor, left.session), id, "");
    },
    { history: "ignore", ignoreShapeLock: true },
  );
  onKept?.();

  const image = await stillImage(left, fade);
  if (!image) return;
  const content = new Uint8Array(await image.arrayBuffer());
  // (taken back, or deleted, while the picture was made: no file for nothing)
  if (!editor.getShape(id)) return;
  const name = `${left.name || "Someone"} left ${new Date(left.leftAt).toLocaleString()}.png`;
  // `create2`, as in tool.tsx's asset handler, so the file syncs
  const file = await repo.create2<UnixFileEntry>({
    content,
    extension: "png",
    mimeType: "image/png",
    name,
  } as UnixFileEntry);
  // (or while the file was made)
  if (!editor.getShape(id)) return;
  const assetId = AssetRecordType.createId("call-still:" + left.session);
  editor.run(
    () => {
      editor.createAssets([
        AssetRecordType.create({
          id: assetId,
          type: "image",
          props: {
            w: STILL_PX,
            h: STILL_PX,
            name,
            isAnimated: false,
            mimeType: "image/png",
            src: automergeUrlToServiceWorkerUrl(file.url),
          },
        }),
      ]);
      editor.updateShape<CallStillShape>({ id, type: CALL_STILL_SHAPE_TYPE, props: { assetId } });
    },
    { history: "ignore", ignoreShapeLock: true },
  );
}

/** Every face-doodle in the doc, on every page. */
export function allDoodles(editor: Editor): FaceDoodleShape[] {
  return editor.store
    .allRecords()
    .filter(
      (record): record is FaceDoodleShape =>
        record.typeName === "shape" && record.type === FACE_DOODLE_SHAPE_TYPE,
    );
}

const doodlesOf = (editor: Editor, session: string) =>
  allDoodles(editor).filter((doodle) => doodle.props.face === session);

// (a doodle stays at 0, 0 wherever it goes: its points are placed in its
// parent's space, see FaceDoodleShape)
function moveDoodles(editor: Editor, doodles: FaceDoodleShape[], parentId: TLParentId, face: string) {
  if (!doodles.length) return;
  editor.reparentShapes(doodles.map((doodle) => doodle.id), parentId);
  editor.updateShapes<FaceDoodleShape>(
    doodles.map((doodle) => ({ id: doodle.id, type: FACE_DOODLE_SHAPE_TYPE, props: { face } })),
  );
}

/**
 * The newest still of `contact` that left within 10 seconds of `now`, either
 * side: the still's stamped by its keeper's clock, `now` is the returner's.
 */
export function reclaimable(
  stills: CallStillShape[],
  contact: string | null | undefined,
  now: number,
): CallStillShape | null {
  if (!contact) return null;
  let best: CallStillShape | null = null;
  for (const still of stills) {
    if (still.props.contact !== contact) continue;
    if (Math.abs(now - still.props.leftAt) > RECLAIM_MS) continue;
    if (!best || still.props.leftAt > best.props.leftAt) best = still;
  }
  return best;
}

/**
 * The still of a leaving of `session`, your session now, or null. Someone kept
 * you while your screen had lost them (a dropped network, a sleep), but you
 * never left: the call takes you back with the same session, so you take the
 * still back too, however old it is.
 */
export function mine(
  stills: CallStillShape[],
  session: string | null | undefined,
): CallStillShape | null {
  if (!session) return null;
  return stills.find((still) => still.props.leave === session) ?? null;
}

// Whether two faces' circles meet
function circlesMeet(a: Spot, b: Spot) {
  const dx = a.x + a.size / 2 - (b.x + b.size / 2);
  const dy = a.y + a.size / 2 - (b.y + b.size / 2);
  return Math.hypot(dx, dy) < (a.size + b.size) / 2;
}

/**
 * A still of `contact`'s, too old to take back, that their face at `spot`
 * would sit under (their circles meet), or null. Back after a while, the still
 * stays as a memory and their face is put fresh beside it.
 */
export function buriedUnder(
  stills: CallStillShape[],
  contact: string | null | undefined,
  spot: Spot,
  now: number,
): CallStillShape | null {
  if (!contact) return null;
  return (
    stills.find(
      (still) =>
        still.props.contact === contact &&
        Math.abs(now - still.props.leftAt) > RECLAIM_MS &&
        circlesMeet(spot, { x: still.x, y: still.y, size: still.props.size }),
    ) ?? null
  );
}

/**
 * Takes a still back for the live face `session`: its doodles go back on the
 * face, the still goes, and its spot is where to put the face.
 */
export function reclaim(editor: Editor, still: CallStillShape, session: string): Spot {
  const spot = { x: still.x, y: still.y, size: still.props.size };
  editor.run(
    () => {
      const doodles = editor
        .getSortedChildIdsForParent(still.id)
        .map((id) => editor.getShape(id))
        .filter((shape): shape is FaceDoodleShape => !!shape && shape.type === FACE_DOODLE_SHAPE_TYPE);
      moveDoodles(editor, doodles, still.parentId, session);
      editor.deleteShape(still.id);
      if (still.props.assetId) editor.deleteAssets([still.props.assetId]);
    },
    { history: "ignore", ignoreShapeLock: true },
  );
  return spot;
}

/**
 * The live doodles whose face was in this call and hasn't been for over 15
 * seconds. A face never seen in it is someone else's call's, and is left be;
 * and alone in the call, nothing is.
 * `seen` (every session seen in the call) and `firstMissing` (when each face
 * was first seen gone) are kept up in place.
 */
export function orphans(
  doodles: FaceDoodleShape[],
  people: Person[],
  firstMissing: Map<string, number>,
  seen: Set<string>,
  now: number,
): TLShapeId[] {
  const here = new Set(people.map((person) => person.session).filter((session): session is string => !!session));
  for (const session of here) seen.add(session);
  // Nobody else in the call: likelier you've lost the network, or slept, than
  // that they've all gone (the call says they're "lost"). Nothing's an orphan
  if (!people.some((person) => !person.me)) {
    firstMissing.clear();
    return [];
  }
  const faces = new Set(doodles.map((doodle) => doodle.props.face).filter(Boolean));
  for (const face of firstMissing.keys()) {
    if (here.has(face) || !faces.has(face)) firstMissing.delete(face);
  }
  for (const face of faces) {
    if (seen.has(face) && !here.has(face) && !firstMissing.has(face)) firstMissing.set(face, now);
  }
  return doodles
    .filter((doodle) => {
      const since = firstMissing.get(doodle.props.face);
      return since !== undefined && now - since > ORPHAN_MS;
    })
    .map((doodle) => doodle.id);
}
