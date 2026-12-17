import type { ContextLaneConfig, ThreepaneConfigDoc, ToolSlot } from "./types";
import { slotId, uniqueSlots } from "./components/SlotView";
import { REQUIRED_TRAY_TOOLS } from "./datatypes";
import { asList } from "./asList";

/**
 * Asked for by the tab bar, the top bar and the tray when someone adds,
 * removes, hides or shows one of their tools. It bubbles and is composed, so
 * the frame that owns the threepane config doc answers it wherever the
 * document area is mounted (inline, or by a host). See `handleLayoutEdits`.
 */
export const EDIT_LAYOUT_EVENT = "threepane:edit-layout";

export type LayoutEdit =
  | { lane: "context"; action: "add" | "remove" | "hide" | "show"; id: string }
  | {
      lane: "doctitle";
      action: "add" | "remove" | "hide" | "show";
      id: string;
    }
  | { lane: "tray"; action: "add" | "remove"; id: string };

export function dispatchLayoutEdit(from: Element, edit: LayoutEdit) {
  from.dispatchEvent(
    new CustomEvent<LayoutEdit>(EDIT_LAYOUT_EVENT, {
      detail: edit,
      bubbles: true,
      composed: true,
    })
  );
}

/** Splice every `id` out of `list`, in place. */
function drop(list: string[] | undefined, id: string) {
  if (!Array.isArray(list)) return;
  for (let i = list.length - 1; i >= 0; i--) {
    if (String(list[i]) === id) list.splice(i, 1);
  }
}

/** Splice every slot for `id` (bare or a tuple) out of `slots`, in place. */
function dropSlot(slots: ToolSlot[] | undefined, id: string) {
  if (!Array.isArray(slots)) return;
  for (let i = slots.length - 1; i >= 0; i--) {
    if (slotId(slots[i]) === id) slots.splice(i, 1);
  }
}

function include(list: string[], id: string) {
  if (!Array.isArray(list)) return;
  if (!list.some((existing) => String(existing) === id)) list.push(id);
}

/** Apply one edit to the config doc, inside a `change`. */
export function applyLayoutEdit(doc: ThreepaneConfigDoc, edit: LayoutEdit) {
  const { id } = edit;
  if (!id) return;

  if (edit.lane === "context") {
    if (!doc.context) doc.context = {};
    const lane = doc.context;
    switch (edit.action) {
      case "add":
        drop(lane.removed, id);
        drop(lane.hidden, id);
        if (!lane.added) lane.added = [];
        include(lane.added, id);
        return;
      case "remove":
        drop(lane.added, id);
        drop(lane.hidden, id);
        if (!lane.removed) lane.removed = [];
        include(lane.removed, id);
        return;
      case "hide":
        if (!lane.hidden) lane.hidden = [];
        include(lane.hidden, id);
        return;
      case "show":
        drop(lane.hidden, id);
        return;
    }
  }

  if (edit.lane === "tray") {
    switch (edit.action) {
      case "add":
        drop(doc.trayRemoved, id);
        if (!doc.tray) doc.tray = [];
        if (!Array.isArray(doc.tray)) return;
        if (!doc.tray.some((slot) => slotId(slot) === id)) doc.tray.push(id);
        return;
      case "remove":
        dropSlot(doc.tray, id);
        if (!doc.trayRemoved) doc.trayRemoved = [];
        include(doc.trayRemoved, id);
        return;
    }
  }

  if (!doc.doctitle) doc.doctitle = { tools: [] };
  const doctitle = doc.doctitle;
  switch (edit.action) {
    case "add":
      if (!doctitle.tools) doctitle.tools = [];
      if (!Array.isArray(doctitle.tools)) return;
      if (!doctitle.tools.some((slot) => slotId(slot) === id))
        doctitle.tools.push(id);
      drop(doctitle.hidden, id);
      return;
    case "remove":
      dropSlot(doctitle.tools, id);
      drop(doctitle.hidden, id);
      return;
    case "hide":
      if (!doctitle.hidden) doctitle.hidden = [];
      include(doctitle.hidden, id);
      return;
    case "show":
      drop(doctitle.hidden, id);
      return;
  }
}

export type LaneItem = { id: string; name: string };

/**
 * The context tabs, from the registry's tagged components and the person's
 * edits: `shown` in the bar, `hidden` from it, in bar order (tagged first, by
 * name, then the hand-added ones in the order they were added). `name` names a
 * hand-added id that isn't a tagged component.
 */
export function contextLane(
  tagged: LaneItem[],
  config: ContextLaneConfig | undefined,
  name: (id: string) => string = (id) => id
): { shown: LaneItem[]; hidden: LaneItem[] } {
  const removed = new Set((asList(config?.removed) ?? []).map(String));
  const hidden = new Set((asList(config?.hidden) ?? []).map(String));
  const seen = new Set<string>();
  const all: LaneItem[] = [];
  for (const item of tagged) {
    if (removed.has(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    all.push(item);
  }
  for (const raw of asList(config?.added) ?? []) {
    const id = String(raw);
    if (removed.has(id) || seen.has(id)) continue;
    seen.add(id);
    all.push({ id, name: name(id) });
  }
  return {
    shown: all.filter((item) => !hidden.has(item.id)),
    hidden: all.filter((item) => hidden.has(item.id)),
  };
}

/**
 * The system tray: the slots listed on the config doc, in their order, then
 * every `"system-tray"` component (`tagged`) that isn't listed. Anything
 * `removed` stays out, even if it's listed (a browser with an older copy of
 * the config can list it again), except REQUIRED_TRAY_TOOLS, which always
 * show.
 */
export function trayLane(
  listed: ToolSlot[],
  tagged: LaneItem[],
  removed: string[] | undefined
): ToolSlot[] {
  const out = new Set((asList(removed) ?? []).map(String));
  for (const id of REQUIRED_TRAY_TOOLS) out.delete(id);
  const slots = uniqueSlots(asList(listed) ?? []).filter((slot) => !out.has(slotId(slot)));
  const skip = new Set([...slots.map(slotId), ...out]);
  for (const item of tagged) {
    if (skip.has(item.id)) continue;
    skip.add(item.id);
    slots.push(item.id);
  }
  return slots;
}

/**
 * Answer `threepane:edit-layout` events from inside `element` by applying them
 * to the config doc through `change`.
 */
export function handleLayoutEdits(
  element: HTMLElement,
  change: (fn: (doc: ThreepaneConfigDoc) => void) => void
) {
  const onEdit = (event: Event) => {
    const edit = (event as CustomEvent<LayoutEdit>).detail;
    if (!edit?.id) return;
    event.stopPropagation();
    change((doc) => applyLayoutEdit(doc, edit));
  };
  element.addEventListener(EDIT_LAYOUT_EVENT, onEdit);
  return () => element.removeEventListener(EDIT_LAYOUT_EVENT, onEdit);
}
