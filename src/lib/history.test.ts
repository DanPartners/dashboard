import { afterEach, describe, expect, it, vi } from "vitest";
import { GraphQLDanClient } from "./graphql-client";
import { choiceFilter, historyPage, listTime, mergeRows, onOrderChanged, takenByName, tellOrderChanged, withChanged, withLive } from "./history";
import type { Order } from "./types";

function order(number: number, patch: Partial<Order> = {}): Order {
  return {
    id: `o-${number}`,
    number,
    createdAt: new Date(Date.UTC(2026, 10, 26, 12, number)).toISOString(),
    source: "phone",
    fulfilment: "collection",
    status: "preparing",
    customerName: "",
    phone: "",
    address: "",
    notes: "",
    lines: [],
    totalPence: 100 * number,
    ...patch,
  };
}

const ORDERS = [
  order(1, { customerName: "Mrs Wong", phone: "07700 900123", status: "cancelled" }),
  order(2, { customerName: "Sam O'Neil", phone: "01923 220418", status: "completed" }),
  order(3, { customerName: "mei" }),
  order(4, { customerName: ".*", phone: "020 7946 0000" }),
  order(5, { phone: "07700 900999" }),
];
const numbers = (orders: Order[]) => orders.map((entry) => entry.number);

describe("the order list, made from the orders in hand", () => {
  it("goes back a page at a time, newest first, to the end", () => {
    const first = historyPage(ORDERS, {}, null, 2);
    expect(numbers(first.orders)).toEqual([5, 4]);
    const second = historyPage(ORDERS, {}, first.next, 2);
    expect(numbers(second.orders)).toEqual([3, 2]);
    const third = historyPage(ORDERS, {}, second.next, 2);
    expect(numbers(third.orders)).toEqual([1]);
    expect(third.next).toBeNull();
    // Exactly a page: no marker for a page that would be empty.
    expect(historyPage(ORDERS, {}, null, 5).next).toBeNull();
    expect(() => historyPage(ORDERS, {}, "nonsense")).toThrow();
  });

  it("finds by number, by name as plain text, and by phone digits however typed", () => {
    const found = (search: string) => numbers(historyPage(ORDERS, { search }).orders);
    expect(found("#3")).toEqual([3]);
    expect(found(" 2 ")).toEqual([2]);
    expect(found("WONG")).toEqual([1]);
    expect(found("o'neil")).toEqual([2]);
    expect(found(".*")).toEqual([4]);
    expect(found("nobody")).toEqual([]);
    expect(found("7700900")).toEqual([5, 1]);
    expect(found("220 418")).toEqual([2]);
    expect(found("  ")).toEqual([5, 4, 3, 2, 1]);
    expect(() => historyPage(ORDERS, { search: "x".repeat(61) })).toThrow();
  });

  it("narrows to statuses and to a London day", () => {
    expect(numbers(historyPage(ORDERS, { status: ["cancelled", "completed"] }).orders)).toEqual([2, 1]);
    expect(numbers(historyPage(ORDERS, { status: ["preparing"], search: "7700" }).orders)).toEqual([5]);
    expect(numbers(historyPage(ORDERS, { status: [] }).orders)).toEqual([5, 4, 3, 2, 1]);
    expect(historyPage(ORDERS, { day: "2026-11-26" }).orders).toHaveLength(5);
    expect(historyPage(ORDERS, { day: "2020-01-01" }).orders).toHaveLength(0);
    // 23:30 UTC on 30 June is already 1 July in London (summer time).
    const late = order(9, { createdAt: "2026-06-30T23:30:00.000Z" });
    expect(numbers(historyPage([late], { day: "2026-07-01" }).orders)).toEqual([9]);
    expect(historyPage([late], { day: "2026-06-30" }).orders).toHaveLength(0);
    expect(() => historyPage(ORDERS, { day: "yesterday" })).toThrow();
  });

  it("narrows to To pay: still to pay in person, whatever its status but cancelled (DAN-91)", () => {
    const due = { method: "at_shop", status: "due" } as const;
    const orders = [
      order(1, { payment: due, status: "completed" }),
      order(2, { payment: due, status: "cancelled" }),
      order(3, { payment: { method: "at_shop", status: "paid" } }),
      order(4, { payment: { method: "card", status: "due" } }),
      order(5, { payment: due }),
      order(6),
    ];
    expect(choiceFilter("to_pay")).toEqual({ status: [], toPay: true });
    expect(choiceFilter("open")).toEqual({ status: ["new", "preparing", "ready"] });
    expect(numbers(historyPage(orders, choiceFilter("to_pay")).orders)).toEqual([5, 1]);
  });

  it("shows an order the board has as the board has it, and adds pages once each", () => {
    const rows = historyPage(ORDERS, {}, null, 3).orders;
    const live = [{ ...ORDERS[4], status: "ready" as const }];
    expect(withLive(rows, live).map((entry) => entry.status)).toEqual(["ready", "preparing", "preparing"]);
    const fresh = [order(6), ORDERS[4]];
    expect(numbers(mergeRows(rows, fresh))).toEqual([6, 5, 4, 3]);
  });

  it("says the time today, the date before, and the year when it is another year", () => {
    const now = new Date("2026-11-26T20:00:00Z");
    expect(listTime("2026-11-26T19:02:00Z", now, "en")).toBe("19:02");
    expect(listTime("2026-11-24T19:02:00Z", now, "en")).toBe("24 Nov, 19:02");
    expect(listTime("2025-11-24T19:02:00Z", now, "en")).toBe("24 Nov 2025, 19:02");
  });
});

