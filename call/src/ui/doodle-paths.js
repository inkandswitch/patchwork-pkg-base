// where a face doodle is drawn in a tile: its anchors placed on the face (in
// equal units, video pixels over the video's shorter side), through the cover
// crop into the box, and mirrored if the tile is

import { DOODLE_VERSION, FACE_POINTS, isAnchor, placeAnchor } from "../engine/anchor.js";
import { coverOf } from "../engine/crop.js";

const round = (n) => Math.round(n * 100) / 100;

/** a doodle as an svg path in box pixels, or null if it can't be drawn */
export function doodlePath(doodle, points, view) {
  if (!doodle || doodle.version !== DOODLE_VERSION) return null;
  if (!Array.isArray(doodle.anchors) || !doodle.anchors.length) return null;
  if (!doodle.anchors.every(isAnchor)) return null;
  if (!points || points.length < FACE_POINTS) return null;

  const { videoWidth, videoHeight, boxWidth, mirrored } = view;
  const unit = Math.min(videoWidth, videoHeight);
  const cover = coverOf(view);

  const placed = doodle.anchors.map((anchor) => {
    const at = placeAnchor(anchor, points);
    const x = cover.x + at.x * unit * cover.scale;
    const y = cover.y + at.y * unit * cover.scale;
    return { x: mirrored ? boxWidth - x : x, y };
  });
  if (placed.length === 1) placed.push(placed[0]);

  const d = placed
    .map((p, i) => `${i ? "L" : "M"} ${round(p.x)} ${round(p.y)}`)
    .join(" ");
  return { d, width: doodle.width * unit * cover.scale, color: doodle.color };
}
