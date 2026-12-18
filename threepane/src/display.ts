// How much of the frame to show, from the page's url: `&display=minimal` in
// the hash (`#doc=…&display=minimal`) shows only the main document's view: no
// sidebars, no title bar, no banner. The providers still go round it, so the
// call, comments and the rest carry on. The host's router keeps hash params
// it doesn't know when it opens another doc, so it stays minimal as you go.
import { createSignal, onCleanup, type Accessor } from "solid-js";

export type Display = "full" | "minimal";

/** What `display` a location's hash (or query) asks for. */
export function displayFrom(location: {
  hash: string;
  search?: string;
}): Display {
  for (const part of [
    location.hash.slice(1),
    location.search?.slice(1) ?? "",
  ]) {
    if (new URLSearchParams(part).get("display") === "minimal")
      return "minimal";
  }
  return "full";
}

/** The display the page's url asks for, following it as the hash changes. */
export function useDisplay(): Accessor<Display> {
  const [display, setDisplay] = createSignal(displayFrom(window.location));
  const update = () => setDisplay(displayFrom(window.location));
  window.addEventListener("hashchange", update);
  onCleanup(() => window.removeEventListener("hashchange", update));
  return display;
}
