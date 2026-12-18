import { describe, expect, it } from "vitest";
import {
  chooseAtTop,
  chooseInPackage,
  describeChoice,
  filterTools,
  findPackage,
  topRows,
} from "./ToolPicker.tsx";
import type { PackageChoice } from "./tool-packages.ts";

const tools = [
  { id: "markdown", name: "Text Editor" },
  { id: "catclock", name: "Cat Clock" },
  { id: "inspector", name: "Inspector" },
];

const BASE = "automerge:2qBaseBaseBaseBaseBaseBase";
const EXP = "automerge:3eXperimentsExperimentsExp";
const packages: PackageChoice[] = [
  { key: BASE, name: "base", version: "1.0.0", tools: [tools[0], tools[1]] },
  { key: EXP, name: "experiments", tools: [{ id: "markdown", name: "Fancy Text" }] },
];

describe("filterTools", () => {
  it("is everything for an empty query", () => {
    expect(filterTools(tools, "  ")).toEqual(tools);
  });

  it("matches name or id, ignoring case", () => {
    expect(filterTools(tools, "CLOCK").map((t) => t.id)).toEqual(["catclock"]);
    expect(filterTools(tools, "markd").map((t) => t.id)).toEqual(["markdown"]);
  });
});

describe("topRows", () => {
  it("is the tools, then the packages, both filtered", () => {
    expect(topRows(tools, packages, "").map((r) => r.kind)).toEqual(["tool", "tool", "tool", "package", "package"]);
    expect(topRows(tools, packages, "exp")).toEqual([{ kind: "package", pkg: packages[1] }]);
    expect(topRows(tools, packages, BASE)).toEqual([{ kind: "package", pkg: packages[0] }]);
  });
});

describe("findPackage", () => {
  it("finds a package by its key, at any heads", () => {
    expect(findPackage(packages, BASE)).toBe(packages[0]);
    expect(findPackage(packages, `${BASE}#abc|def`)).toBe(packages[0]);
    expect(findPackage(packages, "")).toBe(undefined);
    expect(findPackage(packages, "automerge:elsewhere")).toBe(undefined);
  });
});

describe("chooseAtTop", () => {
  const rows = topRows(tools, packages, "");

  it("picks a highlighted tool by id", () => {
    expect(chooseAtTop(rows, 1, "", packages)).toEqual({
      kind: "pick",
      choice: { toolId: "catclock", packageUrl: "" },
    });
  });

  it("opens a highlighted package, following it", () => {
    expect(chooseAtTop(rows, 3, "", packages)).toEqual({ kind: "open", pkg: packages[0], url: BASE });
  });

  it("takes typed text as a tool id when nothing matches", () => {
    expect(chooseAtTop([], 0, " my-tool ", packages)).toEqual({
      kind: "pick",
      choice: { toolId: "my-tool", packageUrl: "" },
    });
    expect(chooseAtTop([], 0, "  ", packages)).toBe(null);
  });

  it("opens a known package at the heads a typed url pins", () => {
    expect(chooseAtTop([], 0, `${BASE}#abc`, packages)).toEqual({
      kind: "open",
      pkg: packages[0],
      url: `${BASE}#abc`,
    });
  });

  it("reads an unknown package url, to pick from its tools", () => {
    expect(chooseAtTop([], 0, "https://example.com/pkg/", packages)).toEqual({
      kind: "read",
      url: "https://example.com/pkg/",
    });
    expect(chooseAtTop([], 0, "automerge:elsewhere#abc", packages)).toEqual({
      kind: "read",
      url: "automerge:elsewhere#abc",
    });
  });
});

describe("chooseInPackage", () => {
  it("picks a tool from the package, at the url it was opened with", () => {
    expect(chooseInPackage(packages[0].tools, 1, "", `${BASE}#abc`)).toEqual({
      kind: "pick",
      choice: { toolId: "catclock", packageUrl: `${BASE}#abc` },
    });
    expect(chooseInPackage([], 0, "other", BASE)).toEqual({
      kind: "pick",
      choice: { toolId: "other", packageUrl: BASE },
    });
    // nothing to pick and nothing typed: the package's own tool for the doc
    expect(chooseInPackage([], 0, "", BASE)).toEqual({ kind: "pick", choice: { toolId: "", packageUrl: BASE } });
  });
});

describe("describeChoice", () => {
  it("names the tool, by id", () => {
    expect(describeChoice(tools, packages, { toolId: "catclock", packageUrl: "" })).toMatchObject({
      label: "Cat Clock",
      known: true,
    });
    expect(describeChoice(tools, packages, { toolId: "", packageUrl: "" }).label).toBe("Text Editor");
    expect(describeChoice(tools, packages, { toolId: "nope", packageUrl: "" })).toMatchObject({
      label: "nope",
      known: false,
    });
  });

  it("names the tool and the package it's from", () => {
    expect(describeChoice(tools, packages, { toolId: "markdown", packageUrl: EXP })).toMatchObject({
      label: "Fancy Text · experiments",
      known: true,
    });
    expect(describeChoice(tools, packages, { toolId: "", packageUrl: "https://x.test/" })).toMatchObject({
      label: "https://x.test/",
      known: false,
    });
    expect(describeChoice(tools, packages, { toolId: "markdown", packageUrl: `${EXP}#a` }).title).toContain("pinned");
  });
});
