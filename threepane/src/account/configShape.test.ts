import { describe, expect, it } from "vitest";
import * as Automerge from "@automerge/automerge";
import {
  isThreepaneConfigWellFormed,
  readIds,
  readSlots,
  repairThreepaneConfig,
} from "./configShape";
import type { ThreepaneConfigDoc } from "../types";

const defaults = {
  sidebarWidgets: () => [["document-list", "automerge:root"] as any],
  doctitleTools: () => ["doc-openwith"],
  trayTools: () => ["theme-tray", "llm-config-tray"],
};

function current(): ThreepaneConfigDoc {
  return {
    sidebar: { widgets: [["document-list", "automerge:root"] as any] },
    doctitle: { tools: ["doc-openwith"], hidden: ["x"] },
    tray: ["theme-tray"],
    trayRemoved: ["llm-config-tray"],
    context: { added: ["a"] },
    version: 2,
  };
}

describe("readSlots", () => {
  it("unwraps the lists older builds wrapped lanes in", () => {
    expect(readSlots({ tools: ["theme-tray"] })).toEqual(["theme-tray"]);
    expect(readSlots({ widgets: [["t", "d"]] })).toEqual([["t", "d"]]);
  });

  it("drops anything that isn't a slot, and never throws", () => {
    expect(readSlots(["a", 3, null, {}, [], ["t", "d", "x"], ["t"]])).toEqual([
      "a",
      ["t"],
    ]);
    for (const junk of [undefined, null, 3, "tray", {}, { tools: 3 }]) {
      expect(readSlots(junk)).toEqual([]);
    }
  });

  it("keeps Automerge ImmutableString slots", () => {
    const raw = new Automerge.ImmutableString("theme-tray");
    expect(readSlots([raw])).toEqual([raw]);
  });
});

describe("readIds", () => {
  it("is undefined for a non-list, and strings otherwise", () => {
    expect(readIds({ a: 1 })).toBeUndefined();
    expect(readIds(["a", 1, new Automerge.ImmutableString("b")])).toEqual([
      "a",
      "b",
    ]);
  });
});

describe("repairThreepaneConfig", () => {
  it("leaves a current doc alone", () => {
    const doc = current();
    expect(isThreepaneConfigWellFormed(doc)).toBe(true);
    repairThreepaneConfig(doc, defaults);
    expect(doc).toEqual(current());
  });

  it("turns the old { tools } tray into a list", () => {
    const doc = { ...current(), tray: { tools: ["theme-tray", "other"] } } as any;
    expect(isThreepaneConfigWellFormed(doc)).toBe(false);
    repairThreepaneConfig(doc, defaults);
    expect(doc.tray).toEqual(["theme-tray", "other"]);
    expect(isThreepaneConfigWellFormed(doc)).toBe(true);
  });

  it("gives an unrecognisable lane its defaults", () => {
    const doc = {
      sidebar: "nope",
      doctitle: { tools: 7 },
      tray: { what: true },
    } as any;
    repairThreepaneConfig(doc, defaults);
    expect(doc.sidebar).toEqual({ widgets: defaults.sidebarWidgets() });
    expect(doc.doctitle.tools).toEqual(defaults.doctitleTools());
    expect(doc.tray).toEqual(defaults.trayTools());
    expect(isThreepaneConfigWellFormed(doc)).toBe(true);
  });

  it("splices bad entries out of a list in place", () => {
    const doc = current() as any;
    const tray = doc.tray;
    tray.push(42, { x: 1 }, "llm-config-tray");
    doc.trayRemoved.push(null);
    repairThreepaneConfig(doc, defaults);
    expect(doc.tray).toBe(tray);
    expect(doc.tray).toEqual(["theme-tray", "llm-config-tray"]);
    expect(doc.trayRemoved).toEqual(["llm-config-tray"]);
  });

  it("drops optional fields it can't read", () => {
    const doc = {
      ...current(),
      trayRemoved: "x",
      context: { added: "y", hidden: ["z"] },
      version: "2",
    } as any;
    repairThreepaneConfig(doc, defaults);
    expect(doc.trayRemoved).toBeUndefined();
    expect(doc.context).toEqual({ hidden: ["z"] });
    expect(doc.version).toBeUndefined();
    expect(isThreepaneConfigWellFormed(doc)).toBe(true);
  });

  it("repairs a real Automerge doc, moving the old tray's list", () => {
    let doc = Automerge.from<any>({
      sidebar: { widgets: [] },
      doctitle: { tools: ["doc-openwith"] },
      tray: { tools: ["theme-tray", ["llm-config-tray", "automerge:x"]] },
      version: 2,
    });
    doc = Automerge.change(doc, (d) =>
      repairThreepaneConfig(d as ThreepaneConfigDoc, defaults)
    );
    expect(doc.tray).toEqual(["theme-tray", ["llm-config-tray", "automerge:x"]]);
    expect(isThreepaneConfigWellFormed(doc)).toBe(true);
  });
});
