import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// the videos shown, by session, as shown.js would have them
const { videos, model } = vi.hoisted(() => ({ videos: new Map(), model: { load: null } }));
vi.mock("../src/engine/shown.js", () => ({
  shownVideo: (session) => videos.get(session) ?? null,
}));
vi.mock("../src/engine/landmarks.js", () => ({
  loadModel: () => model.load(),
}));

// a worker that remembers what it's told, and can be made to answer
let workers;
class Worker {
  posted = [];
  transfers = [];
  terminated = 0;
  constructor(url) {
    this.url = url;
    workers.push(this);
  }
  postMessage(message, transfer) {
    this.posted.push(message);
    this.transfers.push(transfer);
  }
  terminate() {
    this.terminated++;
  }
  answer(data) {
    this.onmessage?.({ data });
  }
  looks() {
    return this.posted.filter((message) => message.type === "look");
  }
}

function videoOf(videoWidth = 1280, videoHeight = 720) {
  const video = document.createElement("video");
  Object.defineProperty(video, "videoWidth", { value: videoWidth });
  Object.defineProperty(video, "videoHeight", { value: videoHeight });
  Object.defineProperty(video, "clientWidth", { value: 100 });
  video.style.objectPosition = "50% 50%";
  return video;
}

const face = (x, y) => Array.from({ length: 478 }, () => ({ x, y, z: 0 }));

