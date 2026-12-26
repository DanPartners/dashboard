import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BOARD } from "./board";
import { GraphQLDanClient } from "./graphql-client";
import { MockDanServer } from "./testing/mock-server";
import {
  againstLastWeek,
  busiestHour,
  coversRange,
  fetchRangeOrders,
  liveSales,
  MIN_HOURS,
  mergeOrders,
  ORDER_BOARD_LIMIT,
  paymentShareOf,
  paymentTotals,
  percentages,
  periodAfter,
  periodSales,
  periodWindow,
  rangeDays,
  ringArcs,
  statusCounts,
  summarizeSales,
  takingsByDay,
  takingsByHour,
  weekDays,
} from "./sales";
import { SAMPLE_PREFIX } from "./samples";
import type { Order, OrderPayment } from "./types";

/** Saturday 19 December 2026, 14:20 in London (GMT). */
const NOW = new Date("2026-12-19T14:20:00Z");

let next = 0;
function order(patch: Partial<Order> = {}): Order {
  next += 1;
  return {
    id: `o${next}`,
    number: next,
    createdAt: "2026-12-19T12:05:00Z",
    source: "online",
    fulfilment: "collection",
    status: "new",
    customerName: "",
    phone: "",
    address: "",
    notes: "",
    lines: [{ itemId: "i1", number: 1, nameEn: "Takoyaki", nameZh: "章魚燒", qty: 1, unitPricePence: 500, kind: "item", components: [] }],
    totalPence: 500,
    payment: { method: "card", status: "paid" },
    ...patch,
  };
}

const pay = (method: OrderPayment["method"], status: OrderPayment["status"]): OrderPayment => ({ method, status });

