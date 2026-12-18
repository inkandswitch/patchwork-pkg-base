// one person's face in your call, for anywhere: lattice puts one on each
// cursor. who it's of is said on its element, as attributes: `peer` (their
// tab, as presence knows it) and/or `contact` (who they are), or `person`
// (their id in the call, or "me": yourself), `size` (px), `no-title` to
// leave their name off it (a cursor says it already), and `no-mirror` to show
// you as everyone else sees you (in a canvas, where you're one of them), not
// as a mirror shows you. nobody in your call by those, and it's nothing
import { createEffect, createRoot, createSignal, onCleanup, Show } from "solid-js";
import { render } from "solid-js/web";
import html from "solid-js/html";
import { call } from "./engine/call.js";
import { show } from "./engine/shown.js";
import { Face } from "./ui/ui.js";
import "./ui/styles.css";

const ASKS = ["peer", "contact", "person", "size", "no-title", "no-mirror", "points"];

export function CallFace(element) {
  const read = () => ({
    peer: element.getAttribute("peer") ?? "",
    contact: element.getAttribute("contact") ?? "",
    person: element.getAttribute("person") ?? "",
    size: Number(element.getAttribute("size")) || undefined,
    title: !element.hasAttribute("no-title"),
    mirror: !element.hasAttribute("no-mirror"),
    points: element.hasAttribute("points"),
  });
  const [asked, setAsked] = createSignal(read());
  const watching = new MutationObserver(() => setAsked(read()));
  watching.observe(element, { attributes: true, attributeFilter: ASKS });

  const id = () => {
    if (!call.get()) return null;
    const { peer, contact, person } = asked();
    // you, or someone by their id in the call
    if (person === "me") return "me";
    if (person && call.peers().some((other) => other.id === person)) return person;
    const found = call.find({ peer, contact })?.id;
    if (found) return found;
    // (someone else in another tab is found first)
    return contact && contact === call.me()?.contact ? "me" : null;
  };
  // on a canvas (`points`), say which video shows them, so its picture can be
  // kept and its points found. whoever it is, by their join: a new join is a
  // new session
  const session = () => {
    const them = id();
    if (!them) return null;
    return call.people().find((person) => person.id === them)?.session ?? null;
  };
  const stopShowing = createRoot((disposeRoot) => {
    createEffect(() => {
      const { points, mirror } = asked();
      if (!points) return;
      const mine = session();
      if (!mine) return;
      // Face puts its video in only while there's a stream, so watch for it
      // coming and going. the last frame outlives the camera going off
      // (shown.js keeps it after release)
      let release;
      let shownVideo;
      const look = () => {
        const video = element.querySelector("video");
        if (video === shownVideo) return;
        release?.();
        // only yours is shown as a mirror shows you (styles.css: [data-mine]);
        // anyone else's is as it comes, whatever no-mirror says
        release = video ? show(mine, video, { mirrored: mirror && id() === "me" }) : undefined;
        shownVideo = video;
      };
      const looking = new MutationObserver(look);
      looking.observe(element, { childList: true, subtree: true });
      look();
      onCleanup(() => {
        looking.disconnect();
        release?.();
      });
    });
    return disposeRoot;
  });
  const dispose = render(
    () => html`<${Show} when=${id} keyed>
      ${(them) => html`<${Face}
        id=${them}
        size=${() => asked().size}
        title=${() => asked().title}
        mirror=${() => asked().mirror}
      />`}
    <//>`,
    element,
  );
  return () => {
    watching.disconnect();
    stopShowing();
    dispose();
  };
}
