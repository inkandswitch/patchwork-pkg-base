// where a face's video shows in its circle: the square of the picture that
// object-fit: cover shows in a square box, and the mirroring on top of it.
// the inverse of centreOn (face.js), so points can go from the video into the
// circle as it's drawn

/** the square of the video (in video pixels) a box×box circle shows */
export function shownRect({ videoWidth, videoHeight, position: [px, py] }) {
  const size = Math.min(videoWidth, videoHeight);
  return {
    x: (videoWidth - size) * px,
    y: (videoHeight - size) * py,
    size,
  };
}

/** a landmark ({x, y}, fractions of the video) as 0..1 of the shown square */
export function toShown(point, options) {
  const rect = shownRect(options);
  const x = (point.x * options.videoWidth - rect.x) / rect.size;
  const y = (point.y * options.videoHeight - rect.y) / rect.size;
  return { x: options.mirrored ? 1 - x : x, y };
}

/** an object-position ("37.5% 50%") as [0.375, 0.5]; empty is the middle */
export function positionOf(objectPosition) {
  const parts = String(objectPosition ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return [0.5, 0.5];
  return parts.slice(0, 2).map((part) => parseFloat(part) / 100);
}

/** where object-fit: cover puts the video in a box of any shape: a video pixel
 *  (vx, vy) shows at box pixel (x + vx * scale, y + vy * scale) */
export function coverOf({ videoWidth, videoHeight, boxWidth, boxHeight, position: [px, py] }) {
  const scale = Math.max(boxWidth / videoWidth, boxHeight / videoHeight);
  return {
    scale,
    x: (boxWidth - videoWidth * scale) * px,
    y: (boxHeight - videoHeight * scale) * py,
  };
}
