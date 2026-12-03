import { describe, expect, it } from "vitest";
import { leftFrom, present } from "./use-presence";

const id = (row: string) => row;

describe("rows that come and go (DAN-113)", () => {
  it("remembers where each row that left stood", () => {
    expect(leftFrom(["a", "b", "c", "d"], ["a", "d"], id)).toEqual([
      { item: "b", before: "d" },
      { item: "c", before: "d" },
    ]);
    expect(leftFrom(["a", "b"], ["a"], id)).toEqual([{ item: "b", before: null }]);
    expect(leftFrom(["a", "b"], ["b", "a", "c"], id)).toEqual([]);
  });

  it("shows a leaving row where it stood, and marks the new ones", () => {
    const shown = present(["n", "a", "d"], leftFrom(["a", "b", "d"], ["n", "a", "d"], id), new Set(["n"]), id);
    expect(shown.map((row) => [row.id, row.arriving, row.leaving])).toEqual([
      ["n", true, false],
      ["a", false, false],
      ["b", false, true],
      ["d", false, false],
    ]);
  });

  it("puts a leaving row last when the row after it has gone too, and drops one that came back", () => {
    const gone = [
      { item: "x", before: "y" },
      { item: "a", before: null },
    ];
    expect(present(["a", "b"], gone, new Set(), id).map((row) => [row.id, row.leaving])).toEqual([
      ["a", false],
      ["b", false],
      ["x", true],
    ]);
  });
});
