import {
  getRegistry,
  type ToolDescription,
} from "@inkandswitch/patchwork-plugins";
import { createMemo, createSignal, onCleanup, type Accessor } from "solid-js";

export type TaggedComponent = {
  id: string;
  name: string;
  icon?: string;
};

/**
 * Live, registry-driven list of every `patchwork:component` (or, given
 * `registryType`, every plugin of that type) carrying `tag` (e.g.
 * `"context-tool"` or `"system-tray"`), sorted by name. A component just
 * declares its tag and shows up everywhere that tag is rendered.
 *
 * Reactive to the registry's `"changed"` event, so a late-registering or
 * hot-reloaded plugin appears without a remount. When a host mounts the document
 * area in another realm, this resolves against that realm's registry.
 *
 * A component tagged `"background"` draws nothing and gets no document. The
 * frame mounts it once, for as long as the frame lives, inside the frame's
 * providers and outside the draft overlay, so it sees the live repo. It must
 * clean up after itself on unmount.
 */
export function useTaggedComponents(
  tag: string,
  registryType = "patchwork:component"
): Accessor<TaggedComponent[]> {
  const registry = getRegistry<ToolDescription>(registryType);

  const [version, setVersion] = createSignal(0);
  const off = registry.on("changed", () => setVersion((v) => v + 1));
  onCleanup(off);

  return createMemo(() => {
    version();
    return (registry.all?.() ?? [])
      .filter((description) => (description.tags ?? []).includes(tag))
      .map((description) => ({
        id: description.id,
        name: description.name || description.id,
        icon: description.icon,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
}

/**
 * The registered name of a `patchwork:component` (its id if it has none, or
 * isn't registered), live like `useTaggedComponents`.
 */
export function useComponentName(): (id: string) => string {
  const registry = getRegistry<ToolDescription>("patchwork:component");

  const [version, setVersion] = createSignal(0);
  const off = registry.on("changed", () => {
    setVersion((v) => v + 1);
  });
  onCleanup(off);

  return (id) => {
    version();
    return registry.get(id)?.name || id;
  };
}
