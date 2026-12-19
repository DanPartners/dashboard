import { describe, expect, it } from "vitest";
import { COUNT_MS, easeOut, prefersReducedMotion, tweenAt } from "./count-up";

describe("figures that count to their new value", () => {
  it("eases out: quick at first, settling at the end", () => {
    expect(easeOut(0)).toBe(0);
    expect(easeOut(1)).toBe(1);
    expect(easeOut(0.5)).toBeGreaterThan(0.5);
    expect(easeOut(-1)).toBe(0);
    expect(easeOut(2)).toBe(1);
  });

  it("passes only through whole numbers and lands exactly on the new value", () => {
    expect(tweenAt(1000, 1550, 0)).toBe(1000);
    const halfway = tweenAt(1000, 1550, COUNT_MS / 2);
    expect(Number.isInteger(halfway)).toBe(true);
    expect(halfway).toBeGreaterThan(1275);
    expect(halfway).toBeLessThan(1550);
    expect(tweenAt(1000, 1550, COUNT_MS)).toBe(1550);
    expect(tweenAt(1000, 1550, COUNT_MS * 3)).toBe(1550);
  });

  it("counts down as smoothly as up, and jumps when there is no time to count", () => {
    const down = tweenAt(900, 300, COUNT_MS / 3);
    expect(down).toBeLessThan(900);
    expect(down).toBeGreaterThan(300);
    expect(tweenAt(900, 300, 10, 0)).toBe(300);
  });

  it("asks for no motion outside a browser", () => {
    expect(prefersReducedMotion()).toBe(false);
  });
});
