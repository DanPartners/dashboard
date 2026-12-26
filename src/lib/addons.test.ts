import { describe, expect, it } from "vitest";
describe("an amount as the owner types it (DAN-211, text 88)", () => {
  it("lets the sign say the kind, whatever the box above says", async () => {
    const { typedAmount } = await import("./addons");
    for (const chosen of ["fixed", "percent"] as const) {
      expect(typedAmount("10%", chosen)).toEqual({ kind: "percent", signed: true, value: 1000 });
      expect(typedAmount("10 %", chosen)).toEqual({ kind: "percent", signed: true, value: 1000 });
      expect(typedAmount("１０％", chosen)).toEqual({ kind: "percent", signed: true, value: 1000 });
      expect(typedAmount("£1.50", chosen)).toEqual({ kind: "fixed", signed: true, value: 150 });
      // Never £10, and never more than the whole bill.
      expect(typedAmount("10p", chosen).value).toBeNull();
      expect(typedAmount("150%", chosen)).toEqual({ kind: "percent", signed: true, value: null });
    }
    expect(typedAmount("10", "fixed")).toEqual({ kind: "fixed", signed: false, value: 1000 });
    expect(typedAmount("10", "percent")).toEqual({ kind: "percent", signed: false, value: 1000 });
    expect(typedAmount("0", "fixed").value).toBeNull();
    expect(typedAmount("1000.01", "fixed").value).toBeNull();
  });

  it("says who meets a charge", async () => {
    const { reachOf } = await import("./addons");
    expect(reachOf({ required: true, auto: true, channels: "both" })).toBe("required");
    expect(reachOf({ required: false, auto: true, channels: "online" })).toBe("auto");
    expect(reachOf({ required: false, auto: false, channels: "both" })).toBe("choice");
    expect(reachOf({ required: true, auto: true, channels: "local" })).toBe("local");
  });
});
