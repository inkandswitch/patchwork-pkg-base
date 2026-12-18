// A still is the last frame of someone, faded: grey, and lifted most of the
// way to white, so it reads as someone who's gone rather than someone here.

export const STILL_PX = 512;
// How far each grey is lifted towards white
const LIFT = 0.55;

/** Greys and lifts RGBA pixels, in place. Alpha is kept. */
export function paleData(data: Uint8ClampedArray): Uint8ClampedArray {
  for (let i = 0; i < data.length; i += 4) {
    const grey = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const v = Math.round(grey + (255 - grey) * LIFT);
    data[i] = data[i + 1] = data[i + 2] = v;
  }
  return data;
}

function sizeOf(source: CanvasImageSource): { w: number; h: number } {
  if (typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement) {
    return { w: source.videoWidth, h: source.videoHeight };
  }
  if (typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement) {
    return { w: source.naturalWidth, h: source.naturalHeight };
  }
  const { width, height } = source as { width: number | SVGAnimatedLength; height: number | SVGAnimatedLength };
  const px = (n: number | SVGAnimatedLength) => (typeof n === "number" ? n : n.baseVal.value);
  return { w: px(width), h: px(height) };
}

/**
 * `source` drawn into a 512px square (centred, the square filled), faded, as a
 * png. Throws if the source can't be read (a cross-origin image taints the
 * canvas).
 */
export async function paleSquare(source: CanvasImageSource): Promise<Blob> {
  const { w, h } = sizeOf(source);
  if (!w || !h) throw new Error("nothing to fade");
  const scale = STILL_PX / Math.min(w, h);
  const dw = w * scale;
  const dh = h * scale;
  const dx = (STILL_PX - dw) / 2;
  const dy = (STILL_PX - dh) / 2;

  const canvas =
    typeof OffscreenCanvas !== "undefined"
    ? new OffscreenCanvas(STILL_PX, STILL_PX)
    : Object.assign(document.createElement("canvas"), { width: STILL_PX, height: STILL_PX });
  const context = canvas.getContext("2d") as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  if (!context) throw new Error("no 2d canvas");
  context.drawImage(source, dx, dy, dw, dh);
  const image = context.getImageData(0, 0, STILL_PX, STILL_PX);
  paleData(image.data);
  context.putImageData(image, 0, 0);
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type: "image/png" });
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no png"))), "image/png"),
  );
}
