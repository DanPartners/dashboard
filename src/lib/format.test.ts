import { describe, expect, it } from "vitest";
import { orderLabel } from "./format";

describe("orderLabel", () => {
  it("shows at least four digits (DAN-149)", () => {
    expect(orderLabel(1)).toBe("#0001");
    expect(orderLabel(23)).toBe("#0023");
    expect(orderLabel(9999)).toBe("#9999");
  });

  it("keeps every digit past 9999, so no two orders look the same", () => {
    expect(orderLabel(10000)).toBe("#10000");
    expect(orderLabel(12345)).toBe("#12345");
  });

  it("says the order is waiting for its number until it has one", () => {
    expect(orderLabel(0)).toBe("…");
    expect(orderLabel(0, "Mrs Wong")).toBe("Mrs Wong");
  });
});
