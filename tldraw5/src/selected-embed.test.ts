import { describe, expect, it } from "vitest";
import { atom, type TLShape } from "@tldraw/tldraw";
import { announceSelectedEmbed, embedOf } from "./selected-embed.ts";

const CLOCK = "automerge:3cLocKXdh1D8hZ7eHnm2wQ2uWH";

const embed = (props: object) =>
  ({ type: "patchwork-doc", props: { docUrl: CLOCK, toolId: "", ...props } }) as unknown as TLShape;
const box = { type: "geo", props: {} } as unknown as TLShape;

describe("embedOf", () => {
  it("is the one embed selected", () => {
    expect(embedOf([embed({ toolId: "catclock" })])).toEqual({ url: CLOCK, toolId: "catclock" });
    expect(embedOf([embed({})])).toEqual({ url: CLOCK, toolId: null });
  });

  it("is nothing for anything else", () => {
    expect(embedOf([])).toBe(null);
    expect(embedOf([box])).toBe(null);
    expect(embedOf([embed({}), box])).toBe(null);
    expect(embedOf([embed({ docUrl: "" })])).toBe(null);
  });
});

describe("announceSelectedEmbed", () => {
  it("says what's selected as it changes, once, and nothing once it's gone", () => {
    const selected = atom<TLShape[]>("selected", []);
    const editor = { getSelectedShapes: () => selected.get() } as never;
    const element = document.createElement("div");
    const said: unknown[] = [];
    element.addEventListener("patchwork:select-document", (event) =>
      said.push((event as CustomEvent).detail)
    );

    const stop = announceSelectedEmbed(editor, element);
    selected.set([embed({ toolId: "catclock" })]);
    selected.set([embed({ toolId: "catclock" })]);
    selected.set([box]);
    selected.set([embed({})]);
    stop();

    expect(said).toEqual([
      { url: CLOCK, toolId: "catclock" },
      { url: null },
      { url: CLOCK, toolId: null },
      { url: null },
    ]);
  });
});
