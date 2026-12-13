import { beforeAll, describe, expect, it } from "vitest";
import { Repo, initSubduction } from "@automerge/automerge-repo";
import { Automerge } from "@automerge/automerge-repo/slim";
import runTask from "./task";
import type { HistoryGroupingsDoc } from "../types";

beforeAll(() => initSubduction());

type Source = { "@patchwork": { type: string; history?: string }; text: string };

describe("the history grouping task", () => {
  it("makes the history doc through ctx.repo, links it, and groups the changes", async () => {
    const repo = new Repo();
    const source = repo.create<Source>({ "@patchwork": { type: "essay" }, text: "" });
    source.change((d) => (d.text = "hello"));
    source.change((d) => (d.text = "hello world"));

    const before = Automerge.getHeads(source.doc());

    await runTask(source.url, { repo });

    const historyUrl = source.doc()["@patchwork"].history;
    expect(historyUrl).toBeDefined();
    const history = (await repo.find<HistoryGroupingsDoc>(historyUrl as any)).doc();
    // the heads it grouped up to: the source as it read it, before its own
    // change linking the history doc
    expect(history.heads).toEqual(before);
    const groups = Object.values(history.groupings);
    expect(groups).toHaveLength(1);
    expect(groups[0].items.length).toBeGreaterThan(0);
  });
});
