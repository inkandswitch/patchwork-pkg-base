import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";

// The real registries live in the host; here there are none.
vi.mock("@inkandswitch/patchwork-plugins", () => ({
  getAllRegistries: () => new Map(),
}));

vi.mock("./discover-plugins.ts", () => ({
  discoverPlugins: vi.fn(async () => []),
  discoverHttpPlugins: vi.fn(async () => []),
  discoverPackagePlugins: vi.fn(async () => []),
}));

import { Packages } from "./packages.tsx";
import type { ToolHandle } from "./registry.ts";

function fakeHandle(doc = { modules: [] as string[] }): ToolHandle {
  return {
    url: "automerge:viewedviewedviewed1",
    doc: () => doc,
    change: (fn) => fn(doc),
    on() {},
    off() {},
  };
}

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = "";
});

function mount(modules: string[] = []) {
  const doc = { modules };
  const element = document.createElement("div");
  document.body.append(element);
  dispose = render(
    () => <Packages handle={fakeHandle(doc)} element={element} />,
    element
  );
  const search = element.querySelector<HTMLInputElement>(".pw-pkg-packages__search")!;
  return { element, search, doc };
}

function pasteUrl(search: HTMLInputElement, url: string) {
  const paste = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(paste, "clipboardData", { value: { getData: () => url } });
  search.dispatchEvent(paste);
}

describe("the filter box", () => {
  it("filters when you type a url, and doesn't open the install modal", () => {
    const { element, search } = mount();
    search.value = "https://example.com/tool/";
    search.dispatchEvent(new InputEvent("input", { bubbles: true }));
    expect(element.querySelector(".pw-pkg-modal")).toBeNull();
    expect(search.value).toBe("https://example.com/tool/");
  });

  it("opens the install modal when you paste a url", () => {
    const { element, search } = mount();
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", {
      value: { getData: () => "  https://example.com/tool/ " },
    });
    search.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    const input = element.querySelector<HTMLInputElement>(".pw-pkg-install__input");
    expect(input?.value).toBe("https://example.com/tool/");
    expect(search.value).toBe("");
  });

  it("lets ordinary text paste through", () => {
    const { element, search } = mount();
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", {
      value: { getData: () => "comments" },
    });
    search.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(false);
    expect(element.querySelector(".pw-pkg-modal")).toBeNull();
  });
});

describe("adding a package", () => {
  const A = "https://example.com/a/";
  const B = "https://example.com/b/";
  const C = "https://example.com/c/";

  it("puts a new package at the top of the list", () => {
    const { element, search, doc } = mount([A, B]);
    pasteUrl(search, C);
    element.querySelector<HTMLButtonElement>(".pw-pkg-install__add")!.click();
    expect(doc.modules).toEqual([C, A, B]);
    expect(element.querySelector(".pw-pkg-modal")).toBeNull();
  });

  it("moves an already-listed package to the top when you click add", () => {
    const { element, search, doc } = mount([A, B, C]);
    pasteUrl(search, C);
    const add = element.querySelector<HTMLButtonElement>(".pw-pkg-install__add")!;
    expect(add.disabled).toBe(false);
    add.click();
    expect(doc.modules).toEqual([C, A, B]);
  });

  it("moves an already-listed package to the top when you press enter", () => {
    const { element, search, doc } = mount([A, B]);
    pasteUrl(search, B);
    const input = element.querySelector<HTMLInputElement>(".pw-pkg-install__input")!;
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(doc.modules).toEqual([B, A]);
  });

  it("keeps the listed entry's pinned heads when it moves", () => {
    const pinned = "automerge:4NMNnkMhL8jXrdJ9jamS58PAVdXu#abc";
    const { element, search, doc } = mount([A, pinned]);
    pasteUrl(search, "automerge:4NMNnkMhL8jXrdJ9jamS58PAVdXu");
    element.querySelector<HTMLButtonElement>(".pw-pkg-install__add")!.click();
    expect(doc.modules).toEqual([pinned, A]);
  });
});