let points;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  workers = [];
  videos.clear();
  model.load = async () => new ArrayBuffer(8);
  vi.stubGlobal("Worker", Worker);
  vi.stubGlobal("createImageBitmap", async () => ({ close() {} }));
  points = await import("../src/engine/points.js");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("tracking", () => {
  test("asks only for wanted faces", async () => {
    videos.set("a", { video: videoOf(), mirrored: false });
    videos.set("b", { video: videoOf(), mirrored: false });
    const stop = points.track(() => ["a"], () => {});
    await vi.advanceTimersByTimeAsync(66);
    expect(workers).toHaveLength(1);
    const looks = workers[0].looks();
    expect(looks.length).toBeGreaterThan(0);
    expect(looks.every((look) => look.session === "a")).toBe(true);
    // the picture's handed over, not copied
    const at = workers[0].posted.indexOf(looks[0]);
    expect(workers[0].transfers[at]).toEqual([looks[0].bitmap]);
    stop();
  });

  test("the model goes to the worker once it starts", async () => {
    videos.set("a", { video: videoOf(), mirrored: false });
    const stop = points.track(() => ["a"], () => {});
    await vi.advanceTimersByTimeAsync(66);
    const models = workers[0].posted.filter((message) => message.type === "model");
    expect(models).toHaveLength(1);
    expect(models[0].bytes).toBeInstanceOf(ArrayBuffer);
    stop();
  });

  test("one look at a time for each face", async () => {
    videos.set("a", { video: videoOf(), mirrored: false });
    const stop = points.track(() => ["a"], () => {});
    await vi.advanceTimersByTimeAsync(66 * 5);
    expect(workers[0].looks()).toHaveLength(1);
    workers[0].answer({ type: "points", session: "a", landmarks: null });
    await vi.advanceTimersByTimeAsync(66);
    expect(workers[0].looks()).toHaveLength(2);
    stop();
  });

  test("a video that isn't loaded isn't looked at", async () => {
    videos.set("a", { video: videoOf(0, 0), mirrored: false });
    const stop = points.track(() => ["a"], () => {});
    await vi.advanceTimersByTimeAsync(66 * 3);
    expect(workers.flatMap((worker) => worker.looks())).toEqual([]);
    stop();
  });

  test("points come back in the shown square", async () => {
    videos.set("a", { video: videoOf(1280, 720), mirrored: false });
    const heard = vi.fn();
    const stop = points.track(() => ["a"], heard);
    await vi.advanceTimersByTimeAsync(66);
    workers[0].answer({ type: "points", session: "a", landmarks: face(0.5, 0.5) });
    const got = heard.mock.lastCall[0].a;
    expect(got).toHaveLength(478);
    expect(got[0].x).toBeCloseTo(0.5);
    expect(got[0].y).toBeCloseTo(0.5);
    stop();
  });

  test("off-centre in a wide video is further out in the square, and mirrored is flipped", async () => {
    // 1280×720, centred: the square is x 280..1000. x 0.5 + 180/1280 is 3/4 of the way
    videos.set("a", { video: videoOf(1280, 720), mirrored: true });
    const heard = vi.fn();
    const stop = points.track(() => ["a"], heard);
    await vi.advanceTimersByTimeAsync(66);
    workers[0].answer({ type: "points", session: "a", landmarks: face(0.5 + 180 / 1280, 0.25) });
    const [point] = heard.mock.lastCall[0].a;
    expect(point.x).toBeCloseTo(0.25);
    expect(point.y).toBeCloseTo(0.25);
    stop();
  });

  test("points are eased from one look to the next", async () => {
    videos.set("a", { video: videoOf(720, 720), mirrored: false });
    const heard = vi.fn();
    const stop = points.track(() => ["a"], heard);
    await vi.advanceTimersByTimeAsync(66);
    workers[0].answer({ type: "points", session: "a", landmarks: face(0.2, 0.2) });
    await vi.advanceTimersByTimeAsync(66);
    workers[0].answer({ type: "points", session: "a", landmarks: face(0.6, 0.6) });
    expect(heard.mock.lastCall[0].a[0].x).toBeCloseTo(0.4);
    stop();
  });

  test("no face found, for long enough, is null", async () => {
    videos.set("a", { video: videoOf(), mirrored: false });
    const heard = vi.fn();
    const stop = points.track(() => ["a"], heard);
    await vi.advanceTimersByTimeAsync(66);
    workers[0].answer({ type: "points", session: "a", landmarks: face(0.5, 0.5) });
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(66);
      workers[0].answer({ type: "points", session: "a", landmarks: null });
    }
    expect(heard.mock.lastCall[0]).toEqual({ a: null });
    stop();
  });

  test("no longer wanted is null, and forgotten", async () => {
    videos.set("a", { video: videoOf(), mirrored: false });
    videos.set("b", { video: videoOf(), mirrored: false });
    let wanted = ["a", "b"];
    const heard = vi.fn();
    const stop = points.track(() => wanted, heard);
    await vi.advanceTimersByTimeAsync(66);
    workers[0].answer({ type: "points", session: "a", landmarks: face(0.5, 0.5) });
    wanted = ["b"];
    await vi.advanceTimersByTimeAsync(66);
    expect(heard.mock.lastCall[0].a).toBeNull();
    expect(workers[0].posted).toContainEqual({ type: "forget", session: "a" });
    // an answer for it that was already on its way is let go
    heard.mockClear();
    workers[0].answer({ type: "points", session: "a", landmarks: face(0.5, 0.5) });
    expect(heard).not.toHaveBeenCalled();
    stop();
  });

  test("the worker goes when nothing's wanted", async () => {
    videos.set("a", { video: videoOf(), mirrored: false });
    let wanted = ["a"];
    const stop = points.track(() => wanted, () => {});
    await vi.advanceTimersByTimeAsync(66);
    expect(workers).toHaveLength(1);
    wanted = [];
    await vi.advanceTimersByTimeAsync(66);
    expect(workers[0].terminated).toBe(1);
    // and comes back when something is
    wanted = ["a"];
    await vi.advanceTimersByTimeAsync(66);
    expect(workers).toHaveLength(2);
    stop();
    expect(workers[1].terminated).toBe(1);
  });

  test("nothing wanted starts no worker", async () => {
    const stop = points.track(() => [], () => {});
    await vi.advanceTimersByTimeAsync(66 * 3);
    expect(workers).toEqual([]);
    stop();
  });
});