describe("the Sales page's figures, live", () => {
  it("leaves cancelled orders out of the takings, as the cloud's rules do", () => {
    const kept = order({ totalPence: 700 });
    const cancelled = order({ status: "cancelled", totalPence: 900 });
    const sales = summarizeSales([kept, cancelled], "today", NOW);
    expect(sales.orderCount).toBe(1);
    expect(sales.totalPence).toBe(700);
    expect(sales.averagePence).toBe(700);
    expect(sales.topItems).toEqual([{ number: 1, nameEn: "Takoyaki", nameZh: "章魚燒", qty: 1, totalPence: 500 }]);
  });

  it("puts each order where the board has it: To pay in New, then each step, and cancelled", () => {
    const counts = statusCounts(
      [
        order({ status: "new", payment: pay("at_shop", "due") }),
        order({ status: "new" }),
        order({ status: "preparing" }),
        order({ status: "ready" }),
        order({ status: "ready" }),
        order({ status: "completed", payment: pay("at_shop", "paid") }),
        order({ status: "cancelled", payment: pay("at_shop", "due") }),
      ],
      DEFAULT_BOARD,
    );
    expect(counts).toEqual({ to_pay: 1, new: 1, preparing: 1, ready: 2, completed: 1, cancelled: 1 });
  });

  it("counts a table's order in New as New where tables pay at the end, as the board has it (DAN-239)", () => {
    const orders = [order({ status: "new", fulfilment: "eat_in", payment: pay("at_shop", "due") }), order({ status: "new", payment: pay("at_shop", "due") })];
    expect(statusCounts(orders, DEFAULT_BOARD, true)).toMatchObject({ to_pay: 1, new: 1 });
    expect(statusCounts(orders, DEFAULT_BOARD, false)).toMatchObject({ to_pay: 2, new: 0 });
    // What is still to pay in money does not depend on it.
    expect(liveSales(orders, "today", NOW, DEFAULT_BOARD, true).payment).toEqual(liveSales(orders, "today", NOW, DEFAULT_BOARD, false).payment);
  });

  it("says how the takings were paid, and what is still to pay", () => {
    expect(paymentShareOf({ payment: pay("card", "paid") })).toBe("card");
    // Every way of paying online is one figure (DAN-244).
    expect(paymentShareOf({ payment: { ...pay("card", "paid"), onlineWay: "pay_by_bank" } })).toBe("card");
    expect(paymentShareOf({ payment: pay("bank_transfer", "paid") })).toBe("bank_transfer");
    expect(paymentShareOf({ payment: pay("at_shop", "paid") })).toBe("in_person");
    expect(paymentShareOf({ payment: pay("at_shop", "due") })).toBe("to_pay");
    expect(paymentShareOf({ payment: null })).toBe("none");
    const totals = paymentTotals([
      order({ totalPence: 1000, payment: pay("card", "paid") }),
      order({ totalPence: 250, payment: pay("at_shop", "paid") }),
      order({ totalPence: 300, payment: pay("at_shop", "due") }),
      order({ totalPence: 400, payment: pay("bank_transfer", "paid") }),
      order({ totalPence: 900, status: "cancelled", payment: pay("card", "paid") }),
    ]);
    expect(totals).toEqual({ card: 1000, bank_transfer: 400, in_person: 250, to_pay: 300, none: 0 });
  });

  it("gives whole percentages that always add up to 100", () => {
    expect(percentages([1, 1, 1])).toEqual([34, 33, 33]);
    expect(percentages([2, 1, 0])).toEqual([67, 33, 0]);
    expect(percentages([0, 0])).toEqual([0, 0]);
    const many = percentages([7, 13, 29, 3, 1, 47]);
    expect(many.reduce((sum, value) => sum + value, 0)).toBe(100);
  });

  it("lays a ring's slices end to end, with paper between them only when there are two or more", () => {
    expect(ringArcs([1], 100, 2)).toEqual([{ start: 0, length: 100 }]);
    expect(ringArcs([1, 0, 1], 100, 2)).toEqual([
      { start: 1, length: 48 },
      { start: 51, length: 0 },
      { start: 51, length: 48 },
    ]);
    expect(ringArcs([0, 0], 100, 2)).toEqual([
      { start: 0, length: 0 },
      { start: 0, length: 0 },
    ]);
  });

  it("draws today hour by hour in London time, up to this hour, at least eight hours wide", () => {
    const bars = takingsByHour(
      [
        order({ createdAt: "2026-12-19T12:05:00Z", totalPence: 500 }),
        order({ createdAt: "2026-12-19T12:40:00Z", totalPence: 250 }),
        order({ createdAt: "2026-12-19T14:01:00Z", totalPence: 800 }),
        order({ createdAt: "2026-12-19T13:00:00Z", totalPence: 999, status: "cancelled" }),
        order({ createdAt: "2026-12-18T14:00:00Z", totalPence: 300 }),
      ],
      NOW,
    );
    expect(bars).toHaveLength(MIN_HOURS);
    expect(bars[0].key).toBe("7");
    expect(bars.at(-1)).toEqual({ key: "14", pence: 800, orders: 1, current: true, ahead: false });
    expect(bars.find((bar) => bar.key === "12")).toMatchObject({ pence: 750, orders: 2 });
    expect(bars.find((bar) => bar.key === "13")).toMatchObject({ pence: 0, orders: 0 });
  });

  it("starts the hours at the first order on a long day, and fills a short night with the hours to come", () => {
    const long = takingsByHour([order({ createdAt: "2026-12-19T03:30:00Z" })], NOW);
    expect(long[0].key).toBe("3");
    expect(long).toHaveLength(12);
    const early = takingsByHour([], new Date("2026-12-19T01:10:00Z"));
    expect(early.map((bar) => bar.key)).toEqual(["0", "1", "2", "3", "4", "5", "6", "7"]);
    expect(early.filter((bar) => bar.ahead).map((bar) => bar.key)).toEqual(["2", "3", "4", "5", "6", "7"]);
  });

  it("draws the week Monday to Sunday, today in the accent and the days to come empty", () => {
    expect(weekDays(NOW)).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
    expect(rangeDays("week", NOW)).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"]);
    expect(rangeDays("today", NOW)).toEqual(["2026-12-19"]);
    const bars = takingsByDay([order({ createdAt: "2026-12-15T10:00:00Z", totalPence: 1200 }), order({ totalPence: 300 })], NOW);
    expect(bars.map((bar) => bar.pence)).toEqual([0, 1200, 0, 0, 0, 300, 0]);
    expect(bars[5]).toMatchObject({ current: true, ahead: false });
    expect(bars[6]).toMatchObject({ current: false, ahead: true });
  });

  it("knows when the board's newest 200 orders hold the whole range, a demo's samples apart", () => {
    const few = Array.from({ length: 5 }, () => order());
    expect(coversRange(few, "week", NOW)).toBe(true);
    const busy = Array.from({ length: ORDER_BOARD_LIMIT }, () => order({ createdAt: "2026-12-19T09:00:00Z" }));
    expect(coversRange(busy, "today", NOW)).toBe(false);
    expect(coversRange([...busy.slice(1), order({ createdAt: "2026-12-18T20:00:00Z" })], "today", NOW)).toBe(true);
    expect(coversRange([...busy.slice(1), order({ createdAt: "2026-12-18T20:00:00Z" })], "week", NOW)).toBe(false);
    const samples = Array.from({ length: 4 }, (_, index) => order({ id: `${SAMPLE_PREFIX}${index}` }));
    expect(coversRange([...busy.slice(4), ...samples], "today", NOW)).toBe(true);
  });

  it("takes no old order that is still open, or was finished meanwhile, as proof of the whole day (DAN-211, text 67)", () => {
    const busy = Array.from({ length: ORDER_BOARD_LIMIT }, () => order({ createdAt: "2026-12-19T09:00:00Z" }));
    // The board sends every older open order after its newest 200: the day's own orders may still go on past them.
    const open = order({ createdAt: "2026-12-10T20:00:00Z", status: "preparing" });
    expect(coversRange([...busy, open], "today", NOW)).toBe(false);
    // Finished while the page is open, it comes in over the live line as Completed: it proves nothing either.
    expect(coversRange([...busy, { ...open, status: "completed" as const }], "today", NOW)).toBe(false);
    // An older one among the newest 200 does.
    expect(coversRange([...busy.slice(1), order({ createdAt: "2026-12-18T20:00:00Z" }), open], "today", NOW)).toBe(true);
  });

  it("keeps the live copy of an order over the one fetched from the order list", () => {
    const fetched = order({ status: "new" });
    const older = order();
    const merged = mergeOrders([fetched, older], [{ ...fetched, status: "ready" }]);
    expect(merged).toHaveLength(2);
    expect(merged.find((entry) => entry.id === fetched.id)?.status).toBe("ready");
  });

  it("moves with the board: a new order, a payment and a step along each change the figures", () => {
    const first = order({ status: "new", payment: pay("at_shop", "due"), totalPence: 600 });
    let orders = [first];
    let sales = liveSales(orders, "today", NOW);
    expect(sales.summary.totalPence).toBe(600);
    expect(sales.status.to_pay).toBe(1);
    expect(sales.payment.to_pay).toBe(600);

    orders = [{ ...first, payment: pay("at_shop", "paid") }];
    sales = liveSales(orders, "today", NOW);
    expect(sales.status).toMatchObject({ to_pay: 0, new: 1 });
    expect(sales.payment).toMatchObject({ to_pay: 0, in_person: 600 });

    orders = [order({ createdAt: "2026-12-19T14:15:00Z", totalPence: 450 }), { ...orders[0], status: "preparing" }];
    sales = liveSales(orders, "today", NOW);
    expect(sales.placed).toBe(2);
    expect(sales.summary.totalPence).toBe(1050);
    expect(sales.status).toMatchObject({ new: 1, preparing: 1 });
    expect(sales.bars.at(-1)).toMatchObject({ key: "14", pence: 450 });
  });

  it("finds the busiest hour by its orders, not its takings, in London time (DAN-224)", () => {
    const lunch = [
      order({ createdAt: "2026-12-19T12:05:00Z", totalPence: 500 }),
      order({ createdAt: "2026-12-19T12:40:00Z", totalPence: 250 }),
      order({ createdAt: "2026-12-19T14:01:00Z", totalPence: 9000 }),
      order({ createdAt: "2026-12-19T14:02:00Z", status: "cancelled" }),
      order({ createdAt: "2026-12-19T14:03:00Z", status: "cancelled" }),
    ];
    expect(busiestHour(lunch)).toEqual({ day: "2026-12-19", hour: 12, orders: 2, pence: 750 });
    // Two hours with as many orders: the one that took more, then the earlier.
    const even = [order({ createdAt: "2026-12-19T11:00:00Z", totalPence: 400 }), order({ createdAt: "2026-12-19T13:00:00Z", totalPence: 900 })];
    expect(busiestHour(even)).toMatchObject({ hour: 13 });
    expect(busiestHour([order({ createdAt: "2026-12-19T13:00:00Z" }), order({ createdAt: "2026-12-19T11:00:00Z" })])).toMatchObject({ hour: 11 });
    // Summer time: 17:30 UTC is 18:30 in London. The same hour of two days is two hours of the week.
    const week = [order({ createdAt: "2026-07-14T17:30:00Z" }), order({ createdAt: "2026-07-14T17:50:00Z" }), order({ createdAt: "2026-07-15T17:30:00Z" })];
    expect(busiestHour(week)).toMatchObject({ day: "2026-07-14", hour: 18, orders: 2 });
    expect(busiestHour([])).toBeNull();
    expect(busiestHour([order({ status: "cancelled" })])).toBeNull();
  });

  it("says how the takings stand against last week's by this time, and never as a rise from nothing (DAN-224)", () => {
    const then = { orderCount: 4, totalPence: 5000 };
    expect(againstLastWeek(6250, then)).toEqual({ kind: "up", byPence: 1250, thenPence: 5000 });
    expect(againstLastWeek(4100, then)).toEqual({ kind: "down", byPence: 900, thenPence: 5000 });
    expect(againstLastWeek(5000, then)).toEqual({ kind: "same", thenPence: 5000 });
    // Last week had no order by this time, and the shop had none at all by then: two different answers.
    expect(againstLastWeek(6250, { orderCount: 0, totalPence: 0 })).toEqual({ kind: "none_then" });
    expect(againstLastWeek(6250, null)).toEqual({ kind: "first_week" });
  });

  it("knows the day of the week in London, for last week's same day (DAN-224)", () => {
    expect(liveSales([], "today", NOW).weekday).toBe(6);
    // 23:30 UTC on a summer Sunday is already Monday in London.
    expect(liveSales([], "today", new Date("2026-07-12T23:30:00Z")).weekday).toBe(1);
  });

  it("reads a busy range from the order list a day at a time, every page", async () => {
    const server = new MockDanServer();
    const all = (await server.getOrders()).orders;
    const days = [...new Set(all.map((entry) => entry.createdAt.slice(0, 10)))].slice(0, 3);
    const pages: string[] = [];
    const found = await fetchRangeOrders(days, (filter, before) => {
      pages.push(`${filter.day} ${before ?? ""}`);
      return server.getOrderHistory(filter, before, 2);
    });
    const wanted = (await Promise.all(days.map((day) => server.getOrderHistory({ day }, null, 500)))).flatMap((page) => page.orders);
    expect(found.map((entry) => entry.id).sort()).toEqual(wanted.map((entry) => entry.id).sort());
    expect(pages.length).toBeGreaterThan(days.length);
  });
});

