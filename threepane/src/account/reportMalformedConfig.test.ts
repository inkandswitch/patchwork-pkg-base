import { afterEach, describe, expect, it, vi } from "vitest";
import {
  findConfigProblems,
  migrateCommand,
  reportMalformedConfig,
} from "./reportMalformedConfig";

const good = () => ({
  sidebar: { widgets: [["document-list", "automerge:root"]] },
  doctitle: { tools: ["doc-openwith"], hidden: ["x"] },
  tray: ["theme-tray"],
  trayRemoved: ["llm-config-tray"],
  context: { added: ["a"] },
});

const odd = () => ({
  sidebar: "nope",
  doctitle: { tools: ["doc-openwith"], hidden: 3 },
  tray: { tools: ["theme-tray", ["llm-config-tray", "automerge:x"]] },
  context: { added: "a" },
});

/** Run a logged command against `doc`, with a fake `repo` in scope. */
async function runCommand(command: string, doc: any) {
  const repo = { find: async () => ({ change: (fn: any) => fn(doc) }) };
  await new Function("repo", `return (async () => { await ${command} })()`)(
    repo
  );
}

afterEach(() => vi.restoreAllMocks());

describe("findConfigProblems", () => {
  it("finds nothing in a doc of the current shape", () => {
    expect(findConfigProblems(good())).toEqual([]);
    expect(findConfigProblems({})).toEqual([]);
  });

  it("names each field that isn't what we expect", () => {
    expect(findConfigProblems(odd()).map((p) => p.path)).toEqual([
      "sidebar",
      "doctitle.hidden",
      "tray",
      "context.added",
    ]);
  });
});

describe("migrateCommand", () => {
  it("puts the doc into the current shape, unwrapping old lists", async () => {
    const doc = odd();
    await runCommand(migrateCommand("automerge:c", findConfigProblems(doc)), doc);
    expect(doc).toEqual({
      sidebar: { widgets: [] },
      doctitle: { tools: ["doc-openwith"], hidden: [] },
      tray: ["theme-tray", ["llm-config-tray", "automerge:x"]],
      context: { added: [] },
    });
    expect(findConfigProblems(doc)).toEqual([]);
  });
});

describe("reportMalformedConfig", () => {
  it("logs once per doc and set of problems", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    reportMalformedConfig(good(), "automerge:fine");
    expect(error).not.toHaveBeenCalled();

    reportMalformedConfig(odd(), "automerge:odd");
    reportMalformedConfig(odd(), "automerge:odd");
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0][0]).toContain(
      '(await repo.find("automerge:odd")).change('
    );
  });
});
