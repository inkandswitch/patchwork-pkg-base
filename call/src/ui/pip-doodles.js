// a face's doodles in the picture in picture window: an svg over its tile,
// each doodle a path placed where the face is in the tile's video (its
// points, from the tracker, in equal units of the video), redrawn as they
// move. the doodles are read afresh each time, as the canvases change them.
// the tile's video is shown to the tracker too (pip-videos.js), so it's
// looked at there while the window's open, the tab maybe hidden behind it
import { createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { positionOf } from "../engine/crop.js";
import { doodlesOf } from "../engine/doodles.js";
import { showInPip } from "../engine/pip-videos.js";
import { doodlePath } from "./doodle-paths.js";

const SVG = "http://www.w3.org/2000/svg";

/**
 * the doodles of `props.session` over the face in the tile it's put in:
 * `props.points` where that face is now (or null: none drawn), and
 * `props.mirrored` whether its video's shown mirrored. (session and points
 * given as functions are read as they change, as solid's html has them)
 */
export function PipDoodles(props) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "patchwork-call-pip-doodles");
  svg.setAttribute("aria-hidden", "true");
  // the face's video, while it's in the tile: it's only there with a stream
  const [video, setVideo] = createSignal(null);
  const points = createMemo(() => props.points);
  const view = () => svg.ownerDocument.defaultView ?? window;

  onMount(() => {
    const face = svg.parentElement?.querySelector(".patchwork-call-face");
    if (!face) return;
    const find = () => setVideo(face.querySelector("video"));
    find();
    const watching = new (view().MutationObserver)(find);
    watching.observe(face, { childList: true });
    onCleanup(() => watching.disconnect());
  });

  createEffect(() => {
    const session = props.session;
    const shown = video();
    if (session && shown) onCleanup(showInPip(session, shown));
  });

  createEffect(() => {
    const session = props.session;
    const shown = video();
    const found = points();
    const paths = [];
    if (session && shown && found && sized(shown)) {
      const at = {
        videoWidth: shown.videoWidth,
        videoHeight: shown.videoHeight,
        boxWidth: shown.clientWidth,
        boxHeight: shown.clientHeight,
        position: positionOf(view().getComputedStyle(shown).objectPosition),
        mirrored: props.mirrored,
      };
      // (the video's inside the face's border: the svg's over all of it)
      const inside = shown.getBoundingClientRect();
      const over = svg.getBoundingClientRect();
      const offset = `translate(${inside.left - over.left} ${inside.top - over.top})`;
      for (const doodle of doodlesOf(session)) {
        const drawn = doodlePath(doodle, found, at);
        if (!drawn) continue;
        const path = svg.ownerDocument.createElementNS(SVG, "path");
        path.setAttribute("d", drawn.d);
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", drawn.color);
        path.setAttribute("stroke-width", String(drawn.width));
        path.setAttribute("stroke-linecap", "round");
        path.setAttribute("stroke-linejoin", "round");
        path.setAttribute("transform", offset);
        paths.push(path);
      }
    }
    svg.replaceChildren(...paths);
  });

  return svg;
}

// it has a picture, and a box to show it in
const sized = (video) => video.videoWidth > 0 && video.videoHeight > 0 && video.clientWidth > 0 && video.clientHeight > 0;
