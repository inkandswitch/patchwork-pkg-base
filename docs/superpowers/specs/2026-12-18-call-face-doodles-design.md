# call face doodles, and faces that stay

In a tldraw canvas with a call on it, you can draw on someone's face, and
the drawing sticks to the face: it follows them as they move and tilt, and
bends with the face (a moustache stretches when the mouth opens). When
someone leaves the call, their face stays on the canvas where it was, as a
faded still of the last picture of them, with the drawings still on it.

## why

A canvas is where a group thinks together, and the faces of the call are
already on it (tldraw5's call faces). Drawing on each other is play: it
makes being in the canvas together feel like being in a room together.
And a canvas that remembers who was there, and where they sat, carries
something of the call after it's over: who was at this meeting, what got
drawn on whom.

## goals

- Draw on a live face in the canvas with tldraw's own pen. The stroke
  sticks to that face: it moves, scales, turns and bends with it.
- Drawings are real tldraw shapes: anyone on the canvas sees them, and they
  can be selected, erased and undone like any other shape.
- When someone leaves the call, their face stays where it was, at its size,
  as a still of the last picture of them, desaturated and paled. The still
  is a real file, saved the way a pasted image is.
- The drawings on their face stay on the still, bent as the face was in
  that picture.
- If they come back within a few seconds (a reload, a slip of the
  hang-up button, a blip in the wifi), their live face takes the still's
  place: same spot, same size, and its drawings back on the live face. The
  still goes.
- If they join a call on this canvas again later, their live face is
  placed fresh, next to it, as faces are placed today, with nothing drawn
  on it. The still stays, as a memory, with its drawings. A canvas collects
  a trail of the calls held on it.

## non-goals

- Drawings anywhere but the tldraw canvas: not on floating faces, the
  sidebar, picture in picture, or anyone's sent video.
- Drawing on faces in other tools.
- Following more than one face per video.

## anti-goals

- Writing to the canvas doc every frame. What moves with the face is
  worked out on each screen from live face points; the doc holds only
  where each point sits on the face.
- Two stills for one leaving.
- A trail of stills from reloads. A reload comes back within seconds,
  and takes its face back.
- The canvas knowing about the call package's insides. As today, tldraw5
  only talks to the call through the provider (subscriptions and
  `patchwork:call` events), and with no call package installed it shows
  nothing and breaks nothing. Faces already left as stills stay visible
  without one: they're ordinary shapes with an image.

## constraints

- Repo rules (CLAUDE.md): `call` and `tldraw5` are separate packages. No
  importing across them; they meet at runtime through the provider.
- Face points come from mediapipe's face landmarker (478 points), the
  model `call/src/engine/landmarks.js` already downloads, checks and keeps
  in indexeddb for effects.
- A face in the canvas is a circle cropped from the video with
  `object-fit: cover`, centred on the face (`object-position`, from
  `face.js`, eased over 400ms by a CSS transition: `call/src/ui/styles.css`).
  In the canvas everyone, you included, is shown unmirrored (`no-mirror`).
  Points have to be mapped through that same crop, as it is that frame,
  or drawings slide around the face as the crop glides.
- Where live faces sit is the call's (its layout doc, `engine/layout.js`),
  made per call and closed when the call ends. Anything that outlasts the
  call has to be in the canvas doc.
- Images in the canvas are saved as `UnixFileEntry` docs made with
  `repo.create2` and shown by service-worker url
  (`tldraw5/src/tool.tsx`, its external asset handler). Stills use the same.
- Leaving today: hanging up sends `bye` (`hangUp` in `engine/call.js`);
  a page going away (reload, closed tab) hangs up with `rejoin: true` and
  also sends `bye`; someone not heard from for `GONE_AFTER` (12s) is
  dropped. A reload rejoins (rejoin.js), usually within seconds.
- Who someone is: the call's person key (`call.personKey`) is their contact
  url when it's known, else their id in the call. Only a contact url
  lasts across a rejoin.

## approaches

1. **Drawings are a tldraw shape; live faces are drawn under the shapes.**
   *(chosen)* A pen stroke that ends on a face becomes a face doodle shape,
   whose points are stored relative to the face. How it looks each frame
   comes from live face points the call package provides. The faces move
   out of tldraw's in-front layer, so shapes can be drawn over them. A face
   that's left becomes a tldraw shape too (the still), and its doodles move
   onto it.
2. **Drawings live in the faces layer.** Faces stay in front; a special
   face pen draws into an overlay over each face. Less tldraw plumbing, but
   drawings aren't shapes: selecting, erasing, undo and saving would all be
   built again.
3. **Live faces become tldraw shapes, drawings their children.** Ruled out:
   where faces sit already lives in the call's layout doc, so it would be in
   two places.

Approach 1 also falls out of "faces stay": a still has to be in the canvas
doc, which makes it a shape, and doodles on a shape are just more shapes.
Chosen in conversation, on those grounds.

## the design

### face points (call package)

A new in-window subscription (the `patchwork:call-media` pattern: a
function in the selector, since this is per-frame data):

```
patchwork:call-face-points {url, onPoints}
  onPoints({[person key]: points | null}) as they change, for the people
  placed on the canvas of `url`
```

`points` are the 478 landmarks of that person's face as it's shown on the
canvas: in the face circle's own space (0..1 across its square), already
through the crop and the unmirroring, so the canvas only has to scale them
into the face's spot. `null` when no face is found (turned away, camera
off).

