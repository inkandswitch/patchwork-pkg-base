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
