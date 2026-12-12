import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
// The full entry loads Automerge's wasm, which the change grouper reads
// changes with once `draft:list` has a subscriber.
import "@automerge/automerge";
import {
  Repo,
  initSubduction,
  type AutomergeUrl,
} from "@automerge/automerge-repo";
import {
  request,
  subscribe,
  type DocHandleDescriptor,
} from "@inkandswitch/patchwork-providers";

import { isDraftContent } from "./clone-policy";
import type { DraftDoc, DraftList } from "./draft-types";
import { DraftOverlayProvider } from "./providers/DraftOverlayProvider";
import { DraftStateProvider } from "./providers/DraftStateProvider";

beforeAll(() => initSubduction());

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  document.body.replaceChildren();
});

// One plain doc, one marked as not draft content, and one tool-storage doc.
function makeDocs(repo: Repo) {
  return {
    plain: repo.create({ "@patchwork": { type: "notes" }, text: "" }),
    marked: repo.create({
      "@patchwork": { type: "notes", draftContent: false },
      text: "",
    }),
    storage: repo.create({ "@patchwork": { type: "patchwork:tool-storage" } }),
  };
}

function useRepo(): Repo {
  const repo = new Repo();
  window.repo = repo;
  cleanups.push(() => {
    window.repo = undefined;
  });
  return repo;
}

// Mount a provider on a fresh element, and return a child to ask it from.
function mount(
  provider: (element: HTMLElement) => () => void,
  attributes: Record<string, string>
): HTMLElement {
  const element = document.createElement("div");
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }
  const child = document.createElement("div");
  element.append(child);
  document.body.append(element);
  cleanups.push(provider(element));
  return child;
}

describe("isDraftContent", () => {
  it("counts an ordinary doc, or one with no @patchwork, as draft content", () => {
    expect(isDraftContent({ type: "notes" })).toBe(true);
    expect(isDraftContent({})).toBe(true);
    expect(isDraftContent(undefined)).toBe(true);
  });

  it("leaves out app-global datatypes, tool storage among them", () => {
    expect(isDraftContent({ type: "account" })).toBe(false);
    expect(isDraftContent({ type: "patchwork:tool-storage" })).toBe(false);
  });

  it("leaves out a doc marked draftContent: false, whatever its type", () => {
    expect(isDraftContent({ type: "notes", draftContent: false })).toBe(false);
    expect(isDraftContent({ draftContent: false })).toBe(false);
    expect(isDraftContent({ type: "notes", draftContent: true })).toBe(true);
  });
});

describe("the draft overlay", () => {
  it("forks an ordinary doc on a draft and passes the others through", async () => {
    const repo = useRepo();
    const { plain, marked, storage } = makeDocs(repo);
    const draft = repo.create<DraftDoc>({
      "@patchwork": { type: "draft" },
      parent: plain.url,
      drafts: [],
      clones: {},
    });
    const child = mount(DraftOverlayProvider, { url: draft.url });
    const resolve = (url: AutomergeUrl) =>
      request<DocHandleDescriptor>(child, {
        type: "repo:handle-descriptor",
        url,
      });

    const forked = await resolve(plain.url);
    expect(forked.cloneUrl).toBeDefined();
    expect(forked.cloneUrl).not.toBe(plain.url);
    expect(await resolve(marked.url)).toEqual({ url: marked.url });
    expect(await resolve(storage.url)).toEqual({ url: storage.url });
    expect(Object.keys(draft.doc()!.clones)).toEqual([plain.url]);
  });
});

describe("main's member docs", () => {
  it("list only the docs a draft would fork", async () => {
    const repo = useRepo();
    const { plain, marked, storage } = makeDocs(repo);
    const host = repo.create({ "@patchwork": { type: "notes" } });
    const child = mount(DraftStateProvider, { "doc-url": host.url });

    let list = null as DraftList | null;
    cleanups.push(
      subscribe<any>(child, { type: "draft:list" }, (value) => {
        list = value;
      })
    );
    for (const doc of [plain, marked, storage]) {
      child.dispatchEvent(
        new CustomEvent("patchwork:mounted", {
          detail: { url: doc.url, toolId: "editor" },
          bubbles: true,
        })
      );
    }

    await vi.waitFor(() => {
      expect(list?.main.members.map((m) => m.url)).toEqual([plain.url]);
    });
  });
});
