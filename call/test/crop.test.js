import { coverOf, positionOf, shownRect, toShown } from "../src/engine/crop.js";

test("a wide video, centred, shows its middle square", () => {
  expect(shownRect({ videoWidth: 1280, videoHeight: 720, box: 100, position: [0.5, 0.5] }))
    .toEqual({ x: 280, y: 0, size: 720 });
});

test("object-position 0% shows the left edge", () => {
  expect(shownRect({ videoWidth: 1280, videoHeight: 720, box: 100, position: [0, 0.5] }).x).toBe(0);
});

test("a point in the middle of the shown square is 0.5, 0.5", () => {
  const p = toShown({ x: 0.5, y: 0.5 }, { videoWidth: 1280, videoHeight: 720, box: 100, position: [0.5, 0.5], mirrored: false });
  expect(p.x).toBeCloseTo(0.5);
  expect(p.y).toBeCloseTo(0.5);
});

test("mirrored flips across", () => {
  const p = toShown({ x: 0.25, y: 0.5 }, { videoWidth: 720, videoHeight: 720, box: 100, position: [0.5, 0.5], mirrored: true });
  expect(p.x).toBeCloseTo(0.75);
});

test("positionOf reads percentages, and empty is the middle", () => {
  expect(positionOf("37.5% 50%")).toEqual([0.375, 0.5]);
  expect(positionOf("")).toEqual([0.5, 0.5]);
});

test("coverOf centres a wide video in a square box", () => {
  const cover = coverOf({ videoWidth: 1280, videoHeight: 720, boxWidth: 200, boxHeight: 200, position: [0.5, 0.5] });
  expect(cover.scale).toBeCloseTo(200 / 720);
  expect(cover.x).toBeCloseTo((200 - (1280 * 200) / 720) / 2);
  expect(cover.y).toBeCloseTo(0);
});

test("coverOf in a wide box at position 0, 0 pins the top left", () => {
  const cover = coverOf({ videoWidth: 1280, videoHeight: 720, boxWidth: 400, boxHeight: 100, position: [0, 0] });
  expect(cover.scale).toBeCloseTo(400 / 1280);
  expect(cover.x).toBeCloseTo(0);
  expect(cover.y).toBeCloseTo(0);
});
