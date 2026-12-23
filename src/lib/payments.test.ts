import { describe, expect, it } from "vitest";
import { dealSentences, feeText, percentText, sameDeal, squareReturn, withoutSquareReturn, type DealCopy } from "./payments";
import { copyFor, english } from "./i18n";

describe("Dan's deal on the Payments page", () => {
  it("writes the share as people say it", () => {
    expect(percentText(300)).toBe("3");
    expect(percentText(250)).toBe("2.5");
    expect(percentText(125)).toBe("1.25");
  });

  it("tells a changed deal from the accepted one", () => {
    const standard = { freeCardOrders: 100, percentBp: 300, capPence: 100 };
    expect(sameDeal(standard, { ...standard })).toBe(true);
    expect(sameDeal(standard, { ...standard, freeCardOrders: 50 })).toBe(false);
    expect(sameDeal(standard, null)).toBe(false);
  });
});

describe("Dan's deal in words (DAN-41)", () => {
  const copy = (key: DealCopy) => english(key);
  const fromStripe = { freeCardOrders: 0, percentBp: 50, fixedPence: 10, capPence: 100, offerOrdersPerMonth: 100, offerMonths: 6 };

  it("says the deal from Stripe: the launch offer, then 0.5% + 10p capped at £1", () => {
    expect(feeText(fromStripe)).toBe("0.5% + 10p");
    expect(dealSentences(fromStripe, copy, "27 May 2027")).toBe(
      "Launch offer: your first 100 orders paid online each month are free of any Dan fee, until 27 May 2027. Otherwise, Dan's fee is 0.5% + 10p on each order paid online, at most £1.00.",
    );
    expect(dealSentences(fromStripe, copy, null)).toContain("for your first 6 months.");
  });

  it("says the same in written Chinese, with no space between the sentences", () => {
    expect(dealSentences(fromStripe, (key) => copyFor("zh-Hant", key), "2027年5月27日")).toBe(
      "開業優惠：每月首 100 張網上付款的訂單不收 Dan 的費用，直至 2027年5月27日。其他網上付款的訂單，Dan 的費用為每張 0.5% + 10p，最多 £1.00。",
    );
  });

  it("says a deal accepted before as it always did", () => {
    expect(dealSentences({ freeCardOrders: 100, percentBp: 300, capPence: 100 }, copy, null)).toBe(
      "Your first 100 orders paid online are free of any Dan fee. After that, Dan's fee is 3% on each order paid online, at most £1.00.",
    );
    expect(dealSentences({ freeCardOrders: 0, percentBp: 250, capPence: 150 }, copy, null)).toBe("Dan's fee is 2.5% on each order paid online, at most £1.50.");
  });

  it("tells a new deal from the old one by every part", () => {
    const old = { freeCardOrders: 100, percentBp: 300, capPence: 100 };
    expect(sameDeal(old, { ...old, fixedPence: 0, offerOrdersPerMonth: 0, offerMonths: 0 })).toBe(true);
    expect(sameDeal(fromStripe, { ...fromStripe, fixedPence: 20 })).toBe(false);
    expect(sameDeal(fromStripe, { ...fromStripe, offerMonths: 3 })).toBe(false);
  });
});

describe("coming back from Square (DAN-243)", () => {
  it("reads how it went from the address", () => {
    expect(squareReturn("?square=finish&squareKey=abc")).toEqual({ how: "finish", key: "abc" });
    expect(squareReturn("?square=denied")).toEqual({ how: "denied" });
    expect(squareReturn("?square=expired")).toEqual({ how: "expired" });
    expect(squareReturn("?square=failed")).toEqual({ how: "failed" });
    // A finish with nothing to finish it with.
    expect(squareReturn("?square=finish")).toEqual({ how: "failed" });
    expect(squareReturn("")).toBeNull();
    expect(squareReturn("?square=something")).toBeNull();
  });

  it("leaves no key in the address, and keeps the rest of it", () => {
    expect(withoutSquareReturn("/shop/setup", "?square=finish&squareKey=abc")).toBe("/shop/setup");
    expect(withoutSquareReturn("/shop/setup", "?from=menu&square=denied")).toBe("/shop/setup?from=menu");
  });
});
