import { describe, expect, it } from "vitest";
import { travelMs } from "./use-board-travel";

describe("travelMs (DAN-57)", () => {
  it("keeps every trip within the app's pace: quick for a nudge, a little longer across the board", () => {
    expect(travelMs(0)).toBe(220);
    expect(travelMs(300)).toBe(285);
    expect(travelMs(600)).toBe(350);
    // Never slower than 350ms, however far, and never thrown by a bad distance.
    expect(travelMs(5000)).toBe(350);
    expect(travelMs(-20)).toBe(220);
  });
});
