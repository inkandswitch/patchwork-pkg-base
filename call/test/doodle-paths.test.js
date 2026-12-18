import { doodlePath } from "../src/ui/doodle-paths.js";
import { CANONICAL } from "./canonical.fixture.js";
import { TRIANGLES } from "../src/engine/triangles.js";

const view = { videoWidth: 720, videoHeight: 720, boxWidth: 720, boxHeight: 720, position: [0.5, 0.5], mirrored: false };
const doodle = (anchors, extra = {}) => ({ version: 1, anchors, color: "#f00", width: 0.01, ...extra });
const nums = (d) => d.match(/-?\d+(\.\d+)?/g).map(Number);
const corner = CANONICAL[TRIANGLES[0][0]];
const corner1 = CANONICAL[TRIANGLES[0][1]];

test("one anchor is a dot: M x y L x y", () => {
  const path = doodlePath(doodle([[0, 1, 0]]), CANONICAL, view);
  const x = Math.round(corner.x * 720 * 100) / 100;
  const y = Math.round(corner.y * 720 * 100) / 100;
  expect(path.d).toBe(`M ${x} ${y} L ${x} ${y}`);
});

test("two anchors are M then L, width scales with the box", () => {
  const anchors = [[0, 1, 0], [0, 0, 1]];
  const full = doodlePath(doodle(anchors), CANONICAL, view);
  expect(full.d).toMatch(/^M [\d.]+ [\d.]+ L [\d.]+ [\d.]+$/);
  expect(full.width).toBeCloseTo(0.01 * 720);
  const half = doodlePath(doodle(anchors), CANONICAL, { ...view, boxWidth: 360, boxHeight: 360 });
  expect(half.width).toBeCloseTo(0.01 * 720 * 0.5);
  nums(full.d).forEach((n, i) => expect(nums(half.d)[i]).toBeCloseTo(n / 2, 1));
  expect(nums(full.d)[0]).toBeCloseTo(corner.x * 720, 1);
  expect(nums(full.d)[2]).toBeCloseTo(corner1.x * 720, 1);
});

test("mirrored flips x across the box, y stays", () => {
  const anchors = [[0, 1, 0], [0, 0, 1]];
  const plain = nums(doodlePath(doodle(anchors), CANONICAL, view).d);
  const flipped = nums(doodlePath(doodle(anchors), CANONICAL, { ...view, mirrored: true }).d);
  expect(flipped[0]).toBeCloseTo(720 - plain[0], 1);
  expect(flipped[1]).toBeCloseTo(plain[1], 1);
  expect(flipped[2]).toBeCloseTo(720 - plain[2], 1);
  expect(flipped[3]).toBeCloseTo(plain[3], 1);
});

test("a hat above the head stays above it when mirrored", () => {
  const plain = nums(doodlePath(doodle([[-1, 0.25, -0.5]]), CANONICAL, view).d);
  const flipped = nums(doodlePath(doodle([[-1, 0.25, -0.5]]), CANONICAL, { ...view, mirrored: true }).d);
  expect(flipped[1]).toBeLessThan(0.316883 * 720);
  expect(flipped[1]).toBeCloseTo(plain[1], 1);
  expect(flipped[0]).toBeCloseTo(720 - plain[0], 1);
});

test("an unknown version, a bad anchor or too few points draws nothing", () => {
  expect(doodlePath(doodle([[0, 1, 0]], { version: 2 }), CANONICAL, view)).toBeNull();
  expect(doodlePath(doodle([[999, 0, 0]]), CANONICAL, view)).toBeNull();
  expect(doodlePath(doodle([[0, 1, 0]]), CANONICAL.slice(0, 400), view)).toBeNull();
});

test("the colour is the doodle's", () => {
  expect(doodlePath(doodle([[0, 1, 0]], { color: "#0af" }), CANONICAL, view).color).toBe("#0af");
});

// a wide video in non-square boxes at an off-centre position, expectations
// worked out by hand from object-fit: cover and the canonical points
test.each([
  { boxWidth: 200, boxHeight: 100 },
  { boxWidth: 100, boxHeight: 200 },
])("a 1280x720 video in a $boxWidth x $boxHeight box at [0.2, 0.7]", ({ boxWidth, boxHeight }) => {
  const position = [0.2, 0.7];
  const wide = { videoWidth: 1280, videoHeight: 720, boxWidth, boxHeight, position, mirrored: false };
  const scale = Math.max(boxWidth / 1280, boxHeight / 720);
  const cx = (boxWidth - 1280 * scale) * 0.2;
  const cy = (boxHeight - 720 * scale) * 0.7;
  // one unit is the shorter side, 720 video pixels
  const px = (p) => cx + p.x * 720 * scale;
  const py = (p) => cy + p.y * 720 * scale;

  const anchors = [[0, 1, 0], [0, 0, 1]];
  const plain = nums(doodlePath(doodle(anchors), CANONICAL, wide).d);
  expect(plain[0]).toBeCloseTo(px(corner), 1);
  expect(plain[1]).toBeCloseTo(py(corner), 1);
  expect(plain[2]).toBeCloseTo(px(corner1), 1);
  expect(plain[3]).toBeCloseTo(py(corner1), 1);

  const mirrored = doodlePath(doodle(anchors), CANONICAL, { ...wide, mirrored: true });
  const flipped = nums(mirrored.d);
  expect(flipped[0]).toBeCloseTo(boxWidth - px(corner), 1);
  expect(flipped[1]).toBeCloseTo(py(corner), 1);
  expect(flipped[2]).toBeCloseTo(boxWidth - px(corner1), 1);
  expect(mirrored.width).toBeCloseTo(0.01 * 720 * scale);

  // the head anchor, mirrored, still sits above the eyes
  const eyes = { x: 0.438326, y: 0.316883 };
  const hat = nums(doodlePath(doodle([[-1, 0.25, -0.5]]), CANONICAL, { ...wide, mirrored: true }).d);
  expect(hat[1]).toBeLessThan(py(eyes));
  expect(hat[0]).toBeGreaterThan(0);
});
