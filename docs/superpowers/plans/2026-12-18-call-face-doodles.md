# Call face doodles, and faces that stay — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In tldraw5, draw on a call face and have the stroke stick to and bend with the face; when someone leaves, their face stays as a faded still with its doodles, and a return within 10 seconds takes it back.

**Architecture:** The `call` package tracks the faces it shows on a canvas (mediapipe face landmarker in a worker, viewer side) and hands the points, already in each face circle's own 0..1 space, to tldraw5 through a new provider subscription, along with a "they left, keep their face" callback. tldraw5 gets two new shapes: `face-doodle` (points kept against the face mesh or the head frame) and `call-still` (the faded picture, a `UnixFileEntry` asset). Live faces move under the shapes (`OnTheCanvas`).

**Tech Stack:** call: vanilla JS + Solid, vitest + happy-dom, `@mediapipe/tasks-vision@0.10.14` from jsdelivr (as `effects.worker.js`). tldraw5: React + TypeScript, `@tldraw/tldraw@5.2.5`, vitest + happy-dom.

**Spec:** `docs/superpowers/specs/2026-12-18-call-face-doodles-design.md`

## Global Constraints

- `call/` and `tldraw5/` are separate packages: no imports between them, no `workspace:`/`file:`/`link:` deps. They meet only through the provider (`patchwork:subscribe` selectors and `patchwork:call` events). Code both need is copied.
- No new npm dependencies in either package.
- With no call package installed, tldraw5 renders no live faces and breaks nothing; `call-still` and `face-doodle` shapes on a still still render.
- Nothing writes to the canvas doc per frame.
- Doodle point format is fixed (stored in shared docs): `version: 1`; mediapipe's canonical 468-point face mesh triangles (iris points 468–477 unused); head frame = midpoint of landmarks 33 and 263, x along 33→263, unit = distance from 234 to 454, y perpendicular (screen-down positive).
- Stills: 512×512, unmirrored, desaturated and lifted towards white; kept square on resize.
- Reclaim window: 10 000 ms. Orphan doodle grace: 15 000 ms. Last-frame refresh: every 1 000 ms. Point sampling: every 66 ms per tracked face.
- Still shape id: `shape:call-still:<leave>` where `leave` is the leaver's per-join call id (`crypto.randomUUID()` in `join`, `call/src/engine/call.js`).
- House style in `call/`: the existing comment voice (lowercase, plain), Solid where reactive, no TypeScript.
- Browser checks run on astrobleme (never Playwright locally), with peers in separate browsers (two tabs in one browser never exchange ephemeral messages).

## Review Focus

1. **A doodle's selection follows its face.** Clicking where the doodle is drawn now (not where it was drawn) selects it. → Task 8 test `geometry follows live points`.
2. **Leaving with the camera off.** The still is their avatar faded, or their initial on their colour. Nothing breaks. → Task 11 test `a leaving with no picture makes a still with no image`.
3. **The same person in two tabs.** One tab leaving makes no still while their other tab is still in the call. → Task 3 test `nobody keeps it while the leaver's key is still in the call`.
4. **Clocks a few seconds apart.** The keeper stamps the still and the returner compares against its own clock. A return 9s later on the keeper's clock, with the returner's clock 3s behind, still reclaims. → Task 11 test `reclaims across a small clock skew`.
5. **A pen stroke ending while the face is lost** (turned away, tracking warming up) stays an ordinary draw shape. Nothing is thrown. → Task 10 test `no points: stays a draw shape`.

---

## File Structure

