import { createSignal, For, Show, type Accessor } from "solid-js";
import type { ToolSlot } from "../types";
import { REQUIRED_TRAY_TOOLS } from "../datatypes";
import { dispatchLayoutEdit, type LaneItem } from "../layoutEdits";
import { ContextMenu, copyText, type MenuAt, type MenuEntry } from "./ContextMenu";
import { SlotView, slotId, uniqueSlots } from "./SlotView";

/**
 * A horizontal row of the system-tray tools (see `trayLane`), pinned to the
 * bottom of the left sidebar. Each slot is rendered via SlotView, so a bare
 * component id renders as a `patchwork:component` with no document and
 * a `[toolId, docId]` tuple renders that tool against its pinned doc.
 *
 * Right-click a tool to copy its id or remove it (all but REQUIRED_TRAY_TOOLS);
 * right-click anywhere on the tray to add one of `addable`. Only `"system-tray"`
 * components can be added, as bare ids, so a removed tool that isn't one, or a
 * `[toolId, docId]` slot's pinned doc, can't be put back from here. Edits are
 * sent up as `threepane:edit-layout` events for the frame to write to its
 * config doc.
 */
export function Tray(props: {
  slots: Accessor<ToolSlot[]>;
  /** The `"system-tray"` components that aren't in the tray. */
  addable: Accessor<LaneItem[]>;
}) {
  let tray!: HTMLDivElement;
  const [menu, setMenu] = createSignal<{ at: MenuAt; entries: MenuEntry[] }>();

  function onContextMenu(event: MouseEvent) {
    const item = (event.target as Element).closest<HTMLElement>("[data-tray-id]");
    const id = item?.dataset.trayId;
    const entries: MenuEntry[] = [];
    if (id) {
      entries.push({ label: "Copy tool id", onSelect: () => copyText(id) });
      if (!REQUIRED_TRAY_TOOLS.includes(id))
        entries.push({
          label: "Remove",
          onSelect: () =>
            dispatchLayoutEdit(tray, { lane: "tray", action: "remove", id }),
        });
    }
    const addable = props.addable();
    if (entries.length && addable.length) entries.push("separator");
    for (const add of addable) {
      entries.push({
        label: `Add ${add.name}`,
        onSelect: () =>
          dispatchLayoutEdit(tray, { lane: "tray", action: "add", id: add.id }),
      });
    }
    if (!entries.length) return;
    event.preventDefault();
    setMenu({ at: { x: event.clientX, y: event.clientY }, entries });
  }

  return (
    <Show when={props.slots().length}>
      <div ref={tray} class="frame-tray" onContextMenu={onContextMenu}>
        <For each={uniqueSlots(props.slots())}>
          {(slot) => (
            <div class="frame-tray__item" data-tray-id={slotId(slot)}>
              <SlotView slot={slot} />
            </div>
          )}
        </For>
        <Show when={menu()}>
          {(open) => (
            <ContextMenu
              at={open().at}
              entries={open().entries}
              label="Tray actions"
              onClose={() => setMenu(undefined)}
            />
          )}
        </Show>
      </div>
    </Show>
  );
}
