import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";
import { createSignal } from "solid-js";
import { getRegistry } from "@inkandswitch/patchwork-plugins";
import { FrameLayout } from "./PatchworkFrame";
import type { ToolSlot } from "./types";

// the real one defines <patchwork-view> against a repo; the layout doesn't need it
vi.mock("@inkandswitch/patchwork-elements", () => ({}));
vi.mock("@inkandswitch/patchwork-plugins", () => ({
  createDocOfDatatype2: vi.fn(),
  getRegistry: vi.fn(),
}));

// A stand-in `patchwork:component` registry; `register` fires "changed".
let registered: { id: string; name: string; tags: string[] }[] = [];
const listeners = new Set<() => void>();
function register(id: string, tags: string[], name = id) {
  registered = [...registered, { id, name, tags }];
  listeners.forEach((fn) => fn());
}

beforeEach(() => {
  registered = [];
  listeners.clear();
  vi.mocked(getRegistry).mockReturnValue({
    all: () => registered,
    get: (id: string) => registered.find((d) => d.id === id),
    on: (_event: string, fn: () => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  } as any);
});

function mount(
  accountBarInPopover: boolean,
  traySlots: () => ToolSlot[] | undefined = () => []
) {
  const [collapsed, setCollapsed] = createSignal(false);
  const sidebarState = {
    isSidebarCollapsed: collapsed,
    setIsSidebarCollapsed: setCollapsed,
    leftSidebarWidth: () => 300,
    setLeftSidebarWidth: () => {},
  };
  const onInterceptOpen = vi.fn();
  const parentOpen = vi.fn();
  const host = document.createElement("div");
  host.addEventListener("patchwork:open-document", parentOpen);
  document.body.append(host);
  const dispose = render(
    () => (
      <FrameLayout
        accountDocUrl={"automerge:account" as any}
        sidebarState={sidebarState as any}
        sidebarResize={{ handleMouseDown: () => {}, handleToggleClick: () => {} }}
        sidebarWidgets={() => []}
        traySlots={traySlots}
        configHandle={() => undefined}
        rootFolderUrl={() => undefined}
        widgetsReady={() => false}
        contactUrl={() => undefined}
        moduleSettingsUrl={() => undefined}
        accountBarInPopover={accountBarInPopover}
        onInterceptOpen={onInterceptOpen}
      >
        <div />
      </FrameLayout>
    ),
    host
  );
  const clickSettings = () =>
    [...host.querySelectorAll("button")]
      .find((b) => b.getAttribute("aria-label") === "Settings")!
      .click();
  const contextMenuSettings = () => {
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: 32,
      clientY: 48,
    });
    [...host.querySelectorAll("button")]
      .find((b) => b.getAttribute("aria-label") === "Settings")!
      .dispatchEvent(event);
    return event;
  };
  return {
    setCollapsed,
    onInterceptOpen,
    parentOpen,
    clickSettings,
    contextMenuSettings,
    host,
    dispose,
  };
}

describe("account bar", () => {
  it("opens account actions from the settings button's context menu", () => {
    const f = mount(false);
    const event = f.contextMenuSettings();
    expect(event.defaultPrevented).toBe(true);
    expect(
      [...document.querySelectorAll('[role="menuitem"]')].map((item) =>
        item.textContent?.trim()
      )
    ).toEqual(["Copy account key", "Sign out"]);
    f.dispose();
  });

  it("clears the saved account and redirects when signing out", () => {
    const f = mount(false);
    localStorage.setItem("tinyPatchworkAccountUrl", "automerge:account");
    const replace = vi.spyOn(window.location, "replace").mockImplementation(() => {});
    f.contextMenuSettings();
    [...document.querySelectorAll('[role="menuitem"]')]
      .find((item) => item.textContent?.trim() === "Sign out")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(localStorage.getItem("tinyPatchworkAccountUrl")).toBeNull();
    expect(replace).toHaveBeenCalledWith("/");
    replace.mockRestore();
    f.dispose();
  });

  it("still goes to the popover after the sidebar collapses and reopens", () => {
    const f = mount(true);
    f.clickSettings();
    expect(f.onInterceptOpen).toHaveBeenCalledTimes(1);

    f.setCollapsed(true);
    f.setCollapsed(false);
    f.clickSettings();
    expect(f.onInterceptOpen).toHaveBeenCalledTimes(2);
    expect(f.parentOpen).not.toHaveBeenCalled();
    f.dispose();
  });

  it("passes through to the selected-doc provider when the document area is inline", () => {
    const f = mount(false);
    f.clickSettings();
    expect(f.onInterceptOpen).not.toHaveBeenCalled();
    expect(f.parentOpen).toHaveBeenCalledTimes(1);
    f.dispose();
  });
});

describe("background components", () => {
  // Solid sets `component` on a custom element as a property, not an attribute.
  const backgrounds = (host: Element) =>
    [...host.querySelectorAll("patchwork-view")].filter(
      (el) => (el as any).component === "bg-a"
    );

  it("mount once, and stay through a collapse and a registry change", () => {
    register("bg-a", ["background"]);
    const f = mount(false);
    expect(backgrounds(f.host)).toHaveLength(1);
    const bg = backgrounds(f.host)[0];

    f.setCollapsed(true);
    register("other-a", ["context-tool"]);
    f.setCollapsed(false);
    expect(backgrounds(f.host)).toHaveLength(1);
    expect(backgrounds(f.host)[0]).toBe(bg);

    f.dispose();
    expect(bg.isConnected).toBe(false);
  });

  it("mount when registered after the frame", () => {
    const f = mount(false);
    expect(backgrounds(f.host)).toHaveLength(0);
    register("bg-a", ["background"]);
    expect(backgrounds(f.host)).toHaveLength(1);
    f.dispose();
  });
});

describe("system tray", () => {
  const trayItems = (host: Element) => [
    ...host.querySelectorAll<HTMLElement>("[data-tray-id]"),
  ];
  const trayIds = (host: Element) =>
    trayItems(host).map((el) => el.dataset.trayId);

  it("waits for the config doc, then shows the listed tools before the rest", () => {
    register("tray-a", ["system-tray"]);
    register("tray-b", ["system-tray"]);
    const [slots, setSlots] = createSignal<ToolSlot[] | undefined>();
    const f = mount(false, slots);
    expect(f.host.querySelector(".frame__tray-dock")).toBeNull();

    setSlots(["tray-b"]);
    expect(trayIds(f.host)).toEqual(["tray-b", "tray-a"]);
    const before = trayItems(f.host);

    register("tray-c", ["system-tray"]);
    expect(trayIds(f.host)).toEqual(["tray-b", "tray-a", "tray-c"]);
    expect(trayItems(f.host)[0]).toBe(before[0]);
    expect(trayItems(f.host)[1]).toBe(before[1]);
    f.dispose();
  });

  it("shows a system-tray component even with nothing listed", () => {
    const f = mount(false);
    expect(f.host.querySelector(".frame__tray-dock")).toBeNull();
    register("tray-a", ["system-tray"]);
    expect(trayIds(f.host)).toEqual(["tray-a"]);
    expect(f.host.querySelector(".threepane-sidebar--has-tray")).not.toBeNull();
    f.dispose();
  });
});
