import { afterEach, describe, expect, it, vi } from "vitest";
import { createSignal } from "solid-js";

const [inCall] = createSignal({ id: "s" });
vi.mock("../src/engine/call.js", () => ({
  call: {
    get: () => inCall(),
    peers: () => [],
    people: () => [{ id: "me", session: "sess" }],
    me: () => ({ contact: "c" }),
    find: () => null,
  },
}));
// a face with no video of its own: the test puts one in
vi.mock("../src/ui/ui.js", () => ({ Face: () => document.createElement("div") }));
vi.mock("../src/ui/styles.css", () => ({}));

const { CallFace } = await import("../src/call-face.js");
const { shownVideo } = await import("../src/engine/shown.js");

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => vi.restoreAllMocks());

describe("call-face points", () => {
  it("registers a video that appears later, and lets go when it leaves", async () => {
    const raf = vi.spyOn(globalThis, "requestAnimationFrame");
    const element = document.createElement("div");
    element.setAttribute("person", "me");
    element.setAttribute("points", "");
    const cleanup = CallFace(element);
    await tick();
    expect(shownVideo("sess")).toBe(null);
    const video = document.createElement("video");
    element.append(video);
    await tick();
    expect(shownVideo("sess")?.video).toBe(video);
    video.remove();
    await tick();
    expect(shownVideo("sess")).toBe(null);
    expect(raf).not.toHaveBeenCalled();
    cleanup();
  });
});
