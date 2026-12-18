import { describe, expect, it } from "vitest";
import type { PackageEntry, PluginView } from "@inkandswitch/patchwork-filesystem";
import { packageChoices, packageKey, toolsFor } from "./tool-packages.ts";

const entry = (key: string, packageJson?: Record<string, unknown>) =>
  ({ key, version: "v", importUrl: key, packageJson, plugins: [], addedBy: [], addedAt: 0 }) as PackageEntry;

const BASE = entry("automerge:base", { name: "@patchwork/base", title: "Base", version: "1.2.0" });
const EXP = entry("automerge:exp", { name: "experiments" });
const BARE = entry("https://bare.test/");

const view = (pkg: PackageEntry, id: string, more: object = {}) =>
  ({ type: "patchwork:tool", id, importUrl: pkg.importUrl, package: pkg, ...more }) as PluginView;

describe("packageChoices", () => {
  it("groups the tools that open a type by package, by name", () => {
    const choices = packageChoices(
      [
        view(EXP, "markdown", { name: "Fancy Text", supportedDatatypes: ["Markdown"] }),
        view(BASE, "markdown", { name: "Text Editor", supportedDatatypes: ["markdown"] }),
        view(BASE, "inspector", { name: "Inspector", supportedDatatypes: "*" }),
        view(BASE, "clock", { name: "Clock", supportedDatatypes: ["clock"] }),
        view(BASE, "hidden", { name: "Hidden", supportedDatatypes: "*", unlisted: true }),
        view(BARE, "bare", { supportedDatatypes: ["*"] }),
      ],
      "markdown",
    );
    expect(choices).toEqual([
      {
        key: "automerge:base",
        name: "Base",
        version: "1.2.0",
        tools: [
          { id: "inspector", name: "Inspector" },
          { id: "markdown", name: "Text Editor" },
        ],
      },
      { key: "automerge:exp", name: "experiments", version: undefined, tools: [{ id: "markdown", name: "Fancy Text" }] },
      { key: "https://bare.test/", name: "https://bare.test/", version: undefined, tools: [{ id: "bare", name: "bare" }] },
    ]);
  });
});

describe("toolsFor", () => {
  it("is a package's own plugins' tools that open the type, as its manifest lists them", () => {
    expect(
      toolsFor(
        [
          { type: "patchwork:datatype", id: "markdown", name: "Markdown" },
          { type: "patchwork:tool", id: "md", name: "Editor", supportedDatatypes: ["markdown"] },
          { type: "patchwork:tool", id: "md", name: "Duplicate", supportedDatatypes: ["markdown"] },
          { type: "patchwork:tool", id: "any", supportedDatatypes: "*" },
          { type: "patchwork:tool", id: "bar", supportedDatatypes: "*", forTitleBar: true },
          { type: "patchwork:tool", id: "clock", name: "Clock", supportedDatatypes: ["clock"] },
        ],
        "Markdown",
      ),
    ).toEqual([
      { id: "any", name: "any" },
      { id: "md", name: "Editor" },
    ]);
  });
});

describe("packageKey", () => {
  it("is an automerge url without its heads, or an http url as it is", () => {
    expect(packageKey("automerge:abc#h1|h2")).toBe("automerge:abc");
    expect(packageKey("https://x.test/pkg/#frag")).toBe("https://x.test/pkg/#frag");
  });
});
