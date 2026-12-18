import { keeperOf } from "../src/engine/keeper.js";
const url = "automerge:doc";
const a = { session: "a", key: "ka", faces: [url] };
const b = { session: "b", key: "kb", faces: [url] };
const c = { session: "c", key: "kc", faces: [] };

test("hanging up, you keep your own", () => {
  expect(keeperOf({ leaver: b, how: "hang-up", url, me: b, remaining: [a, b] })).toBe("me");
  expect(keeperOf({ leaver: b, how: "hang-up", url, me: a, remaining: [a, b] })).toBe(null);
});
test("dropped, the lowest showing the canvas keeps it", () => {
  expect(keeperOf({ leaver: b, how: "drop", url, me: a, remaining: [a, c] })).toBe("me");
});
test("not showing the canvas, you don't, even if you're lowest", () => {
  const a2 = { ...a, faces: [] };
  expect(keeperOf({ leaver: b, how: "page", url, me: a2, remaining: [a2, c] })).toBe(null);
});
test("nobody keeps it while the leaver's key is still in the call", () => {
  const b2 = { session: "b2", key: "kb", faces: [url] };
  expect(keeperOf({ leaver: b, how: "drop", url, me: a, remaining: [a, b2] })).toBe(null);
});
test("dropped, a lower screen showing it keeps it, not me", () => {
  const z = { session: "z", key: "kz", faces: [url] };
  expect(keeperOf({ leaver: b, how: "drop", url, me: z, remaining: [a, z] })).toBe(null);
  expect(keeperOf({ leaver: b, how: "drop", url, me: a, remaining: [a, z] })).toBe("me");
});
test("nobody showing the canvas: nobody keeps it", () => {
  expect(keeperOf({ leaver: b, how: "drop", url, me: c, remaining: [c] })).toBe(null);
});
test("hanging up from a screen not showing the canvas, the lowest showing it keeps it", () => {
  const away = { ...b, faces: [] };
  expect(keeperOf({ leaver: away, how: "hang-up", url, me: a, remaining: [a, away] })).toBe("me");
  expect(keeperOf({ leaver: away, how: "hang-up", url, me: away, remaining: [a, away] })).toBe(null);
});
test("hanging up while showing it, you keep it even when you're not the lowest", () => {
  expect(keeperOf({ leaver: b, how: "hang-up", url, me: b, remaining: [a, b] })).toBe("me");
});
test("lost (you heard nobody, so it's likely you who's gone): nobody keeps it", () => {
  expect(keeperOf({ leaver: b, how: "lost", url, me: a, remaining: [a] })).toBe(null);
});
