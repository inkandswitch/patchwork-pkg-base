import { describe, expect, it } from "vitest";
import * as Automerge from "@automerge/automerge";
import type { RecordsDiff, TLRecord } from "@tldraw/tldraw";
import type { TLDrawDoc } from "../datatype.ts";
import { applyTLStoreChangesToAutomerge } from "./TLStoreToAutomerge.ts";

const shape = (props: object) => ({ id: "shape:a", typeName: "shape", props }) as unknown as TLRecord;
const diff = (changes: Record<string, object>) =>
  ({ added: {}, updated: {}, removed: {}, ...changes }) as unknown as RecordsDiff<TLRecord>;

describe("applyTLStoreChangesToAutomerge", () => {
  it("leaves out a prop set to undefined, and deletes it once it's set", () => {
    let doc = Automerge.from<TLDrawDoc>({ store: {} } as unknown as TLDrawDoc);
    const before = shape({ toolId: "", packageUrl: undefined });
    doc = Automerge.change(doc, (d) => applyTLStoreChangesToAutomerge(d, diff({ added: { [before.id]: before } })));
    expect((doc.store as any)["shape:a"].props).toEqual({ toolId: "" });

    const pinned = shape({ toolId: "md", packageUrl: "automerge:pkg" });
    doc = Automerge.change(doc, (d) =>
      applyTLStoreChangesToAutomerge(d, diff({ updated: { [pinned.id]: [before, pinned] } })),
    );
    expect((doc.store as any)["shape:a"].props).toEqual({ toolId: "md", packageUrl: "automerge:pkg" });

    const cleared = shape({ toolId: "md", packageUrl: undefined });
    doc = Automerge.change(doc, (d) =>
      applyTLStoreChangesToAutomerge(d, diff({ updated: { [cleared.id]: [pinned, cleared] } })),
    );
    expect((doc.store as any)["shape:a"].props).toEqual({ toolId: "md" });
  });
});
