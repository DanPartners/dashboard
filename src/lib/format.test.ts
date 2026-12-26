import { describe, expect, it } from "vitest";
import { closedByDanWords, dayAndClock, formatChange, formatClock, formatCount, formatDay, formatDayRange, formatHour, formatPence, formatPercent, formatPercentChange, NO_VALUE, orderLabel, placedAt } from "./format";
import { copyFor, english } from "./i18n";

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

describe("one format for each kind of figure (DAN-304)", () => {
  const now = new Date("2026-12-26T12:00:00Z");

  it("writes money in pounds as the locale does, the pence always kept", () => {
    expect(formatPence(123450)).toBe("£1,234.50");
    expect(formatPence(500)).toBe("£5.00");
    expect(formatPence(0)).toBe("£0.00");
  });

  it("groups a count's digits and never gives it decimals", () => {
    expect(formatCount(7)).toBe("7");
    expect(formatCount(1234)).toBe("1,234");
    expect(formatCount(0)).toBe("0");
  });

  it("writes a whole percentage as it is given, with nothing worked out again", () => {
    expect(formatPercent(57)).toBe("57%");
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(100)).toBe("100%");
  });

  it("gives a change of money its sign, a true minus for a fall and none for nothing", () => {
    expect(formatChange(150)).toBe("+£1.50");
    expect(formatChange(-123450)).toBe("\u2212£1,234.50");
    expect(formatChange(0)).toBe("£0.00");
  });

  it("gives a change in percent its sign and never says minus nothing", () => {
    expect(formatPercentChange(0.081)).toBe("+8%");
    expect(formatPercentChange(-0.031)).toBe("\u22123%");
    expect(formatPercentChange(-0.004)).toBe("0%");
    expect(formatPercentChange(0)).toBe("0%");
  });

  it("names the month, and the year only when it is not this year, in English and in Chinese", () => {
    expect(formatDay(new Date("2026-12-22T14:16:00Z"), "en", now)).toBe("22\u00a0Dec");
    expect(formatDay(new Date("2025-12-22T14:16:00Z"), "en", now)).toBe("22\u00a0Dec\u00a02025");
    expect(formatDay(new Date("2026-12-22T14:16:00Z"), "zh-Hant", now)).toBe("12月22日");
    expect(formatDay(new Date("2025-12-22T14:16:00Z"), "zh-Hant", now)).toBe("2025年12月22日");
  });

  it("takes the day from the shop's clock in London, not from the reader's", () => {
    expect(formatDay(new Date("2026-07-01T23:30:00Z"), "en", now)).toBe("2\u00a0Jul");
    expect(formatClock(new Date("2026-07-01T23:30:00Z"))).toBe("00:30");
    expect(formatClock(new Date("2026-12-22T14:16:00Z"))).toBe("14:16");
  });

  it("writes an hour of the shop's day as its clock does", () => {
    expect(formatHour(9)).toBe("09:00");
    expect(formatHour(0)).toBe("00:00");
    expect(formatHour(23)).toBe("23:00");
  });

  it("says once what the two ends of a range share", () => {
    const from = new Date("2026-12-21T09:00:00Z");
    expect(formatDayRange(from, new Date("2026-12-27T09:00:00Z"), "en", now)).toBe("21–27\u00a0Dec");
    expect(formatDayRange(from, new Date("2026-12-27T09:00:00Z"), "zh-Hant", now)).toBe("12月21日至27日");
    expect(formatDayRange(from, from, "en", now)).toBe("21\u00a0Dec");
    // Two months are two dates, joined in words: a dash stands only between two numbers.
    expect(formatDayRange(new Date("2026-11-30T09:00:00Z"), new Date("2026-12-06T09:00:00Z"), "en", now)).toBe("30\u00a0Nov to 6\u00a0Dec");
    expect(formatDayRange(new Date("2026-11-30T09:00:00Z"), new Date("2026-12-06T09:00:00Z"), "zh-Hant", now)).toBe("11月30日至12月6日");
    // Another year than this one is said, once where both ends share it.
    expect(formatDayRange(new Date("2025-12-22T09:00:00Z"), new Date("2025-12-28T09:00:00Z"), "en", now)).toBe("22–28\u00a0Dec\u00a02025");
    expect(formatDayRange(new Date("2025-12-22T09:00:00Z"), new Date("2025-12-28T09:00:00Z"), "zh-Hant", now)).toBe("2025年12月22日至28日");
    expect(formatDayRange(new Date("2025-12-29T09:00:00Z"), new Date("2026-01-04T09:00:00Z"), "en", now)).toBe("29\u00a0Dec\u00a02025 to 4\u00a0Jan");
  });

  it("has one mark for a value that is not there", () => {
    expect(NO_VALUE).toBe("–");
  });
});

describe("a price as a person types it (DAN-211, text 36)", () => {
  it("reads full-width figures, spaces, the pound sign and a comma before the pence", async () => {
    const { parsePoundsToPence } = await import("./format");
    expect(["7.50", "７.５０", "７．５", "3,50", "2,5", "£ 2.50", " £2.50 ", "0"].map(parsePoundsToPence)).toEqual([750, 750, 750, 350, 250, 250, 250, 0]);
  });

  it("never reads 1,000 as £1, and says no to what is not a price", async () => {
    const { parsePoundsToPence } = await import("./format");
    for (const typed of ["1,000", "7元", "7.", ".5", "2.505", "-1", "1000.01", "2.50 pounds", "10p", ""]) expect(parsePoundsToPence(typed), typed).toBeNull();
    expect(parsePoundsToPence("1000")).toBe(100_000);
  });
});

describe("when Dan closed the shop (DAN-211, text 48)", () => {
  const en = (key: "closedByDan" | "closedByDanOn") => english(key);
  const zh = (key: "closedByDan" | "closedByDanOn") => copyFor("zh-Hant", key);
  it("says the time alone for today, and the day before it otherwise", () => {
    const since = "2026-12-24T00:24:00Z";
    expect(closedByDanWords(since, Date.parse("2026-12-24T09:00:00Z"), en, "en")).toBe("Dan closed the shop at 00:24: no dashboard was open for 5 minutes.");
    expect(closedByDanWords(since, Date.parse("2026-12-26T21:30:00Z"), en, "en")).toBe("Dan closed the shop on 24\u00a0Dec at 00:24: no dashboard was open for 5 minutes.");
    expect(closedByDanWords(since, Date.parse("2026-12-26T21:30:00Z"), zh, "zh-Hant")).toContain("Dan \u65BC 12\u670824\u65E5 00:24");
    // Closed just before midnight, read just after: the day is shown.
    expect(closedByDanWords("2026-12-23T23:58:00Z", Date.parse("2026-12-24T00:01:00Z"), en, "en")).toContain("on 23\u00a0Dec at 23:58");
  });
});
