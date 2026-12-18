import { describe, expect, test } from "vitest";
import { paleData } from "./pale";

describe("paleData", () => {
  test("paleData greys and lifts", () => {
    const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 128]);
    const out = paleData(data);
    // (in place)
    expect(out).toBe(data);
    expect([...data]).toEqual([175, 175, 175, 255, 140, 140, 140, 128]);
  });
});