describe("the day and the week that have just ended (DAN-211, text 58)", () => {
  it("shows yesterday whole after midnight, by way of payment too, with no bar of now", () => {
    // Sunday 20 December 2026, 00:05 in London: the evening of Saturday is yesterday.
    const after = new Date("2026-12-20T00:05:00Z");
    const orders = [
      order({ createdAt: "2026-12-19T23:50:00Z", totalPence: 4050, payment: pay("at_shop", "paid") }),
      order({ createdAt: "2026-12-19T12:05:00Z", totalPence: 500 }),
      order({ createdAt: "2026-12-19T13:00:00Z", status: "cancelled", totalPence: 900 }),
      order({ createdAt: "2026-12-18T23:59:00Z", totalPence: 700 }),
      order({ createdAt: "2026-12-20T00:01:00Z", totalPence: 300 }),
    ];
    expect(periodSales(orders, "today", after).summary.totalPence).toBe(300);
    const yesterday = periodSales(orders, "yesterday", after);
    expect(yesterday.summary.totalPence).toBe(4550);
    expect(yesterday.summary.orderCount).toBe(2);
    expect(yesterday.placed).toBe(3);
    expect(yesterday.payment).toMatchObject({ in_person: 4050, card: 500 });
    expect(yesterday.bars[yesterday.bars.length - 1]).toMatchObject({ key: "23", pence: 4050, current: false, ahead: false });
    expect(yesterday.bars.some((bar) => bar.current || bar.ahead)).toBe(false);
  });

  it("shows last week Monday to Sunday on a Monday, Sunday too", () => {
    // Monday 21 December 2026, 09:00 in London.
    const monday = new Date("2026-12-21T09:00:00Z");
    const orders = [
      order({ createdAt: "2026-12-14T00:00:00Z", totalPence: 100 }),
      order({ createdAt: "2026-12-19T19:00:00Z", totalPence: 8100 }),
      order({ createdAt: "2026-12-20T23:50:00Z", totalPence: 4050 }),
      order({ createdAt: "2026-12-13T23:59:00Z", totalPence: 700 }),
      order({ createdAt: "2026-12-21T08:00:00Z", totalPence: 300 }),
    ];
    const week = periodSales(orders, "last_week", monday);
    expect(week.summary.totalPence).toBe(12250);
    expect(week.bars.map((bar) => bar.key)).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
    expect(week.bars[6]).toMatchObject({ pence: 4050, current: false, ahead: false });
    expect(periodSales(orders, "week", monday).summary.totalPence).toBe(300);
    const { range, at } = periodWindow("last_week", monday);
    expect(rangeDays(range, at)).toHaveLength(7);
  });

  it("takes a day by London's calendar on the nights the clocks change: 23 hours in March, 25 in October", () => {
    // Monday 30 March 2026, 00:30 BST: yesterday, Sunday 29 March, had 23 hours and began at 00:00 GMT.
    const march = new Date("2026-03-29T23:30:00Z");
    const spring = [
      order({ createdAt: "2026-03-29T00:10:00Z", totalPence: 100 }),
      order({ createdAt: "2026-03-29T22:50:00Z", totalPence: 200 }),
      order({ createdAt: "2026-03-28T23:50:00Z", totalPence: 400 }),
      order({ createdAt: "2026-03-29T23:10:00Z", totalPence: 800 }),
    ];
    expect(periodSales(spring, "yesterday", march).summary.totalPence).toBe(300);
    expect(rangeDays("today", periodWindow("yesterday", march).at)).toEqual(["2026-03-29"]);
    // Monday 26 October 2026, 00:30 GMT: yesterday, Sunday 25 October, had 25 hours and began at 23:00 UTC on Saturday.
    const october = new Date("2026-10-26T00:30:00Z");
    const autumn = [
      order({ createdAt: "2026-10-24T23:10:00Z", totalPence: 100 }),
      order({ createdAt: "2026-10-25T23:50:00Z", totalPence: 200 }),
      order({ createdAt: "2026-10-24T22:50:00Z", totalPence: 400 }),
      order({ createdAt: "2026-10-26T00:10:00Z", totalPence: 800 }),
    ];
    expect(periodSales(autumn, "yesterday", october).summary.totalPence).toBe(300);
    expect(rangeDays("today", periodWindow("yesterday", october).at)).toEqual(["2026-10-25"]);
    // Last week, seen in the week after the clocks went back, is still seven days.
    expect(rangeDays("week", periodWindow("last_week", october).at)).toEqual(["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25"]);
  });

  it("keeps an open page on what it showed when the day changes", () => {
    const sunday = new Date("2026-12-20T23:50:00Z");
    const monday = new Date("2026-12-21T00:05:00Z");
    expect(periodAfter("today", sunday, monday)).toBe("yesterday");
    expect(periodAfter("week", sunday, monday)).toBe("last_week");
    // Within the day, and within the week, nothing moves.
    expect(periodAfter("today", sunday, new Date("2026-12-20T23:59:30Z"))).toBe("today");
    expect(periodAfter("week", new Date("2026-12-19T23:50:00Z"), sunday)).toBe("week");
    // Yesterday and last week stay the choices they are, and a page left open for days is not sent to a day it never showed.
    expect(periodAfter("yesterday", sunday, monday)).toBe("yesterday");
    expect(periodAfter("last_week", sunday, monday)).toBe("last_week");
    expect(periodAfter("today", new Date("2026-12-18T12:00:00Z"), monday)).toBe("today");
  });
});

describe("last week's figures from the cloud (DAN-224)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("are asked for both ranges at once, so the switch has its answer ready", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        asked.push((JSON.parse(String(init.body)) as { query: string }).query);
        return new Response(JSON.stringify({ data: { today: { lastWeek: { orderCount: 3, totalPence: 4410 } }, week: { lastWeek: null } } }), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    const answer = await new GraphQLDanClient("http://shop.test", "token").getLastWeek();
    expect(answer).toEqual({ today: { orderCount: 3, totalPence: 4410 }, week: null });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("today: sales(range: today)");
    expect(asked[0]).toContain("week: sales(range: week)");
  });
});
