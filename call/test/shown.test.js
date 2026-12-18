import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { frameNow, lastFrame, show, shownVideo } from "../src/engine/shown.js";

const draws = [];
const scales = [];

function videoOf(videoWidth = 1280, videoHeight = 720) {
  const video = document.createElement("video");
  Object.defineProperty(video, "videoWidth", { value: videoWidth });
  Object.defineProperty(video, "videoHeight", { value: videoHeight });
  Object.defineProperty(video, "clientWidth", { value: 100 });
  video.style.objectPosition = "50% 50%";
  return video;
}

beforeEach(() => {
  vi.useFakeTimers();
  draws.length = 0;
  scales.length = 0;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ({
    drawImage: (...args) => draws.push(args),
    scale: (...args) => scales.push(args),
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("shown", () => {
  it("frameNow draws the shown square into 512", () => {
    const video = videoOf();
    const release = show("a", video, { mirrored: false });
    const canvas = frameNow("a");
    expect(canvas.width).toBe(512);
    expect(canvas.height).toBe(512);
    expect(draws.at(-1)).toEqual([video, 280, 0, 720, 720, 0, 0, 512, 512]);
    release();
  });

  it("a mirrored face is drawn unmirrored", () => {
    const release = show("m", videoOf(), { mirrored: true });
    frameNow("m");
    expect(draws.length).toBeGreaterThan(0);
    expect(scales).toEqual([]);
    release();
  });

  it("frameNow is null for a session nobody shows, or a video not loaded", () => {
    expect(frameNow("nobody")).toBe(null);
    const release = show("blank", videoOf(0, 0), { mirrored: false });
    expect(frameNow("blank")).toBe(null);
    release();
  });

  it("last frame outlives release for 15s", () => {
    const release = show("l", videoOf(), { mirrored: false });
    expect(lastFrame("l")).not.toBe(null);
    release();
    vi.advanceTimersByTime(14_999);
    expect(lastFrame("l")).not.toBe(null);
    vi.advanceTimersByTime(2);
    expect(lastFrame("l")).toBe(null);
  });

  it("refreshes the last frame every second while shown", () => {
    const release = show("r", videoOf(), { mirrored: false });
    const before = draws.length;
    vi.advanceTimersByTime(3000);
    expect(draws.length).toBe(before + 3);
    release();
    vi.advanceTimersByTime(3000);
    expect(draws.length).toBe(before + 3);
  });

  it("the last show wins", () => {
    const first = videoOf();
    const second = videoOf();
    const releaseFirst = show("w", first, { mirrored: false });
    const releaseSecond = show("w", second, { mirrored: true });
    expect(shownVideo("w")).toEqual({ video: second, mirrored: true });
    releaseSecond();
    expect(shownVideo("w")).toEqual({ video: first, mirrored: false });
    releaseFirst();
    expect(shownVideo("w")).toBe(null);
  });
});