describe("a picture's points", () => {
  test("one look at a still, its points as they are", async () => {
    const found = points.pointsOfPicture(document.createElement("canvas"));
    await vi.advanceTimersByTimeAsync(0);
    const [worker] = workers;
    const still = worker.posted.find((message) => message.type === "still");
    expect(still).toBeTruthy();
    worker.answer({ type: "still", id: still.id, landmarks: face(0.3, 0.7) });
    const got = await found;
    expect(got[0]).toMatchObject({ x: 0.3, y: 0.7 });
    // nothing else wanted: the worker goes
    expect(worker.terminated).toBe(1);
  });

  test("no face in it is null", async () => {
    const found = points.pointsOfPicture(document.createElement("canvas"));
    await vi.advanceTimersByTimeAsync(0);
    const still = workers[0].posted.find((message) => message.type === "still");
    workers[0].answer({ type: "still", id: still.id, landmarks: null });
    expect(await found).toBeNull();
  });

  test("the worker stays while faces are tracked", async () => {
    videos.set("a", { video: videoOf(), mirrored: false });
    const stop = points.track(() => ["a"], () => {});
    await vi.advanceTimersByTimeAsync(66);
    const found = points.pointsOfPicture(document.createElement("canvas"));
    await vi.advanceTimersByTimeAsync(0);
    expect(workers).toHaveLength(1);
    const still = workers[0].posted.find((message) => message.type === "still");
    workers[0].answer({ type: "still", id: still.id, landmarks: null });
    await found;
    expect(workers[0].terminated).toBe(0);
    stop();
  });
});

describe("a worker that breaks", () => {
  async function broken() {
    videos.set("a", { video: videoOf(), mirrored: false });
    let wanted = ["a"];
    const heard = vi.fn();
    const stop = points.track(() => wanted, heard);
    await vi.advanceTimersByTimeAsync(66);
    workers[0].answer({ type: "points", session: "a", landmarks: face(0.5, 0.5) });
    await vi.advanceTimersByTimeAsync(66);
    workers[0].onerror({ message: "it broke" });
    return { heard, stop, want: (next) => (wanted = next) };
  }

  beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  test("its faces go null, and it goes", async () => {
    const { heard, stop } = await broken();
    expect(heard.mock.lastCall[0]).toEqual({ a: null });
    expect(workers[0].terminated).toBe(1);
    stop();
  });

  test("no new worker is started on the next ticks", async () => {
    const { stop } = await broken();
    await vi.advanceTimersByTimeAsync(66 * 5);
    expect(workers).toHaveLength(1);
    stop();
  });

  test("a picture being looked at has no points", async () => {
    videos.set("a", { video: videoOf(), mirrored: false });
    const stop = points.track(() => ["a"], () => {});
    await vi.advanceTimersByTimeAsync(66);
    const found = points.pointsOfPicture(document.createElement("canvas"));
    await vi.advanceTimersByTimeAsync(0);
    workers[0].onerror({ message: "it broke" });
    expect(await found).toBeNull();
    stop();
  });

  test("a picture asked about after has none, at once, and starts nothing", async () => {
    const { stop } = await broken();
    expect(await points.pointsOfPicture(document.createElement("canvas"))).toBeNull();
    expect(workers).toHaveLength(1);
    stop();
  });

  test("once nothing's wanted, a face wanted again starts a fresh one", async () => {
    const { heard, stop, want } = await broken();
    want([]);
    await vi.advanceTimersByTimeAsync(66);
    want(["a"]);
    await vi.advanceTimersByTimeAsync(66);
    expect(workers).toHaveLength(2);
    workers[1].answer({ type: "points", session: "a", landmarks: face(0.5, 0.5) });
    expect(heard.mock.lastCall[0].a).toHaveLength(478);
    stop();
  });

  test("a face model that won't load breaks it: a picture being looked at has no points", async () => {
    model.load = async () => {
      throw new Error("no model here");
    };
    const found = points.pointsOfPicture(document.createElement("canvas"));
    await vi.advanceTimersByTimeAsync(0);
    expect(await found).toBeNull();
    expect(workers[0].terminated).toBe(1);
  });

  test("so does a new tracker, once every one's stopped", async () => {
    const { stop } = await broken();
    stop();
    const again = points.track(() => ["a"], () => {});
    await vi.advanceTimersByTimeAsync(66);
    expect(workers).toHaveLength(2);
    again();
  });
});
