import {
  DefaultColorStyle,
  DefaultSizeStyle,
  Polyline2d,
  Rectangle2d,
  SVGContainer,
  ShapeUtil,
  T,
  Vec,
  getColorValue,
  type Editor,
  type Geometry2d,
  type RecordProps,
  type TLDefaultColorStyle,
  type TLDefaultSizeStyle,
  type TLShape,
  type TLShapeId,
} from "@tldraw/tldraw";
import { DOODLE_VERSION, FACE_POINTS, isAnchor, placeAnchor, type Pt } from "./anchor.ts";
import { livePoints, liveSpots } from "./live.ts";
import { CALL_STILL_SHAPE_TYPE } from "./CallStillShape.tsx";

// A stroke drawn on a face. Its points are kept against the face (see
// anchor.ts) and placed each frame from the face's live points, or from the
// still's points once the face has left and the doodle is the still's child.
// The shape itself stays at 0, 0 with no rotation: where it is comes from the
// face, not from x and y.

export const FACE_DOODLE_SHAPE_TYPE = "face-doodle" as const;

declare module "@tldraw/tldraw" {
  export interface TLGlobalShapePropsMap {
    [FACE_DOODLE_SHAPE_TYPE]: {
      version: number;
      // The live face's session, or "" once the doodle is on a still
      face: string;
      anchors: number[][];
      color: TLDefaultColorStyle;
      size: TLDefaultSizeStyle;
    };
  }
}

export type FaceDoodleShape = TLShape<typeof FACE_DOODLE_SHAPE_TYPE>;

// tldraw's own stroke widths per size, which it doesn't export
const STROKE_SIZES: Record<TLDefaultSizeStyle, number> = { s: 1, m: 1.75, l: 2.5, xl: 5 };

// (null if a peer's sent a face too short to place on)
function place(anchors: number[][], points: Pt[], x: number, y: number, size: number): Pt[] | null {
  if (points.length < FACE_POINTS) return null;
  return anchors.map((anchor) => {
    const p = placeAnchor(anchor as [number, number, number], points);
    return { x: x + p.x * size, y: y + p.y * size };
  });
}

// Where the doodle is drawn, in its parent's space, or null with no points.
// A doodle of a version this doesn't know, or with an anchor it can't place
// (a peer's, from somewhere newer or broken), draws nothing
export function doodlePoints(shape: FaceDoodleShape, editor: Editor): Pt[] | null {
  const { face, anchors, version } = shape.props;
  if (version !== DOODLE_VERSION || !anchors.every(isAnchor)) return null;
  if (face) {
    const points = livePoints.get()[face];
    const spot = liveSpots.get()[face];
    if (!points || !spot) return null;
    return place(anchors, points, spot.x, spot.y, spot.size);
  }
  const parent = editor.getShape(shape.parentId);
  if (!parent || !editor.isShapeOfType(parent, CALL_STILL_SHAPE_TYPE)) return null;
  const { points, size } = parent.props;
  if (!points) return null;
  return place(
    anchors,
    points.map(([x, y]) => ({ x, y })),
    0,
    0,
    size,
  );
}

/**
 * For `<Tldraw getShapeVisibility>`: a face doodle with no points (its face
 * lost, or a still with none) is hidden, so it isn't drawn, hit or brushed at
 * 0, 0, where its empty geometry sits. Everything else is as it would be.
 */
export function shapeVisibility(shape: TLShape, editor: Editor): "hidden" | "inherit" {
  if (shape.type !== FACE_DOODLE_SHAPE_TYPE) return "inherit";
  const points = doodlePoints(shape as FaceDoodleShape, editor);
  return points && points.length ? "inherit" : "hidden";
}

/**
 * Keeps face doodles with no points out of the selection: hidden, they can't
 * be clicked or brushed, but select all takes every shape, and Delete after
 * it would delete doodles no one can see. Returns what stops it.
 */
export function keepPointlessUnselected(editor: Editor): () => void {
  return editor.sideEffects.registerBeforeChangeHandler("instance_page_state", (_prev, next) => {
    const pointless = (id: TLShapeId) => {
      const shape = editor.getShape(id);
      return !!shape && shape.type === FACE_DOODLE_SHAPE_TYPE && shapeVisibility(shape, editor) === "hidden";
    };
    if (!next.selectedShapeIds.some(pointless)) return next;
    return { ...next, selectedShapeIds: next.selectedShapeIds.filter((id) => !pointless(id)) };
  });
}

function pinned(shape: FaceDoodleShape) {
  if (shape.x === 0 && shape.y === 0 && shape.rotation === 0) return;
  return { ...shape, x: 0, y: 0, rotation: 0 };
}

function pathOf(points: Pt[]) {
  if (points.length === 1) {
    const [p] = points;
    return `M ${p.x} ${p.y} L ${p.x} ${p.y}`;
  }
  return points.map((p, i) => `${i ? "L" : "M"} ${p.x} ${p.y}`).join(" ");
}

export class FaceDoodleShapeUtil extends ShapeUtil<FaceDoodleShape> {
  static override type = FACE_DOODLE_SHAPE_TYPE;

  static override props: RecordProps<FaceDoodleShape> = {
    version: T.number,
    face: T.string,
    anchors: T.arrayOf(T.arrayOf(T.number)),
    color: DefaultColorStyle,
    size: DefaultSizeStyle,
  };

  getDefaultProps(): FaceDoodleShape["props"] {
    return { version: 1, face: "", anchors: [], color: "black", size: "m" };
  }

  getGeometry(shape: FaceDoodleShape): Geometry2d {
    const points = doodlePoints(shape, this.editor);
    if (!points || points.length === 0) {
      return new Rectangle2d({ width: 0, height: 0, isFilled: false });
    }
    const vecs = points.map((p) => new Vec(p.x, p.y));
    // A dot is a line from itself to itself
    return new Polyline2d({ points: vecs.length === 1 ? [vecs[0], vecs[0].clone()] : vecs });
  }

  // Its points are already in its parent's space, so it stays at 0, 0 with no
  // rotation: a drag, nudge, align or flip can't take it off its face
  override onBeforeCreate(next: FaceDoodleShape) {
    return pinned(next);
  }
  override onBeforeUpdate(_prev: FaceDoodleShape, next: FaceDoodleShape) {
    return pinned(next);
  }

  override canResize() {
    return false;
  }
  override hideRotateHandle() {
    return true;
  }

  strokeWidth(shape: FaceDoodleShape) {
    return this.editor.getCurrentTheme().strokeWidth * STROKE_SIZES[shape.props.size];
  }

  component(shape: FaceDoodleShape) {
    const points = doodlePoints(shape, this.editor);
    if (!points || points.length === 0) return null;
    const colors = this.editor.getCurrentTheme().colors[this.editor.getColorMode()];
    return (
      <SVGContainer>
        <path
          d={pathOf(points)}
          fill="none"
          stroke={getColorValue(colors, shape.props.color, "solid")}
          strokeWidth={this.strokeWidth(shape)}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </SVGContainer>
    );
  }

  getIndicatorPath(shape: FaceDoodleShape) {
    const points = doodlePoints(shape, this.editor);
    if (!points || points.length === 0) return undefined;
    return new Path2D(pathOf(points));
  }
}
