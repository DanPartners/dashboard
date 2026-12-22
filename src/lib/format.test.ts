import { describe, expect, it } from "vitest";
import { dayAndClock, orderLabel, placedAt } from "./format";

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

describe("dayAndClock (DAN-190)", () => {
  it("writes the day before the month, as the UK does", () => {
    expect(dayAndClock("2026-12-22T14:16:00Z", "en")).toBe("22 Dec 14:16");
  });

  it("goes by London's day and clock, whatever the device's", () => {
    // 23:30 UTC on 1 July is 00:30 on 2 July in London.
    expect(dayAndClock("2026-07-01T23:30:00Z", "en")).toBe("2 Jul 00:30");
  });

  it("is written out in Chinese for a Chinese screen", () => {
    expect(dayAndClock("2026-12-22T14:16:00Z", "zh-Hant")).toBe("12月22日 14:16");
  });
});

describe("placedAt (DAN-172)", () => {
  const now = Date.parse("2026-12-20T20:31:00Z");

  it("is the time alone for an order placed today", () => {
    expect(placedAt("2026-12-20T20:14:00Z", now, "en")).toBe("20:14");
  });

  it("names the day for an order from another day", () => {
    expect(placedAt("2026-12-18T20:14:00Z", now, "en")).toBe("18 Dec 20:14");
  });

  it("goes by London's day and clock, not UTC's", () => {
    // 23:30 UTC on 1 July is 00:30 on 2 July in London.
    expect(placedAt("2026-07-01T23:30:00Z", Date.parse("2026-07-02T08:00:00Z"), "en")).toBe("00:30");
    // 22:50 UTC is 23:50 on 1 July in London; ten minutes later it is 2 July there.
    expect(placedAt("2026-07-01T22:50:00Z", Date.parse("2026-07-01T23:05:00Z"), "en")).toBe("1 Jul 23:50");
  });

  it("names the day in Chinese for a Chinese screen", () => {
    expect(placedAt("2026-12-18T20:14:00Z", now, "zh-Hant")).toBe("12月18日 20:14");
  });
});
