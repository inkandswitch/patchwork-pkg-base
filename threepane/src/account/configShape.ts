import type { ThreepaneConfigDoc, ToolSlot } from "../types";

/**
 * The threepane config doc is shared across every build that has ever run
 * against it, so a field can hold a shape this build doesn't write any more
 * (`tray: { tools: [...] }` from before the tray was a plain list) or plain
 * junk. Everything here takes `unknown` and never throws: the read helpers turn
 * whatever is there into the current shape for rendering, and
 * `repairThreepaneConfig` rewrites the fields that aren't, so the rest of
 * bootstrap can trust them.
 */

/**
 * A string, or an Automerge `ImmutableString` (an object whose `val` is the
 * string). Duck-typed so this module doesn't pull in the automerge wasm.
 */
function isStringLike(value: unknown): boolean {
  if (typeof value === "string") return true;
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { val?: unknown }).val === "string"
  );
}

/** A bare component id, or a `[toolId, docId]` tuple of them. */
export function isSlot(value: unknown): value is ToolSlot {
  if (Array.isArray(value)) {
    return value.length > 0 && value.length <= 2 && value.every(isStringLike);
  }
  return isStringLike(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The list a lane field holds: the field itself if it's an array, or the list
 * an older build wrapped it in (`{ tools }`, `{ widgets }`, `{ tabs }`).
 * Undefined when there's no list to be found.
 */
function unwrapList(value: unknown): unknown[] | undefined {
  if (Array.isArray(value)) return value;
  if (!isPlainObject(value)) return undefined;
  for (const key of ["tools", "widgets", "tabs"]) {
    if (Array.isArray(value[key])) return value[key] as unknown[];
  }
  return undefined;
}

/** The valid slots in a lane field, whatever shape it's in. Never throws. */
export function readSlots(value: unknown): ToolSlot[] {
  return (unwrapList(value) ?? []).filter(isSlot);
}

/** An optional list of ids, as plain strings; undefined if it isn't a list. */
export function readIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter(isStringLike).map(String);
}

/**
 * A fresh copy of a slot, safe to write elsewhere in an Automerge doc (an
 * existing list or ImmutableString can't be re-referenced from a new place).
 */
function copySlot(slot: ToolSlot): ToolSlot {
  return Array.isArray(slot)
    ? (slot.map(String) as ToolSlot)
    : String(slot);
}

const isSlotList = (value: unknown) =>
  Array.isArray(value) && value.every(isSlot);
const isIdList = (value: unknown) =>
  Array.isArray(value) && value.every(isStringLike);
const isOptionalIdList = (value: unknown) =>
  value === undefined || isIdList(value);

/** Whether every field the frame reads is in the shape this build writes. */
export function isThreepaneConfigWellFormed(doc: unknown): boolean {
  if (!isPlainObject(doc)) return false;
  const { sidebar, doctitle, tray, trayRemoved, context, version } = doc;
  return (
    isPlainObject(sidebar) &&
    isSlotList(sidebar.widgets) &&
    isPlainObject(doctitle) &&
    isSlotList(doctitle.tools) &&
    isOptionalIdList(doctitle.hidden) &&
    (tray === undefined || isSlotList(tray)) &&
    isOptionalIdList(trayRemoved) &&
    (context === undefined ||
      (isPlainObject(context) &&
        isOptionalIdList(context.added) &&
        isOptionalIdList(context.removed) &&
        isOptionalIdList(context.hidden))) &&
    (version === undefined || typeof version === "number")
  );
}

/**
 * Make `parent[key]` a list of valid items. A list keeps its valid items in
 * place (the bad ones are spliced out, so concurrent edits to the rest still
 * merge). Anything else becomes the list an older build wrapped it in, if
 * there is one, or `fallback()`.
 */
function repairList<T>(
  parent: Record<string, any>,
  key: string,
  isItem: (value: unknown) => boolean,
  copy: (item: T) => T,
  fallback: () => T[]
) {
  const value = parent[key];
  if (Array.isArray(value)) {
    for (let i = value.length - 1; i >= 0; i--) {
      if (!isItem(value[i])) value.splice(i, 1);
    }
    return;
  }
  const legacy = unwrapList(value);
  parent[key] = legacy
    ? (legacy.filter(isItem) as T[]).map(copy)
    : fallback();
}

/** Drop `parent[key]` unless it's a list of ids; strip any non-ids from it. */
function repairOptionalIds(parent: Record<string, any>, key: string) {
  const value = parent[key];
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    delete parent[key];
    return;
  }
  for (let i = value.length - 1; i >= 0; i--) {
    if (!isStringLike(value[i])) value.splice(i, 1);
  }
}

export type ConfigDefaults = {
  sidebarWidgets: () => ToolSlot[];
  doctitleTools: () => ToolSlot[];
  trayTools: () => ToolSlot[];
};

/**
 * Rewrite whatever fields of the config doc aren't in the current shape, inside
 * a change. Fields that are fine are left alone; a lane that's unrecognisable
 * gets its defaults. Run it before anything else touches the doc.
 */
export function repairThreepaneConfig(
  doc: ThreepaneConfigDoc,
  defaults: ConfigDefaults
) {
  const d = doc as unknown as Record<string, any>;

  if (!isPlainObject(d.sidebar)) {
    const widgets = unwrapList(d.sidebar);
    d.sidebar = {
      widgets: widgets
        ? (widgets.filter(isSlot) as ToolSlot[]).map(copySlot)
        : defaults.sidebarWidgets(),
    };
  } else {
    repairList(d.sidebar, "widgets", isSlot, copySlot, defaults.sidebarWidgets);
  }

  if (!isPlainObject(d.doctitle)) {
    const tools = unwrapList(d.doctitle);
    d.doctitle = {
      tools: tools
        ? (tools.filter(isSlot) as ToolSlot[]).map(copySlot)
        : defaults.doctitleTools(),
    };
  } else {
    repairList(d.doctitle, "tools", isSlot, copySlot, defaults.doctitleTools);
    repairOptionalIds(d.doctitle, "hidden");
  }

  // A missing tray is left to the migration, which fills in the defaults.
  if (d.tray !== undefined) {
    repairList(d, "tray", isSlot, copySlot, defaults.trayTools);
  }
  repairOptionalIds(d, "trayRemoved");

  if (d.context !== undefined) {
    if (!isPlainObject(d.context)) delete d.context;
    else for (const key of ["added", "removed", "hidden"]) {
      repairOptionalIds(d.context, key);
    }
  }

  // An unreadable version means the migration runs again; it's idempotent.
  if (d.version !== undefined && typeof d.version !== "number") delete d.version;
}