Which faces to track is said in the selector: `wanted`, the keys of the
faces that have doodles, or every placed face while the pen tool is out.
tldraw5 subscribes again when that changes. *(my call: the call shouldn't
guess at tldraw's tools.)*

The call finds them in the videos it already shows (viewer side): each
screen tracks the faces it's showing, so the points match the frames on
that screen, nothing new goes over the call, and it doesn't matter what
browser the person on the other end has. It only tracks a face while
something wants it: that face has doodles, or the pen tool is out. *(my
call: keeps the CPU down; a big call with nobody drawing costs nothing.)*

Smoothing: the effects pipeline's `smooth.js` (`follow`) already eases
landmarks; the same goes here.

### leaving (call package)

A second callback on the same subscription, or its own *(builder's call)*:

```
onLeft({key, contact, leave, name, colour, avatar, spot, picture, points})
  someone placed on the canvas of `url` has left the call, and this screen
  is the one to keep their face
```

`picture` is the last frame of their face as it was shown (the circle's
square, unmirrored, 512px across: *my call*), or null if their camera was
off; `points` are the landmarks found in that picture (one look at the
still), or null. `leave` names this leaving: the leaver's id in the call,
which is new each time they join (the builder confirms it is, or makes
one that is).

Every leaving makes a still, straight away. Who keeps it, so there's one:

- **They hang up:** their own screen keeps it, from their own camera,
  before the tracks are stopped. It's the sharpest picture.
- **They drop, or their page goes** (a reload, a closed tab: a page going
  can't be trusted to save anything): of those still in the call and
  showing this canvas, the one with the lowest call id keeps it, from the
  last frame they showed. Every screen holds a small copy of the last frame
  of each placed face, refreshed every second or so *(my call: cheap, and
  needs no tracking)*. `bye` says whether it's the page going
  (`rejoin: true`), so the others know it's theirs to keep.
- **Nobody's left on the canvas to keep it:** there's no still. *(Accepted
  limit.)*

Screens can briefly disagree about who's lowest, so the still's shape id
comes from `leave` (`shape:call-still:<leave>`): two screens writing it
write the same shape, and there's one still. At worst a second image file
is saved and nothing points at it. *(my call.)*

### still faces (tldraw5)

A new shape, `call-still`:

- props: the still's image (asset, saved as a `UnixFileEntry` like a
  pasted image), its size, the person (contact url if there is one, name,
  colour), when they left, and the points of the face in the picture (for
  its doodles).
- drawn as a circle with the person's colour as a pale border, like the
  live face.
- the picture is desaturated and paled before it's saved, so the file
  looks the same everywhere. *(my call on the look: fully grey, lifted
  towards white so it reads as "not here"; tuned by eye.)*
- with the camera off, their avatar, or their initial, faded the same way.
- an ordinary shape: move, resize (kept square: *my call*, or its doodles
  would skew), delete. Deleting it deletes its doodles. Anyone on the
  canvas can do any of it, as with any shape.

On `onLeft`, tldraw5 saves the picture, makes the `call-still` shape at
the face's spot, and moves that face's doodles onto it (children of the
still: they move and scale with it for free, and are drawn with the
still's points, which don't change).

### coming back quickly

Someone who joins the call on this canvas within 10 seconds of leaving it
*(my call on the number: a reload fits; tuned by feel)*, with the same
contact url as a still made in that time, takes it back: their live face
is placed at the still's spot and size, the still's doodles move back onto
the live face (they're kept relative to the face, so they bend with it
again), and the still is deleted. Whoever places their face does it (each
of you places your own, as today), so it's the returner's screen.

Without a contact url there's nothing to know them by, and they're placed
fresh. *(Accepted limit.)*

`patchwork:call-faces` needs to carry each person's contact url (or null)
for this; it doesn't today.

### doodles (tldraw5)

A new shape, `face-doodle`:

- a stroke (or strokes) whose every point is stored relative to a face.
  Inside the face, a point is kept by the mesh triangle it falls in and
  where in that triangle (barycentric weights), so it bends as the face
  does. Outside the face (a hat above the head), it's kept relative to the
  head as a whole (position, size, tilt: as `ears.js` works out from the
  eyes and the face's width), so it moves as one piece with the head.
- which face: the live face it was drawn on (its person key in this
  call), then the `call-still` it's moved onto. A doodle belongs to a
  face, not to a person: it doesn't follow them to a later call.
- colour, size, dash etc. from tldraw's pen style.
- drawn each frame from the face's current points and its spot on the
  canvas. On a still, the points never change.

How a point is kept *(my calls: this format is saved in shared docs, so
it's fixed here)*: the mesh is mediapipe's standard 468-point face
tessellation (the iris points are left out). Each point of a stroke is
kept on its own: by triangle and weights if it falls in the mesh, else
against the head frame (the midpoint of the outer eye corners, the face's
width, the tilt of the eye line). A stroke crossing the edge of the face
just has some of each. The shape's props carry a format version.

Making one: tldraw's own pen, unchanged. When a draw stroke is finished
and starts on a live face (or a still), it becomes a `face-doodle` of
that face, in the same undo step. If no face is found in that face's
video at that moment (tracking warming up, turned away), it stays an
ordinary draw shape. Strokes that start elsewhere stay ordinary draw
shapes. Anyone on the canvas can draw on anyone's face, and edit or erase
any doodle.

While the face can't be found (turned away, camera off), its doodles hide.

If someone leaves and nobody keeps a still, their doodles are deleted with
the live face. *(My call: a drawing floating where a face used to be means
nothing.)*

### faces under shapes (tldraw5)

The live faces (`CallFacesLayer`) move from tldraw's `InFrontOfTheCanvas`
to a layer under the shapes, so doodles (and anything else) are drawn over
them. Dragging, resizing, the × and the keyboard on a face keep working:
the builder picks the tldraw slot and how pointer events reach the faces
through the shapes layer.

## what's left to the builder

- The tldraw slot for live faces, and how pointer events get to them.
- Whether face doodles get their bounds from live points (so selection
  and culling follow the face) and how, in tldraw's reactive geometry.
- How faces are tracked on the viewer side: one landmarker per face in
  VIDEO mode, or one in IMAGE mode shared between them; how often.
- The exact numbers: how often points are said, the faded look.
- Whether `onLeft` is a callback on `patchwork:call-face-points` or its own
  subscription.

## what's tested

Pure parts with vitest: mapping points through the crop (object-fit cover,
object-position, unmirrored); storing a point against the mesh and putting
it back (bent by a moved mesh, rigid outside it); who keeps a still (hang
up, drop, page going, the lowest id, the same id from two screens);
taking a still back (within and past the window, no contact url); the
faded image (pixels in, pixels out). The tracking and drawing in a browser
are checked by hand, with two people in separate browsers (presence needs
separate browsers).
