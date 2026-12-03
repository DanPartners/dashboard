import { describe, expect, it } from "vitest";
import { travelMs } from "./use-board-travel";

describe("travelMs (DAN-57, DAN-113)", () => {
  it("carries a ticket to another column at the hero demo's pace: 0.75s to the next, up to 0.9s across the board", () => {
    expect(travelMs(0)).toBe(750);
    expect(travelMs(450)).toBe(825);
    expect(travelMs(900)).toBe(900);
    // Never slower than the demo's 0.9s, however far, and never thrown by a bad distance.
    expect(travelMs(5000)).toBe(900);
    expect(travelMs(-20)).toBe(750);
  });
});