**call/**
- `src/engine/crop.js` (new): pure mapping between video pixels and the shown face square (object-fit cover + object-position + mirroring).
- `src/engine/keeper.js` (new): pure "who keeps this leaving's still" rule.
- `src/engine/shown.js` (new): registry of face videos shown on canvases, their last frames (512px squares).
- `src/engine/points.worker.js` (new): classic worker running face landmarkers (one per tracked face, VIDEO mode; one IMAGE mode for stills).
- `src/engine/points.js` (new): samples registered videos, talks to the worker, maps and smooths points, `track()` and `pointsOfPicture()`.
- `src/engine/call.js` (modify): `people()` carries `contact` and `session`; `about()` says `faces`; `bye` says `rejoin`; leaving hooks (`onLeaving`).
- `src/call-face.js` (modify): `points` attribute registers its video with `shown.js`.
- `src/protocol-names.js`, `src/protocol.js`, `src/provider.js` (modify): `patchwork:call-face-points`.
- `README.md` (modify): the subscription.
- Tests: `test/crop.test.js`, `test/keeper.test.js`, `test/shown.test.js`, `test/points.test.js`, `test/provider.test.js` (extend), `test/call.test.js` (extend).

**tldraw5/**
- `scripts/face-triangles.mjs` (new): generates `src/face-doodles/triangles.ts` from mediapipe's canonical face model.
- `src/face-doodles/triangles.ts` (generated, committed).
- `src/face-doodles/anchor.ts` (new): pure: points ↔ anchors.
- `src/face-doodles/pale.ts` (new): pure pixel fading + `paleSquare(source)` canvas wrapper.
- `src/face-doodles/live.ts` (new): tldraw atoms of live points and spots.
- `src/face-doodles/FaceDoodleShape.tsx`, `src/face-doodles/CallStillShape.tsx` (new): the shapes.
- `src/face-doodles/convert.ts` (new): pen stroke → doodle side effect, `faceUnder`.
- `src/face-doodles/leaving.ts` (new): `onLeft` → still, `reclaimable`, `orphans`.
- `src/call-faces.ts`, `src/CallFaces.tsx`, `src/tool.tsx` (modify).
- Tests beside each: `src/face-doodles/*.test.ts`.

---

### Task 1: Crop mapping (call)

**Files:**
- Create: `call/src/engine/crop.js`
- Test: `call/test/crop.test.js`

**Interfaces:**
- Produces:
  - `shownRect({videoWidth, videoHeight, box, position: [px, py]}) → {x, y, size}`: the square of the video, in video pixels, that a `box`×`box` circle shows with `object-fit: cover` and `object-position: px py` (fractions 0..1).
  - `toShown(point, {videoWidth, videoHeight, box, position, mirrored}) → {x, y}`: a landmark (`point.x`, `point.y` as fractions of the video) into 0..1 of the shown square; `mirrored` flips x (`x → 1 - x`).
  - `positionOf(objectPosition: string) → [px, py]`: parses computed `object-position` (`"37.5% 50%"`, `""` → `[0.5, 0.5]`).

- [ ] **Step 1: Write the failing tests**

```js
import { positionOf, shownRect, toShown } from "../src/engine/crop.js";

test("a wide video, centred, shows its middle square", () => {
  expect(shownRect({ videoWidth: 1280, videoHeight: 720, box: 100, position: [0.5, 0.5] }))
    .toEqual({ x: 280, y: 0, size: 720 });
});
test("object-position 0% shows the left edge", () => {
  expect(shownRect({ videoWidth: 1280, videoHeight: 720, box: 100, position: [0, 0.5] }).x).toBe(0);
});
test("a point in the middle of the shown square is 0.5, 0.5", () => {
  const p = toShown({ x: 0.5, y: 0.5 }, { videoWidth: 1280, videoHeight: 720, box: 100, position: [0.5, 0.5], mirrored: false });
  expect(p.x).toBeCloseTo(0.5); expect(p.y).toBeCloseTo(0.5);
});
test("mirrored flips across", () => {
  const p = toShown({ x: 0.25, y: 0.5 }, { videoWidth: 720, videoHeight: 720, box: 100, position: [0.5, 0.5], mirrored: true });
  expect(p.x).toBeCloseTo(0.75);
});
test("positionOf reads percentages, and empty is the middle", () => {
  expect(positionOf("37.5% 50%")).toEqual([0.375, 0.5]);
  expect(positionOf("")).toEqual([0.5, 0.5]);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd call && npx vitest run test/crop.test.js`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `crop.js`**

The arithmetic is the inverse of `centreOn` in `call/src/engine/face.js`. The shown square's offset is `(videoSide - size) * position` on each axis. `size` is the shorter side of the video.

- [ ] **Step 4: Run them to see them pass**

Run: `cd call && npx vitest run test/crop.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add call/src/engine/crop.js call/test/crop.test.js
git commit -m "call: map points into the face as it's shown"
```

---

### Task 2: People carry contact and session; `here` says which canvases; `bye` says rejoin (call)

**Files:**
- Modify: `call/src/engine/call.js` (`people()` ~line 1242, `about()`, `hangUp` ~line 829)
- Modify: `tldraw5/src/call-faces.ts` (`Person` type)
- Test: `call/test/call.test.js`, `call/test/canvas-faces.test.js`

**Interfaces:**
- Produces:
  - `call.people()` entries gain `contact: string | null` (the peer's or your contact url) and `session: string` (their per-join call id; yours is `state.call.id`).
  - `about()` (what `here` sends) gains `faces: string[]`: the room ids in `placing.shown()` with a count > 0.
  - `state.peers[id].faces: string[]`, from their `here`.
  - `bye` message gains `rejoin: boolean`. A new `onLeaving(fn)` hook (beside `onBye`) calls `fn({session, key, how})`, where `how` is `"hang-up" | "page" | "drop"`. It fires for a peer's bye (`"page"` if `rejoin`), for a peer dropped by `forgetGone` (`"drop"`), and for yourself at the start of `hangUp` before any track is stopped (`"hang-up"`, or `"page"` when `rejoin === true`).
  - tldraw5 `Person` gains `contact?: string | null; session?: string`. Optional, since an older call package won't send them.

- [ ] **Step 1: Write the failing tests** (in `call/test/canvas-faces.test.js` and `call/test/call.test.js`, using the fakes in `test/fake.js`)

- `people carry contact and session`: after a peer's `here` with `contact: "automerge:abc"`, `call.people()` has `{contact: "automerge:abc", session: <their from>}`. Your own entry has `session === call.get().id`.
- `here says the canvases you're showing`: with `holdFaces("automerge:doc")` held, the next sent `here` has `faces: ["automerge:doc"]`.
- `bye says whether it's the page going`: `hangUp({rejoin: true})` sends `{bye, rejoin: true}`, and `hangUp()` sends `rejoin: false`.
- `onLeaving hears how`: a peer's bye with `rejoin: true` gives `how: "page"`; a dropped peer gives `"drop"`; your own `hangUp()` gives `"hang-up"`, called while `trackOf("video")` is still live.

- [ ] **Step 2: Run them to see them fail**

Run: `cd call && npx vitest run test/call.test.js test/canvas-faces.test.js`
Expected: the four new tests FAIL.

- [ ] **Step 3: Implement**

Make the `call.js` changes named under Interfaces. Store `faces` from `here` with the other fields in `onHere`. Add the `Person` type fields in tldraw5.

- [ ] **Step 4: Run the call package's tests to see them pass**

Run: `cd call && npx vitest run`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add call/src/engine/call.js call/test tldraw5/src/call-faces.ts
git commit -m "call: who people are across a call, the canvases each shows, and how they left"
```

---

### Task 3: Who keeps a still (call)

**Files:**
- Create: `call/src/engine/keeper.js`
- Test: `call/test/keeper.test.js`

**Interfaces:**
- Consumes: Task 2's `how`, `faces`, `session`, `key`.
- Produces: `keeperOf({leaver: {session, key}, how, url, me: {session}, remaining: [{session, key, faces}]}) → "me" | null`. `remaining` includes you. It returns `"me"` when this screen keeps the still. `url` is the canvas's room id.

Rules, from the spec:
- `how === "hang-up"`: `"me"` iff `leaver.session === me.session`.
- `"page"` or `"drop"`: keep the entries of `remaining` other than the leaver whose `faces` include `url`. Return `"me"` iff the lowest `session` among them, by string order, is `me.session`.
- In every case, `null` if any entry of `remaining` other than the leaver has `key === leaver.key` (the same person in another tab).

- [ ] **Step 1: Write the failing tests**

```js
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
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd call && npx vitest run test/keeper.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement `keeper.js`**

- [ ] **Step 4: Run them to see them pass**

Run: `cd call && npx vitest run test/keeper.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add call/src/engine/keeper.js call/test/keeper.test.js
git commit -m "call: one screen keeps each leaving's face"
```

---

### Task 4: Faces shown, and their last frames (call)

**Files:**
- Create: `call/src/engine/shown.js`
- Modify: `call/src/call-face.js` (new attribute `points`, added to `ASKS`)
- Test: `call/test/shown.test.js`

**Interfaces:**
- Consumes: Task 1's `shownRect`, `positionOf`.
- Produces:
  - `show(session, video, {mirrored}) → release()`: registers a face video. call-face calls it when its element has the `points` attribute and it's showing a video. The last registration for a session wins.
  - `shownVideo(session) → {video, mirrored} | null`.
  - `lastFrame(session) → HTMLCanvasElement | null`: a 512×512 copy of the shown square, unmirrored. It's refreshed every 1000 ms while registered, and kept for 15 000 ms after release, so a drop or a page going still has a picture.
  - `frameNow(session) → HTMLCanvasElement | null`: the same copy, drawn now. Used for your own hang-up.
  - In call-face: `points` is set by tldraw5 on canvas faces only.

- [ ] **Step 1: Write the failing tests**

happy-dom has no real canvas, so stub `HTMLCanvasElement.prototype.getContext` to record `drawImage` calls.

- `frameNow draws the shown square into 512`: given a video with `videoWidth 1280, videoHeight 720`, `clientWidth 100`, and computed `object-position 50% 50%`, `drawImage` is called with source rect `280, 0, 720, 720` and destination `0, 0, 512, 512`.
- `a mirrored face is drawn unmirrored`: with `mirrored: true`, the stub sees no flip transform (`scale(-1, 1)` never called). The canvas face is shown unmirrored, so what's drawn is the video as it is.
- `last frame outlives release for 15s`: with fake timers, `lastFrame` is non-null 14 999 ms after `release()`, and null at 15 001 ms.
- `the last show wins`: two `show` calls for one session; `shownVideo` is the second's video. After releasing the second, it falls back to the first if that's still registered.

- [ ] **Step 2: Run them to see them fail**

Run: `cd call && npx vitest run test/shown.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement `shown.js`, and the `points` attribute in `call-face.js`**

call-face finds its `<video>` with `element.querySelector("video")` once Face has rendered, inside a Solid effect on `id()`. It passes the session (`call.people()` entry's `session` for that id) and `mirrored: asked().mirror`.

- [ ] **Step 4: Run the call package's tests to see them pass**

Run: `cd call && npx vitest run`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add call/src/engine/shown.js call/src/call-face.js call/test/shown.test.js
git commit -m "call: faces on a canvas, and the last picture of each"
```

---

### Task 5: Tracking points (call)

**Files:**
- Create: `call/src/engine/points.worker.js`, `call/src/engine/points.js`
- Test: `call/test/points.test.js`

**Interfaces:**
- Consumes: `shown.js` (Task 4), `crop.js` (Task 1), `loadModel` (`call/src/engine/landmarks.js`), `follow` (`call/src/engine/smooth.js`).
- Produces:
  - `track(wanted: () => string[], onPoints: (points: {[session]: {x, y}[] | null}) => void) → stop()`. Every 66 ms, for each wanted session that has a shown video, it sends `createImageBitmap(video)` to the worker (transferred). The worker answers with landmarks for that session. Each set is mapped through `toShown` with the video's current `positionOf(getComputedStyle(video).objectPosition)` and `clientWidth`, then smoothed per session with `follow`. `onPoints` is called with the whole map when anything changes. A session that has no face, or has stopped being wanted, maps to `null`. A worker is started on the first wanted session and terminated when none are left.
  - `pointsOfPicture(canvas: HTMLCanvasElement) → Promise<{x, y}[] | null>`: one IMAGE-mode look at a 512 square. The square is its own shown space, so the points come back as they are.
- Worker messages: in `{type: "model", bytes}`, `{type: "look", session, bitmap, time}`, `{type: "still", id, bitmap}`, `{type: "forget", session}`; out `{type: "points", session, landmarks | null}`, `{type: "still", id, landmarks | null}`, `{type: "problem", text}`. Like `effects.worker.js`, it's a classic worker that imports `vision_bundle.mjs` from `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14`. It keeps one `FaceLandmarker` (`runningMode: "VIDEO"`, `numFaces: 1`) per session, so each instance's timestamps rise, plus one in `"IMAGE"` mode for stills.

- [ ] **Step 1: Write the failing tests** (with a fake `Worker` class and a stubbed `createImageBitmap`)

- `asks only for wanted faces`: with two shown sessions and `wanted = ["a"]`, after 66 ms of fake time the worker has seen a `look` for `a` only.
- `points come back in the shown square`: when the worker answers with `[{x: 0.5, y: 0.5}, …478]` for a centred wide video, `onPoints` gets `a` points near `0.5, 0.5`.
- `no longer wanted is null, and forgotten`: removing `a` from `wanted` makes the next `onPoints` have `a: null`, and sends `{type: "forget", session: "a"}`.
- `the worker goes when nothing's wanted`: `terminate` is called once `wanted` is empty.

- [ ] **Step 2: Run them to see them fail**

Run: `cd call && npx vitest run test/points.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement `points.worker.js` and `points.js`**

`call/vite.config.js` already bundles workers made with `new URL(..., import.meta.url)`, as `effects.js` does. Use the same form.

- [ ] **Step 4: Run them to see them pass, then the whole package**

Run: `cd call && npx vitest run && pnpm build`
Expected: all PASS, and the build emits a `points.worker` asset.

- [ ] **Step 5: Commit**

```bash
git add call/src/engine/points.js call/src/engine/points.worker.js call/test/points.test.js
git commit -m "call: find the points of faces shown on a canvas"
```

---

### Task 6: The `patchwork:call-face-points` subscription (call)

**Files:**
- Modify: `call/src/protocol-names.js` (`CALL_FACE_POINTS = "patchwork:call-face-points"`), `call/src/protocol.js` (the doc comment), `call/src/provider.js` (`onSubscribe` case), `call/README.md`
- Test: `call/test/provider.test.js`

**Interfaces:**
- Consumes: `track`, `pointsOfPicture` (Task 5); `lastFrame`, `frameNow` (Task 4); `keeperOf` (Task 3); `onLeaving`, `people()`, `spots(url)` (Task 2 and existing).
- Produces, in the selector `{type: "patchwork:call-face-points", url, wanted: string[], onPoints, onLeft}`. The answer is `{tracking: true}`.
  - `onPoints({[session]: points | null})`: from `track(() => selector.wanted, onPoints)`.
  - `onLeft({key, session, contact, name, colour, avatar, spot, picture: Blob | null, points, leftAt})` is called when `keeperOf` says `"me"` for this `url`, and the leaver had a spot on `url` (`call.spots(url)[key]`).
    - `session` is the leaver's per-join call id (the spec's `leave`). `leftAt` is `Date.now()`.
    - `picture` comes from `frameNow(session)` for `"hang-up"`, else `lastFrame(session)`, as a PNG via `canvas.toBlob`. It's `null` with no frame.
    - `points` is `pointsOfPicture(canvas)`, or `null`.
    - `avatar` is their avatar url, or null.
  - A function in `wanted` is not allowed (it's data), but `onPoints`/`onLeft` must be functions, or the subscription is ignored (like `CALL_MEDIA`).

- [ ] **Step 1: Write the failing tests** (extend `test/provider.test.js`, with `points.js` and `shown.js` mocked via `vi.mock`)

- `face points are handed to onPoints`: the subscribe event's `onPoints` receives what the mocked `track` emits.
- `a hang-up gives onLeft to the leaver's own screen, with the frame now`: `onLeaving({how: "hang-up"})` for yourself, with a spot on `url`, leads to `onLeft` with `session === call.get().id` and a non-null `picture` (`frameNow` was called, `lastFrame` wasn't).
- `no spot on this canvas, no onLeft`.
- `not the keeper, no onLeft`.

- [ ] **Step 2: Run them to see them fail**

Run: `cd call && npx vitest run test/provider.test.js`
Expected: the new tests FAIL.

- [ ] **Step 3: Implement the provider case, and document it in `protocol.js` and the README's protocol section**

- [ ] **Step 4: Run the call package's tests and build to see them pass**

Run: `cd call && npx vitest run && pnpm build`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add call/src/protocol-names.js call/src/protocol.js call/src/provider.js call/README.md call/test/provider.test.js
git commit -m "call: patchwork:call-face-points, the points of faces and who left"
```

---

### Task 7: Face mesh anchors (tldraw5)

**Files:**
- Create: `tldraw5/scripts/face-triangles.mjs`, `tldraw5/src/face-doodles/triangles.ts` (generated), `tldraw5/src/face-doodles/anchor.ts`
- Test: `tldraw5/src/face-doodles/anchor.test.ts`

**Interfaces:**
- Produces:
  - `TRIANGLES: readonly (readonly [number, number, number])[]`, from `canonical_face_model.obj` in mediapipe at tag `v0.10.14` (`https://raw.githubusercontent.com/google-ai-edge/mediapipe/v0.10.14/mediapipe/modules/face_geometry/data/canonical_face_model.obj`). Its `f a/a b/b c/c` lines are 1-indexed, so subtract 1. The script prints the count, and the generated file's header comment records the source URL and the count.
  - `type Pt = {x: number; y: number}`. `type Anchor = [number, number, number]`: `[t, a, b]` puts the point at `a·P0 + b·P1 + (1−a−b)·P2` of `TRIANGLES[t]`, and `[-1, u, v]` puts it at `u, v` in the head frame (units of face width).
  - `headFrame(points: Pt[]) → {origin: Pt; across: Pt; down: Pt; width: number}`.
  - `anchorOf(p: Pt, points: Pt[]) → Anchor`. If `p` is in one or more triangles, pick the first containing triangle in `TRIANGLES` order. Otherwise use the head frame.
  - `placeAnchor(anchor: Anchor, points: Pt[]) → Pt`.
  - `DOODLE_VERSION = 1`.

- [ ] **Step 1: Generate the triangles**

Run: `cd tldraw5 && node scripts/face-triangles.mjs`
Expected: it prints the triangle count and writes `src/face-doodles/triangles.ts`.

- [ ] **Step 2: Write the failing tests**

Use a mesh fixture: the canonical model's own vertex x/y. The script also writes `src/face-doodles/canonical.test-fixture.ts`, with `CANONICAL: Pt[]` normalized to 0..1.

- `every triangle's corners are face points`: every index is in `0..467`, and every index 0..467 appears at least once.
- `a point on the face comes back where it was`: for 50 points inside the mesh, `placeAnchor(anchorOf(p, M), M)` is within 1e-9 of `p`.
- `it bends with the face`: move vertex `13` (the upper lip) down by 0.02. The anchor of a point inside a triangle that uses vertex 13 moves down by more than 0 and less than 0.02.
- `off the face, it moves as one with the head`: for a point above the forehead (`y < min y − 0.05`), apply translate(0.1, 0), scale ×2 about the origin, and rotate 0.3 rad to every mesh point. The placed point is the same transform of `p`, within 1e-9.
- `a head anchor is [-1, u, v]`.

- [ ] **Step 3: Run them to see them fail**

Run: `cd tldraw5 && npx vitest run src/face-doodles/anchor.test.ts`
Expected: FAIL.

- [ ] **Step 4: Implement `anchor.ts`**

Use barycentric weights by the standard area method. A point counts as inside when every weight is at least −1e-9.

- [ ] **Step 5: Run them to see them pass**

Run: `cd tldraw5 && npx vitest run src/face-doodles/anchor.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tldraw5/scripts/face-triangles.mjs tldraw5/src/face-doodles/triangles.ts tldraw5/src/face-doodles/canonical.test-fixture.ts tldraw5/src/face-doodles/anchor.ts tldraw5/src/face-doodles/anchor.test.ts
git commit -m "tldraw5: points kept against the face mesh and the head"
```

---

### Task 8: The `face-doodle` and `call-still` shapes, and live points (tldraw5)

**Files:**
- Create: `tldraw5/src/face-doodles/live.ts`, `tldraw5/src/face-doodles/FaceDoodleShape.tsx`, `tldraw5/src/face-doodles/CallStillShape.tsx`
- Modify: `tldraw5/src/tool.tsx` (`customShapeUtils`)
- Test: `tldraw5/src/face-doodles/shapes.test.ts`

**Interfaces:**
- Consumes: Task 7's `Anchor`, `placeAnchor`, `DOODLE_VERSION`.
- Produces:
  - `live.ts`:
    - `livePoints = atom<Record<string, Pt[] | null>>("livePoints", {})` and `liveSpots = atom<Record<string, Spot>>("liveSpots", {})`, both keyed by session. `atom` comes from `@tldraw/state`.
    - `setLive(points, spots)` writes them.
  - `face-doodle` props: `{version: number; face: string; anchors: number[][]; color: TLDefaultColorStyle; size: TLDefaultSizeStyle}`.
    - `face` is the live face's session, and `""` once the doodle is on a still (its `parentId` is then the still).
    - `anchors` are Task 7's `Anchor`s.
    - The shape's `x, y` are always 0, with rotation 0.
  - `doodlePoints(shape, editor) → Pt[] | null`, in the shape's parent space.
    - Live: each anchor is placed with `livePoints[face]`, then scaled into `liveSpots[face]` (`spot.x + p.x·size`, `spot.y + p.y·size`).
    - On a still: placed with the still's `points`, scaled by the still's `size`.
    - `null` when the points are missing, in which case it renders nothing.
  - `FaceDoodleShapeUtil`:
    - `getGeometry` is a `Polyline2d` of `doodlePoints`, or a zero-size `Rectangle2d` when null. It reads the atoms, so it recomputes when they change.
    - It renders an SVG path in tldraw's stroke width for `size` and colour for `color`.
    - `canResize: false`.
  - `call-still` props: `{size: number; assetId: TLAssetId | null; name: string; colour: string; contact: string; leave: string; leftAt: number; points: number[][] | null}`. `points` are flat `[x, y]` pairs in 0..1.
  - `CallStillShapeUtil`:
    - Draws a circle, the image or else the initial on the paled colour, and a 2px border in the colour at 50% opacity.
    - `onResize` keeps it square (`size = max(w, h)`).
    - `onBeforeDelete` deletes its child doodles. Children are reached through `editor.getSortedChildIdsForParent`.

- [ ] **Step 1: Write the failing tests** (with a headless `Editor` built with `createTLStore({shapeUtils})`, as tldraw's own tests do)

- `geometry follows live points`: create a live doodle on session `s`. With `livePoints.s` set to mesh M and `liveSpots.s = {x: 0, y: 0, size: 100}`, note the bounds. Then translate every point of M by +0.1 in x. The bounds' `minX` moves by 10 (±1e-6).
- `no points, no doodle drawn`: `livePoints.s = null` gives a geometry of zero width.
- `on a still it uses the still's points and size`: resizing the still from 100 to 200 doubles the doodle's bounds' width.
- `a still stays square`: resizing to `w: 300, h: 100` gives `size: 300`.
- `deleting a still deletes its doodles`.

- [ ] **Step 2: Run them to see them fail**

Run: `cd tldraw5 && npx vitest run src/face-doodles/shapes.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the shapes, and register both in `customShapeUtils` in `tool.tsx`**

Declare both shape types in `TLGlobalShapePropsMap`, as `PatchworkDocShape.tsx` does.

- [ ] **Step 4: Run them to see them pass, then the whole package**

Run: `cd tldraw5 && npx vitest run`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add tldraw5/src/face-doodles tldraw5/src/tool.tsx
git commit -m "tldraw5: face-doodle and call-still shapes"
```

---

### Task 9: Live faces under the shapes (tldraw5)

**Files:**
- Modify: `tldraw5/src/tool.tsx` (move `CallFacesLayer` from `InFrontOfTheCanvas` to `OnTheCanvas`; keep the ring and the "Put … on the canvas" button in `InFrontOfTheCanvas` as a separate `CallFacesChrome` component)
- Modify: `tldraw5/src/CallFaces.tsx`, `tldraw5/src/main.css`

**Interfaces:**
- Produces:
  - `CallFacesLayer` renders faces in page coordinates (`left: spot.x, top: spot.y, width/height: spot.size`), since `OnTheCanvas` is inside the camera's transform. `onScreen(spot, camera)` is no longer used for faces.
  - Drag deltas are still divided by zoom.
  - `size` passed to `call-face` is `spot.size × zoom`, rounded, for video quality.
  - Faces get `pointer-events: all`.
  - `CallFacesChrome` (ring, put button) stays screen-space in `InFrontOfTheCanvas`.
  - Both share one `patchwork:call-faces` subscription through a small React context in `CallFaces.tsx`.

- [ ] **Step 1: Make the move**

Make the changes under Interfaces. In `CallFaces.tsx`, add the attribute `points: ""` to the `call-face` element, so Task 4's registry sees canvas faces.

- [ ] **Step 2: Run the existing tests and the build**

Run: `cd tldraw5 && npx vitest run && pnpm build`
Expected: all PASS, and the build succeeds.

- [ ] **Step 3: Check it by hand on astrobleme**

Join a call on a canvas. Each face sits under a rectangle drawn over it, and the rectangle draws on top. Dragging a face, the resize corner, ×, and the arrow keys still work. Panning and zooming keep the face fixed to the page.

- [ ] **Step 4: Commit**

```bash
git add tldraw5/src/tool.tsx tldraw5/src/CallFaces.tsx tldraw5/src/main.css
git commit -m "tldraw5: the call's faces under the shapes"
```

---

### Task 10: Pen strokes become doodles; wiring the points (tldraw5)

**Files:**
- Create: `tldraw5/src/face-doodles/convert.ts`
- Modify: `tldraw5/src/CallFaces.tsx` (hold `patchwork:call-face-points`, feed `setLive`)
- Test: `tldraw5/src/face-doodles/convert.test.ts`

**Interfaces:**
- Consumes: `livePoints`, `liveSpots`, `setLive` (Task 8); `anchorOf`, `DOODLE_VERSION` (Task 7); `Person.session` (Task 2).
- Produces:
  - `faceUnder(p: Pt, live: Record<string, Spot>, stills: {id: TLShapeId; x: number; y: number; size: number}[]) → {kind: "live"; session: string} | {kind: "still"; id: TLShapeId} | null`. It looks for a hit inside the circle (distance from the centre ≤ size/2), checking stills first, topmost first.
  - `registerDoodling(editor: Editor) → () => void`. It adds an after-change side effect on `draw` shapes, run when `props.isComplete` goes false → true:
    - It takes the stroke's page points from `editor.getShapeGeometry(shape).vertices`, through `editor.getShapePageTransform(shape)`.
    - It uses `faceUnder` on the first point.
    - It needs that face's points: live from `livePoints`, a still from its `points`. If they're missing, it does nothing.
    - It maps each page point into that face's 0..1 square, then `anchorOf`.
    - It deletes the draw shape and creates a `face-doodle` with the draw shape's `color` and `size`, parented to the page (live) or the still. This happens in the same side effect, so it's one undo step.
  - `wantedSessions(doodles, toolId, people) → string[]`: every person's session while `toolId === "draw"`. Otherwise, the sessions that live doodles have as `face`.
  - `CallFaces` subscribes to `{type: "patchwork:call-face-points", url: docUrl, wanted, onPoints, onLeft}` and resubscribes when `wanted` changes. `onPoints` calls `setLive(points, spotsBySession)`. `spotsBySession` maps `state.spots` from person key to session through `state.people`. `onLeft` goes to Task 11's `keepFace`.

- [ ] **Step 1: Write the failing tests**

- `faceUnder finds a live face by its circle`: a spot `{x: 0, y: 0, size: 100}`. `(50, 50)` hits it, and `(2, 2)`, in the square's corner but outside the circle, doesn't.
- `faceUnder prefers a still over a live face beneath it`.
- `a stroke starting on a face becomes its doodle`: in a headless editor with live points M for session `s`, create and complete a draw shape starting at the spot's centre. There's then one `face-doodle` with `face: "s"`, `version: 1`, and anchors as long as the stroke's vertices, and no draw shape.
- `no points: stays a draw shape`: the same with `livePoints.s = null`. The draw shape remains and nothing throws.
- `a stroke starting off any face stays a draw shape`.
- `one undo takes the stroke away`: after the conversion, `editor.undo()` leaves neither shape.
- `wantedSessions`: with the pen out, every person's session; otherwise only the faces of live doodles.

- [ ] **Step 2: Run them to see them fail**

Run: `cd tldraw5 && npx vitest run src/face-doodles/convert.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `convert.ts`**

Call `registerDoodling(editor)` in `tool.tsx`'s `onMount`, next to `registerExternalAssetHandler`, and wire `CallFaces` as described under Interfaces.

- [ ] **Step 4: Run them to see them pass, then the whole package**

Run: `cd tldraw5 && npx vitest run && pnpm build`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add tldraw5/src/face-doodles/convert.ts tldraw5/src/face-doodles/convert.test.ts tldraw5/src/CallFaces.tsx tldraw5/src/tool.tsx
git commit -m "tldraw5: draw on a face and it sticks"
```

---

### Task 11: Stills, coming back, and orphans (tldraw5)

**Files:**
- Create: `tldraw5/src/face-doodles/pale.ts`, `tldraw5/src/face-doodles/leaving.ts`
- Modify: `tldraw5/src/CallFaces.tsx` (the auto-place effect reclaims; the orphan sweep)
- Test: `tldraw5/src/face-doodles/pale.test.ts`, `tldraw5/src/face-doodles/leaving.test.ts`

**Interfaces:**
- Consumes: Task 6's `onLeft` payload; Task 8's shapes; `UnixFileEntry`, `repo.create2`, `automergeUrlToServiceWorkerUrl` (as in `tool.tsx`'s asset handler).
- Produces:
  - `paleData(data: Uint8ClampedArray) → Uint8ClampedArray`, in place. For each pixel, with `g = 0.299r + 0.587g + 0.114b`, set `r = g = b = round(g + (255 − g) × 0.55)`. Alpha is kept.
  - `paleSquare(source: CanvasImageSource) → Promise<Blob>`: draws `source` into a 512×512 canvas, runs `paleData` on it, and gives back a `image/png` Blob.
  - `keepFace(editor, repo, left) → Promise<void>`:
    - It pales `left.picture`, or fetches and pales `left.avatar`. If that fails (CORS), it saves no image.
    - It saves the image as a `UnixFileEntry` named `"<name> left <date>.png"`, then creates the asset.
    - It creates or updates the shape `createShapeId("call-still:" + left.session)`. The shape sits at `left.spot` and carries `left`'s `name`, `colour`, `contact`, `leave` (= `left.session`), `leftAt` and `points`.
    - It reparents every `face-doodle` with `face === left.session` onto the still and sets their `face` to `""`.
  - `reclaimable(stills, contact, now) → still | null`: the newest still with `contact === contact` and `−10 000 ≤ now − leftAt ≤ 10 000`. The negative side allows clock skew.
  - `reclaim(editor, still, session) → Spot`: moves the still's doodles back to the page with `face: session`, deletes the still, and returns `{x, y, size}` of the still.
    - In `CallFaces`'s auto-place, before `rowAround`, if `me.contact` and `reclaimable(...)` finds a still, place your face at `reclaim(...)` instead.
  - `orphans(doodles, people, firstMissing: Map<string, number>, now) → TLShapeId[]`: live doodles whose `face` session hasn't been among `people` for over 15 000 ms. `firstMissing` is updated in place.
    - `CallFaces` sweeps every 5 s while `state.here` and deletes what `orphans` returns.

- [ ] **Step 1: Write the failing tests**

- `paleData greys and lifts`: `[255, 0, 0, 255]` gives `g = 76.245`, which becomes `[175, 175, 175, 255]`. `[0, 0, 0, 128]` becomes `[140, 140, 140, 128]`.
- `keepFace makes one still at the spot, with the face's doodles on it`: in a headless editor with a fake repo, two live doodles on session `s` and one on `t`. After `keepFace` with `session: "s"` and `spot {x: 10, y: 20, size: 100}`, there's a still `call-still:s` at (10, 20), size 100, with the two `s` doodles as children with `face: ""`. The `t` doodle is untouched.
- `keepFace twice for one leaving is one still`.
- `a leaving with no picture makes a still with no image`: `picture: null, avatar: null` gives `assetId: null`, and nothing throws.
- `reclaims across a small clock skew`: `leftAt: 1000, now: 7000` reclaims, `now: 12 001` doesn't, and `now: −2000` (3 s behind) does.
- `reclaim puts the doodles back on the live face and the still goes`.
- `no contact, nothing to reclaim`.
- `orphans after 15 s, not before`, and `a face back in the call is no orphan`.

- [ ] **Step 2: Run them to see them fail**

Run: `cd tldraw5 && npx vitest run src/face-doodles/pale.test.ts src/face-doodles/leaving.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `pale.ts`, `leaving.ts`, and the `CallFaces` changes**

- [ ] **Step 4: Run them to see them pass, then the whole package**

Run: `cd tldraw5 && npx vitest run && pnpm build`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add tldraw5/src/face-doodles/pale.ts tldraw5/src/face-doodles/leaving.ts tldraw5/src/face-doodles/*.test.ts tldraw5/src/CallFaces.tsx
git commit -m "tldraw5: faces stay as faded stills, and a quick return takes them back"
```

---

### Task 12: Check it all together (both)

**Files:**
- Modify: `tldraw5/README.md` (if it describes call faces: the new shapes and that faces sit under shapes)

- [ ] **Step 1: Run everything**

Run, from the repo root: `node scripts/lint-standalone.mjs && (cd call && npx vitest run && pnpm build) && (cd tldraw5 && npx vitest run && pnpm build)`
Expected: the lint passes, and every test and build passes.

- [ ] **Step 2: Check by hand on astrobleme, two people in separate browsers, on one canvas**

- With the pen, a stroke across B's mouth follows B as they move. It stretches when B opens their mouth.
- A hat drawn above B's head moves and tilts with it, without bending.
- A selects a doodle by clicking where it is now. Eraser and undo work.
- B hangs up. A faded still appears where B's face was, with the doodles on it. The still's file opens on its own.
- B rejoins within 10 s: their live face is back in the same spot with the doodles, and the still is gone.
- B leaves, and rejoins after 30 s: the still stays, and B's live face is placed fresh with no doodles.
- B reloads: the still appears, then is taken back as B returns.
- B's camera is off when they hang up: the still is their avatar, faded.

- [ ] **Step 3: Commit any README change**

```bash
git add tldraw5/README.md
git commit -m "tldraw5: readme for face doodles and stills"
```
