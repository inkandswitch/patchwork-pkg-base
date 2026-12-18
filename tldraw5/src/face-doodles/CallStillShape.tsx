import {
  Circle2d,
  HTMLContainer,
  ShapeUtil,
  T,
  assetIdValidator,
  resizeBox,
  useImageOrVideoAsset,
  type Geometry2d,
  type RecordProps,
  type TLAssetId,
  type TLBaseBoxShape,
  type TLResizeInfo,
  type TLShape,
  type TLShapeId,
} from "@tldraw/tldraw";

// Someone's face, left behind when they left the call: the last frame of
// them, faded, or else their initial on their colour. Their doodles become its
// children, and are drawn from its points. Deleting it deletes them too, as
// tldraw deletes the children of any shape it deletes.

export const CALL_STILL_SHAPE_TYPE = "call-still" as const;

declare module "@tldraw/tldraw" {
  export interface TLGlobalShapePropsMap {
    [CALL_STILL_SHAPE_TYPE]: {
      size: number;
      assetId: TLAssetId | null;
      name: string;
      colour: string;
      contact: string;
      // The leaver's per-join call id
      leave: string;
      leftAt: number;
      // The face's points as [x, y] pairs, 0..1 across the still
      points: number[][] | null;
    };
  }
}

export type CallStillShape = TLShape<typeof CALL_STILL_SHAPE_TYPE>;

export class CallStillShapeUtil extends ShapeUtil<CallStillShape> {
  static override type = CALL_STILL_SHAPE_TYPE;

  static override props: RecordProps<CallStillShape> = {
    size: T.number,
    assetId: assetIdValidator.nullable(),
    name: T.string,
    colour: T.string,
    contact: T.string,
    leave: T.string,
    leftAt: T.number,
    points: T.arrayOf(T.arrayOf(T.number)).nullable(),
  };

  getDefaultProps(): CallStillShape["props"] {
    return {
      size: 160,
      assetId: null,
      name: "",
      colour: "#888",
      contact: "",
      leave: "",
      leftAt: 0,
      points: null,
    };
  }

  getGeometry(shape: CallStillShape): Geometry2d {
    return new Circle2d({ radius: shape.props.size / 2, isFilled: true });
  }

  override isAspectRatioLocked() {
    return true;
  }
  override hideRotateHandle() {
    return true;
  }

  // Square, whatever the handles say: the bigger side wins
  override onResize(shape: CallStillShape, info: TLResizeInfo<CallStillShape>) {
    const box = (s: CallStillShape) =>
      ({ ...s, props: { w: s.props.size, h: s.props.size } }) as unknown as TLBaseBoxShape;
    const resized = resizeBox(box(shape), {
      ...info,
      initialShape: box(info.initialShape),
    });
    return {
      x: resized.x,
      y: resized.y,
      props: { size: Math.max(resized.props.w, resized.props.h) },
    };
  }

  component(shape: CallStillShape) {
    return <CallStill shape={shape} />;
  }

  getIndicatorPath(shape: CallStillShape) {
    const r = shape.props.size / 2;
    const path = new Path2D();
    path.arc(r, r, r, 0, Math.PI * 2);
    return path;
  }
}

function CallStill({ shape }: { shape: CallStillShape }) {
  const { size, assetId, name, colour } = shape.props;
  const { url } = useImageOrVideoAsset({
    shapeId: shape.id as TLShapeId,
    assetId,
    width: size,
  });
  return (
    <HTMLContainer
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        overflow: "hidden",
        boxSizing: "border-box",
        border: `2px solid color-mix(in srgb, ${colour} 50%, transparent)`,
        background: `color-mix(in srgb, ${colour} 35%, white)`,
        display: "grid",
        placeItems: "center",
      }}
    >
      {url ? (
        <img
          src={url}
          alt={name}
          draggable={false}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        <span
          aria-label={name}
          style={{
            color: colour,
            font: `${Math.round(size * 0.45)}px/1 system-ui, sans-serif`,
          }}
        >
          {(name.trim()[0] ?? "").toUpperCase()}
        </span>
      )}
    </HTMLContainer>
  );
}
