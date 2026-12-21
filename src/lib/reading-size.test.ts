import { describe, expect, it } from "vitest";
import { isLargeReading, normalizeReadingSize, readingScale, stepReadingSize } from "./reading-size";
import { normalizePersisted } from "./storage";

describe("reading size (RK, 21 Dec 2026, DAN-184)", () => {
  it("has four steps, the second the size the dashboard was drawn at", () => {
    expect([0, 1, 2, 3].map((step) => readingScale(step as 0 | 1 | 2 | 3))).toEqual([93.75, 100, 112.5, 125]);
  });

  it("steps one at a time and stops at each end", () => {
    expect(stepReadingSize(1, 1)).toBe(2);
    expect(stepReadingSize(2, 1)).toBe(3);
    expect(stepReadingSize(3, 1)).toBe(3);
    expect(stepReadingSize(1, -1)).toBe(0);
    expect(stepReadingSize(0, -1)).toBe(0);
  });

  it("reads anything but one of its steps as the standard size", () => {
    expect(normalizeReadingSize(3)).toBe(3);
    expect(normalizeReadingSize(0)).toBe(0);
    for (const odd of [undefined, null, "2", 4, -1, 1.5, Number.NaN]) expect(normalizeReadingSize(odd)).toBe(1);
  });

  it("counts only the two steps above standard as large", () => {
    expect([0, 1, 2, 3].map((step) => isLargeReading(step as 0 | 1 | 2 | 3))).toEqual([false, false, true, true]);
  });

  it("is kept on the device, standard until changed", () => {
    expect(normalizePersisted({}).readingSize).toBe(1);
    expect(normalizePersisted({ readingSize: 3 }).readingSize).toBe(3);
    expect(normalizePersisted({ readingSize: 9 }).readingSize).toBe(1);
  });
});