describe("the To pay list", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks the cloud for the orders still to pay, so older ones come without Load more", async () => {
    const sent: { filter: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        sent.push((JSON.parse(String(init.body)) as { variables: { filter: Record<string, unknown> } }).variables);
        return new Response(JSON.stringify({ data: { orderHistory: { orders: [], next: null } } }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    const client = new GraphQLDanClient("http://shop.test", "token");
    await client.getOrderHistory(choiceFilter("to_pay"));
    await client.getOrderHistory(choiceFilter("open"));
    expect(sent[0].filter.toPay).toBe(true);
    expect(sent[0].filter.status).toBeNull();
    expect(sent[1].filter.toPay).toBeNull();
  });
});

describe("who took an order, in the list (DAN-94)", () => {
  const owner = { id: "owner", name: "Mei" };

  it("says nothing of the owner's own orders, or an online one", () => {
    expect(takenByName(order(1, { takenBy: { id: "owner", name: "Mei" } }), owner)).toBeNull();
    expect(takenByName(order(2, { source: "online", takenBy: null }), owner)).toBeNull();
    expect(takenByName(order(3), owner)).toBeNull();
  });

  it("names Dan support, and staff on an old order", () => {
    // A support session acts as the owner, by the owner's id, under its own name.
    expect(takenByName(order(1, { takenBy: { id: "owner", name: "Dan support" } }), owner)).toBe("Dan support");
    expect(takenByName(order(2, { takenBy: { id: "staff_amy", name: "Amy" } }), owner)).toBe("Amy");
    // In a support session, the owner's own orders are named.
    expect(takenByName(order(3, { takenBy: { id: "owner", name: "Mei" } }), { id: "owner", name: "Dan support" })).toBe("Mei");
  });
});

describe("a row takes the order a button gave back (DAN-211, text 67)", () => {
  it("puts the changed order into its row, and tells whoever shows the list", () => {
    const rows = [{ id: "a", status: "completed" }, { id: "b", status: "preparing" }] as Order[];
    const paid = { id: "b", status: "preparing", payment: { state: "paid" } } as unknown as Order;
    expect(withChanged(rows, paid)).toEqual([rows[0], paid]);
    // An order that has no row leaves the rows as they are.
    expect(withChanged(rows, { ...paid, id: "z" })).toBe(rows);
    const heard: Order[] = [];
    const stop = onOrderChanged((order) => heard.push(order));
    tellOrderChanged(paid);
    stop();
    tellOrderChanged(paid);
    expect(heard).toEqual([paid]);
  });
});
