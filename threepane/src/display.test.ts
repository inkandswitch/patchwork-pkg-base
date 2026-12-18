import { describe, expect, test } from "vitest";
import { displayFrom } from "./display";

describe("displayFrom", () => {
  test("&display=minimal in the hash is minimal", () => {
    expect(displayFrom({ hash: "#doc=automerge:abc&display=minimal" })).toBe(
      "minimal"
    );
    expect(displayFrom({ hash: "#display=minimal&doc=automerge:abc" })).toBe(
      "minimal"
    );
  });
  test("so is ?display=minimal in the query", () => {
    expect(
      displayFrom({ hash: "#doc=automerge:abc", search: "?display=minimal" })
    ).toBe("minimal");
  });
  test("anything else is the whole frame", () => {
    expect(displayFrom({ hash: "#doc=automerge:abc" })).toBe("full");
    expect(displayFrom({ hash: "#doc=automerge:abc&display=full" })).toBe(
      "full"
    );
    expect(displayFrom({ hash: "" })).toBe("full");
  });
});
