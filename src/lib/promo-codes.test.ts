import { describe, expect, it } from "vitest";
import { DanError } from "./errors";
import { english } from "./i18n";
import { canonicalCode, codeTerms, dayText, fromForm, offText, stateText, toForm, type PromoCode, type PromoForm } from "./promo-codes";

const code = (over: Partial<PromoCode> = {}): PromoCode => ({
  id: "c1",
  code: "LUNCH10",
  kind: "percent",
  value: 1000,
  minPence: null,
  startsOn: null,
  endsOn: null,
  maxUses: null,
  maxUsesPerCustomer: null,
  ways: ["collection", "delivery", "eat_in"],
  paused: false,
  used: 0,
  usesLeft: null,
  state: "live",
  created: "2026-12-10T10:00:00.000Z",
  ...over,
});

/** The code the form is refused with, or "ok". */
function refused(change: Partial<PromoForm>): string {
  try {
    fromForm({ ...toForm(null, []), code: "LUNCH10", amount: "10", ...change });
    return "ok";
  } catch (error) {
    return error instanceof DanError ? error.code : "thrown";
  }
}

describe("promo codes (DAN-67)", () => {
  it("keeps a code in capitals: 3 to 20 letters and numbers, spaces dropped", () => {
    expect(canonicalCode(" lunch 10 ")).toBe("LUNCH10");
    expect(canonicalCode("AB")).toBeNull();
    expect(canonicalCode("A".repeat(21))).toBeNull();
    expect(canonicalCode("LUNCH-10")).toBeNull();
    expect(canonicalCode("ÉTÉ10")).toBeNull();
  });

  it("starts a new code as a percentage, for the ways the shop takes orders, or all three", () => {
    expect(toForm(null, ["collection"])).toMatchObject({ id: null, kind: "percent", ways: ["collection"] });
    expect(toForm(null, []).ways).toEqual(["collection", "delivery", "eat_in"]);
  });

  it("reads the owner's form by the cloud's rules", () => {
    expect(fromForm({ ...toForm(null, ["delivery", "collection"]), code: "lunch10", amount: "12.5", minimum: "15", startsOn: "2026-12-12", endsOn: "2026-12-31", maxUses: "100", maxUsesPerCustomer: "1" })).toEqual({
      id: null,
      code: "LUNCH10",
      kind: "percent",
      value: 1250,
      minPence: 1500,
      startsOn: "2026-12-12",
      endsOn: "2026-12-31",
      maxUses: 100,
      maxUsesPerCustomer: 1,
      // In the cloud's order.
      ways: ["collection", "delivery"],
    });
    expect(fromForm({ ...toForm(null, []), code: "FIVEOFF", kind: "fixed", amount: "£5" })).toMatchObject({ kind: "fixed", value: 500, minPence: null, maxUses: null });
    expect(refused({ code: "AB" })).toBe("promo_code_format");
    expect(refused({ amount: "0" })).toBe("promo_percent");
    expect(refused({ amount: "0.01" })).toBe("ok");
    expect(refused({ amount: "100" })).toBe("ok");
    expect(refused({ amount: "100.01" })).toBe("promo_percent");
    expect(refused({ kind: "fixed", amount: "0.01" })).toBe("ok");
    expect(refused({ kind: "fixed", amount: "500" })).toBe("ok");
    expect(refused({ kind: "fixed", amount: "500.01" })).toBe("promo_fixed");
    expect(refused({ kind: "fixed", amount: "lots" })).toBe("promo_fixed");
    expect(refused({ minimum: "0" })).toBe("promo_minimum");
    expect(refused({ minimum: "501" })).toBe("promo_minimum");
    expect(refused({ startsOn: "2026-12-31", endsOn: "2026-12-01" })).toBe("promo_dates");
    expect(refused({ startsOn: "2026-12-01", endsOn: "2026-12-01" })).toBe("ok");
    expect(refused({ startsOn: "12/12/2026" })).toBe("invalid");
    expect(refused({ maxUses: "0" })).toBe("promo_limit");
    expect(refused({ maxUsesPerCustomer: "1.5" })).toBe("promo_limit");
    expect(refused({ ways: [] })).toBe("promo_ways");
  });

  it("turns a saved code back into the same form", () => {
    const saved = code({ kind: "fixed", value: 250, minPence: 1000, startsOn: "2026-12-12", maxUses: 50, ways: ["eat_in"] });
    const form = toForm(saved, ["collection"]);
    expect(form).toMatchObject({ id: "c1", amount: "2.50", minimum: "10.00", startsOn: "2026-12-12", endsOn: "", maxUses: "50", maxUsesPerCustomer: "", ways: ["eat_in"] });
    expect(fromForm(form)).toMatchObject({ id: "c1", code: "LUNCH10", kind: "fixed", value: 250, minPence: 1000, maxUses: 50, ways: ["eat_in"] });
    expect(toForm(code({ value: 1250 }), []).amount).toBe("12.5");
  });

  it("says what a code takes off, what it asks of an order and how it stands", () => {
    expect(offText(code())).toBe("10%");
    expect(offText(code({ kind: "fixed", value: 200 }))).toBe("£2.00");
    expect(codeTerms(code(), english, "en")).toEqual([]);
    expect(
      codeTerms(code({ minPence: 1500, startsOn: "2026-12-12", endsOn: "2026-12-31", ways: ["collection", "eat_in"], maxUses: 100, maxUsesPerCustomer: 1 }), english, "en"),
    ).toEqual(["Spend £15.00 or more", "From 12 Dec 2026", "Until 31 Dec 2026", "Collection, Eat in", "100 uses in all", "1 per customer"]);
    // A shop that takes collection only: a code for collection leaves nothing out, so its ways go unsaid.
    expect(codeTerms(code({ ways: ["collection"] }), english, "en", ["collection"])).toEqual([]);
    expect(codeTerms(code({ ways: ["collection"] }), english, "en", ["collection", "delivery"])).toEqual(["Collection"]);
    expect(stateText(code({ state: "scheduled", startsOn: "2026-12-12" }), english, "en")).toBe("Starts 12 Dec 2026");
    expect(stateText(code({ state: "used_up" }), english, "en")).toBe("Used up");
    expect(dayText("2026-12-12", "zh-Hant")).toContain("12");
    expect(dayText("not a day", "en")).toBe("not a day");
  });
});
