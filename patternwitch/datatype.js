/**
 * @typedef {Object} PatternWitchDoc
 * @property {string}   title
 * @property {number}   height   - number of rows
 * @property {number}   width    - number of columns
 * @property {number[][]} pixels - rows of palette indices
 * @property {string[]} palette  - hex colours, 6+ entries (the "pots")
 * @property {Object<string, number[][]>} [icons] - optional, keyed by pot
 *   number: an ICON_SIZE × ICON_SIZE grid of 0/1. A pot with an entry paints
 *   its icon (in the pot's colour, on colour 0) instead of a flat square.
 *   A pot without one is a flat colour, which is every pot in an older doc.
 */

export const DEFAULT_PALETTE = ["#f4f1de", "#e07a5f", "#3d405b", "#81b29a"];
export const DEFAULT_SIZE = 50;
export const MIN_SIZE = 4;
export const MAX_SIZE = 200;
export const MIN_COLORS = 2;
export const MAX_COLORS = 15;
export const ICON_SIZE = 8;

export function makePixels(width, height, fill = 0) {
  return Array.from({ length: height }, () =>
    Array.from({ length: width }, () => fill),
  );
}

// The icon a pot paints with, or null for a flat colour. Pot 0 is the
// background the icons sit on, so it never has one, and an icon with nothing
// drawn in it counts as none.
export function iconOf(doc, pot) {
  const icon = pot > 0 && doc.icons?.[pot];
  if (!icon || !icon.some((row) => row.some((v) => v))) return null;
  return icon;
}

// Set or clear one cell of a pot's icon (inside a change). The entry appears
// with the first mark and goes with the last, so a pot is an icon pot exactly
// when it has one.
export function setIconCell(d, pot, x, y, on) {
  const v = on ? 1 : 0;
  if (!d.icons?.[pot]) {
    if (!v) return;
    if (!d.icons) d.icons = {};
    d.icons[pot] = makePixels(ICON_SIZE, ICON_SIZE, 0);
  }
  const icon = d.icons[pot];
  if (icon[y][x] === v) return;
  icon[y][x] = v;
  if (!v && !icon.some((row) => row.some((c) => c))) delete d.icons[pot];
}

// Icons are keyed by pot number, so when a pot is removed (by -1) or put back
// (by +1) the icons of the pots from `from` up move with them (inside a
// change). Nearest the gap first, so no icon lands on one still to move.
export function shiftIcons(d, from, by) {
  if (!d.icons) return;
  const pots = Object.keys(d.icons)
    .map(Number)
    .filter((k) => k >= from)
    .sort((a, b) => (by < 0 ? a - b : b - a));
  for (const k of pots) {
    d.icons[k + by] = d.icons[k].map((row) => [...row]);
    delete d.icons[k];
  }
}

export const PatternWitchDatatype = {
  init(doc) {
    doc.title = "PatternWitch";
    doc.width = DEFAULT_SIZE;
    doc.height = DEFAULT_SIZE;
    doc.palette = [...DEFAULT_PALETTE];
    doc.pixels = makePixels(DEFAULT_SIZE, DEFAULT_SIZE, 0);
  },
  getTitle(doc) {
    return doc.title || "PatternWitch";
  },
  setTitle(doc, title) {
    doc.title = title;
  },
  markCopy(doc) {
    doc.title = "Copy of " + this.getTitle(doc);
  },
};

export default PatternWitchDatatype;
