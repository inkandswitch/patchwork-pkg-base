import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDocOfDatatype2 } from "@inkandswitch/patchwork-plugins";
import { ensureThreepaneConfig } from "./ensureThreepaneConfig";
import { uniqueSlots } from "../components/SlotView";
import {
  DEFAULT_DOCTITLE_TOOLS,
  DEFAULT_TRAY_TOOLS,
  DOCUMENT_LIST_TOOL,
  THREEPANE_CONFIG_VERSION,
  ThreepaneConfigDatatype,
} from "../datatypes";
import type { ThreepaneConfigDoc } from "../types";

vi.mock("@inkandswitch/patchwork-plugins", () => ({
  createDocOfDatatype2: vi.fn(),
  getRegistry: vi.fn(),
}));

vi.mock("./loadDatatypeWhenReady", () => ({
  loadDatatypeWhenReady: vi.fn(async () => ({})),
}));

const ROOT = "automerge:root";

/** A fake DocHandle over a plain object; counts changes. */
function fakeHandle<T>(doc: T, url = "automerge:config") {
  return {
    url,
    doc: () => doc,
    change: vi.fn((fn: (d: T) => void) => fn(doc)),
  };
}

function oldConfig(): ThreepaneConfigDoc {
  return {
    sidebar: { widgets: [] },
    doctitle: { tools: ["doc-openwith"] },
    tray: ["theme-tray", "llm-config-tray", "llm-config-tray"],
  };
}

function setup(config: ThreepaneConfigDoc, rootFolderUrl: string | null = ROOT) {
  const configHandle = fakeHandle(config);
  const account: any = { rootFolderUrl: rootFolderUrl ?? undefined, tools: { threepane: "automerge:config" } };
  const accountHandle = fakeHandle(account, "automerge:account");
  const repo = { find: vi.fn(async () => configHandle) };
  const run = () => ensureThreepaneConfig(accountHandle as any, repo as any);
  return { configHandle, run };
}

beforeEach(() => vi.clearAllMocks());

describe("tray slots", () => {
  it("keeps the first slot for each tool, including tuple slots", () => {
    const slots = ["theme-tray", "llm-config-tray", ["llm-config-tray", "doc"], "other", "llm-config-tray"] as any;
    expect(uniqueSlots(slots)).toEqual(["theme-tray", "llm-config-tray", "other"]);
  });
});

describe("ensureThreepaneConfig", () => {
  it("creates a new config with every default and the current version", async () => {
    const config = {} as ThreepaneConfigDoc;
    ThreepaneConfigDatatype.init!(config as any, undefined as any);
    const configHandle = fakeHandle(config, "automerge:new");
    vi.mocked(createDocOfDatatype2).mockResolvedValue(configHandle as any);
    const account: any = { rootFolderUrl: ROOT };
    const accountHandle = fakeHandle(account, "automerge:account");

    await ensureThreepaneConfig(accountHandle as any, {} as any);

    expect(account.tools.threepane).toBe("automerge:new");
    expect(config.sidebar.widgets).toEqual([[DOCUMENT_LIST_TOOL, ROOT]]);
    expect(config.tray).toEqual(DEFAULT_TRAY_TOOLS);
    expect(config.doctitle.tools).toEqual(DEFAULT_DOCTITLE_TOOLS);
    expect(config.version).toBe(THREEPANE_CONFIG_VERSION);
  });

  it("migrates an unversioned config once, then leaves it alone", async () => {
    const config = oldConfig();
    const { configHandle, run } = setup(config);

    await run();
    expect(config.sidebar.widgets).toEqual([[DOCUMENT_LIST_TOOL, ROOT]]);
    expect(config.tray).toEqual(["theme-tray", "llm-config-tray"]);
    expect(config.doctitle.tools).toEqual(["doc-openwith"]);
    expect(config.version).toBe(THREEPANE_CONFIG_VERSION);

    await run();
    expect(configHandle.change).toHaveBeenCalledTimes(1);
  });

  it("does not bring back defaults the person removed", async () => {
    const config = oldConfig();
    const { run } = setup(config);
    await run();

    config.tray = ["theme-tray"];
    config.sidebar.widgets = [];
    config.doctitle.tools = [];
    await run();

    expect(config.tray).toEqual(["theme-tray"]);
    expect(config.sidebar.widgets).toEqual([]);
    expect(config.doctitle.tools).toEqual([]);
  });

  it("doesn't bring back a default tray tool the person removed", async () => {
    const config = oldConfig();
    config.tray = ["theme-tray"];
    config.trayRemoved = ["llm-config-tray"];
    await setup(config).run();
    expect(config.tray).toEqual(["theme-tray"]);
  });

  it("always puts the theme picker back in the tray", async () => {
    const config = oldConfig();
    const { configHandle, run } = setup(config);
    await run();

    config.tray = ["llm-config-tray"];
    await run();
    expect(config.tray).toEqual(["theme-tray", "llm-config-tray"]);
    expect(config.version).toBe(THREEPANE_CONFIG_VERSION);

    delete (config as any).tray;
    await run();
    expect(config.tray).toEqual(["theme-tray"]);

    // already there: no change at all
    vi.mocked(configHandle.change).mockClear();
    await run();
    expect(configHandle.change).not.toHaveBeenCalled();
  });

  it("takes the retired theme titlebar tool out of the title bar", async () => {
    const config = oldConfig();
    const { configHandle, run } = setup(config);
    await run();

    config.doctitle.tools = ["doc-openwith", "theme-titlebar", ["theme-titlebar", "doc"] as any, "sync-indicator"];
    await run();
    expect(config.doctitle.tools).toEqual(["doc-openwith", "sync-indicator"]);

    // already gone: no change at all
    vi.mocked(configHandle.change).mockClear();
    await run();
    expect(configHandle.change).not.toHaveBeenCalled();
  });

  it("doesn't carry the theme titlebar tool over from the legacy account field", async () => {
    const config = {} as ThreepaneConfigDoc;
    ThreepaneConfigDatatype.init!(config as any, undefined as any);
    vi.mocked(createDocOfDatatype2).mockResolvedValue(fakeHandle(config, "automerge:new") as any);
    const account: any = { rootFolderUrl: ROOT, documentToolbarToolIds: ["doc-presence", "theme-titlebar"] };

    await ensureThreepaneConfig(fakeHandle(account, "automerge:account") as any, {} as any);
    expect(config.doctitle.tools).toEqual(["doc-presence"]);
  });

  it("keeps the migration pending until the account has a root folder", async () => {
    const config = oldConfig();
    const { run } = setup(config, null);
    await run();
    expect(config.version).toBeUndefined();
    expect(config.sidebar.widgets).toEqual([]);
  });

  it("repairs a config an older build left in another shape", async () => {
    // The tray was `{ tools: [...] }` before it was a plain list; this used to
    // throw `e.filter is not a function` and abort the whole bootstrap.
    for (const version of [undefined, THREEPANE_CONFIG_VERSION]) {
      const config = {
        sidebar: { widgets: [[DOCUMENT_LIST_TOOL, ROOT]] },
        doctitle: { tools: "doc-openwith" },
        tray: { tools: ["llm-config-tray"] },
        version,
      } as any;
      await setup(config).run();
      expect([...config.tray].sort()).toEqual(["llm-config-tray", "theme-tray"]);
      expect(config.doctitle.tools).toEqual(DEFAULT_DOCTITLE_TOOLS);
      expect(config.sidebar.widgets).toEqual([[DOCUMENT_LIST_TOOL, ROOT]]);
      expect(config.version).toBe(THREEPANE_CONFIG_VERSION);
    }
  });
});
