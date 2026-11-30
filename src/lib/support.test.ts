import { describe, expect, it } from "vitest";
import { minutesLeft } from "./support";

describe("a support session's time left", () => {
  it("counts whole minutes up, and never below none", () => {
    const now = Date.parse("2026-11-30T12:00:00Z");
    expect(minutesLeft("2026-11-30T12:30:00Z", now)).toBe(30);
    expect(minutesLeft("2026-11-30T12:00:20Z", now)).toBe(1);
    expect(minutesLeft("2026-11-30T11:59:00Z", now)).toBe(0);
    expect(minutesLeft("not a time", now)).toBe(0);
  });
});
