import { describe, expect, it } from "vitest";
import { isLateInTheUk } from "./late-food";

describe("the hours an owner is told about a late food licence (DAN-288)", () => {
  it("runs from 10pm to 5am", () => {
    expect(isLateInTheUk(new Date("2026-12-25T21:59:59Z"))).toBe(false);
    expect(isLateInTheUk(new Date("2026-12-25T22:00:00Z"))).toBe(true);
    expect(isLateInTheUk(new Date("2026-12-26T00:00:00Z"))).toBe(true);
    expect(isLateInTheUk(new Date("2026-12-26T04:59:59Z"))).toBe(true);
    expect(isLateInTheUk(new Date("2026-12-26T05:00:00Z"))).toBe(false);
  });

  it("goes by the UK's own clock in summer", () => {
    expect(isLateInTheUk(new Date("2026-07-01T20:59:59Z"))).toBe(false);
    expect(isLateInTheUk(new Date("2026-07-01T21:00:00Z"))).toBe(true);
    expect(isLateInTheUk(new Date("2026-07-02T04:00:00Z"))).toBe(false);
  });
});
