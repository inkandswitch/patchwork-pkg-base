import { afterEach, describe, expect, it } from "vitest";
import { doodledSessions, doodlesOf, holdDoodles } from "../src/engine/doodles.js";

const doodle = (color = "red") => ({ version: 1, anchors: [[0, 0.2, 0.3]], color, width: 0.1 });

const releases = [];
const hold = (read) => {
  const release = holdDoodles(read);
  releases.push(release);
  return release;
};
afterEach(() => releases.splice(0).forEach((release) => release()));

describe("held doodles", () => {
  it("keeps every holder's doodles for a session", () => {
    hold(() => ({ a: [doodle("red")] }));
    hold(() => ({ a: [doodle("blue")] }));
    expect(doodlesOf("a").map((d) => d.color)).toEqual(["red", "blue"]);
    expect(doodlesOf("b")).toEqual([]);
  });

  it("drops a released holder's", () => {
    const release = hold(() => ({ a: [doodle("red")] }));
    hold(() => ({ a: [doodle("blue")] }));
    release();
    expect(doodlesOf("a").map((d) => d.color)).toEqual(["blue"]);
  });

  it("takes nothing from a read of undefined, null, or a string", () => {
    for (const bad of [undefined, null, "x"]) hold(() => bad);
    expect(doodlesOf("a")).toEqual([]);
    expect(doodledSessions()).toEqual([]);
  });

  it("takes nothing from a read that throws, and the others still count", () => {
    hold(() => {
      throw new Error("a canvas's bug");
    });
    hold(() => ({ a: [doodle()] }));
    expect(doodlesOf("a")).toHaveLength(1);
    expect(doodledSessions()).toEqual(["a"]);
  });

  it("skips entries that aren't valid", () => {
    const { color, ...noColor } = doodle();
    hold(() => ({
      a: [
        noColor,
        { ...doodle(), version: "1" },
        { ...doodle(), anchors: null },
        { ...doodle(), width: -1 },
        { ...doodle(), width: NaN },
        null,
        doodle("ok"),
      ],
      b: "nope",
    }));
    expect(doodlesOf("a").map((d) => d.color)).toEqual(["ok"]);
    expect(doodlesOf("b")).toEqual([]);
  });

  it("reads afresh each time, so a change in place is seen", () => {
    const doodles = {};
    hold(() => doodles);
    expect(doodlesOf("a")).toEqual([]);
    doodles.a = [doodle()];
    expect(doodlesOf("a")).toHaveLength(1);
  });

  it("lists the sessions with at least one valid doodle", () => {
    hold(() => ({ a: [doodle()], b: [], c: [{ nope: true }] }));
    hold(() => ({ d: [doodle()] }));
    expect(doodledSessions().sort()).toEqual(["a", "d"]);
  });
});
