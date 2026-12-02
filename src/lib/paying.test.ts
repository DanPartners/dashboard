import { describe, expect, it } from "vitest";
import { MockDanServer } from "./mock-server";
import { DEFAULT_ORDERING, type OrderingSettings } from "./ordering";
import { isOpenBill, isToPay, mayPayLater, openBills, staffPayment, wayOf } from "./paying";
import { summarizeSales } from "./sales";
import type { Order } from "./types";

/** A table pays afterwards in person; collection is paid first by card; delivery takes nothing online. */
const rules: OrderingSettings = {
  ...DEFAULT_ORDERING,
  payments: {
    table: { inPerson: true, card: false, bankTransfer: false },
    collection: { inPerson: false, card: true, bankTransfer: false },
    delivery: { inPerson: false, card: false, bankTransfer: false },
  },
};

describe("paying in person (DAN-75)", () => {
  it("puts a staff order under the rule of its way of ordering", () => {
    expect(wayOf("eat_in")).toBe("table");
    expect(wayOf("collection")).toBe("collection");
    expect(wayOf("delivery")).toBe("delivery");
    expect(mayPayLater(rules, "eat_in")).toBe(true);
    expect(mayPayLater(rules, "collection")).toBe(false);
    // A way with no payment set is one the shop does not offer online: staff can still take it to pay.
    expect(mayPayLater(rules, "delivery")).toBe(true);
  });

  it("starts an order Not paid yet, or Paid, and asks nothing about cash or card machine (DAN-91)", () => {
    expect(staffPayment(rules, "eat_in", "later")).toEqual({ method: "at_shop", status: "due" });
    expect(staffPayment(rules, "collection", "paid")).toEqual({ method: "at_shop", status: "paid" });
    expect(staffPayment(rules, "eat_in", "paid")).toEqual({ method: "at_shop", status: "paid" });
    expect(() => staffPayment(rules, "collection", "later")).toThrow(expect.objectContaining({ code: "payment_required" }));
  });

  it("lists as open bills only what is completed and still to pay in person, the oldest first", () => {
    const order = (id: string, status: Order["status"], payment: Order["payment"], createdAt: string) => ({ id, status, payment, createdAt });
    const due = { method: "at_shop", status: "due" } as const;
    const all = [
      order("late", "completed", due, "2026-12-01T19:30:00Z"),
      order("early", "completed", due, "2026-12-01T18:00:00Z"),
      order("cooking", "preparing", due, "2026-12-01T19:00:00Z"),
      order("paid", "completed", { method: "at_shop", status: "paid" }, "2026-12-01T17:00:00Z"),
      order("card", "completed", { method: "card", status: "paid" }, "2026-12-01T17:00:00Z"),
      order("before", "completed", null, "2026-12-01T17:00:00Z"),
      order("called-off", "cancelled", due, "2026-12-01T17:00:00Z"),
    ];
    expect(openBills(all).map((entry) => entry.id)).toEqual(["early", "late"]);
    expect(isToPay(all[2])).toBe(true);
    expect(isOpenBill(all[2])).toBe(false);
    expect(isToPay(all[6])).toBe(false);
  });
});

describe("paying in person, in the demo (DAN-75)", () => {
  const line = { number: 81, qty: 1 };

  it("takes a table order to pay, lists it once completed, and marks it paid", async () => {
    const server = new MockDanServer();
    const order = await server.createOrder({ source: "counter", fulfilment: "eat_in", table: "5", lines: [line], pay: "later" });
    expect(order.payment).toEqual({ method: "at_shop", status: "due" });
    expect(await server.getOrdersToPay()).toEqual([]);
    await server.updateOrder(order.id, { status: "ready" });
    await server.updateOrder(order.id, { status: "completed" });
    expect((await server.getOrdersToPay()).map((entry) => entry.id)).toEqual([order.id]);

    // Paid, with one tap: nothing asks how (DAN-91).
    const paid = await server.markOrderPaid(order.id);
    expect(paid.payment).toEqual({ method: "at_shop", status: "paid" });
    expect(await server.getOrdersToPay()).toEqual([]);
    await expect(server.markOrderPaid(order.id)).rejects.toMatchObject({ code: "already_paid" });

    // The owner's correction: to pay again.
    const reopened = await server.markOrderUnpaid(order.id);
    expect(reopened.payment?.status).toBe("due");
    await expect(server.markOrderUnpaid(order.id)).rejects.toMatchObject({ code: "not_paid" });
  });

  it("keeps an order with no word on paying as it always was, and sales say what was paid in person and what is to pay", async () => {
    const server = new MockDanServer();
    const before = (await server.getOrders()).orders.length;
    const plain = await server.createOrder({ source: "counter", fulfilment: "collection", lines: [line] });
    expect(plain.payment ?? null).toBeNull();
    const one = await server.createOrder({ source: "counter", fulfilment: "collection", lines: [line], pay: "paid" });
    const two = await server.createOrder({ source: "counter", fulfilment: "collection", lines: [line], pay: "paid" });
    const later = await server.createOrder({ source: "counter", fulfilment: "eat_in", table: "2", lines: [line], pay: "later" });
    const mine = (await server.getOrders()).orders.filter((order) => [plain.id, one.id, two.id, later.id].includes(order.id));
    expect((await server.getOrders()).orders.length).toBe(before + 4);
    const sales = summarizeSales(mine, "today", new Date(mine[0].createdAt));
    expect(sales.paidInPersonPence).toBe(one.totalPence + two.totalPence);
    expect(sales.toPayPence).toBe(later.totalPence);
    // An order marked cash or card machine before reads as paid in person too.
    const old = { ...mine.find((order) => order.id === one.id)!, payment: { method: "at_shop", status: "paid", paidWith: "cash" } as Order["payment"] };
    expect(summarizeSales([old], "today", new Date(old.createdAt)).paidInPersonPence).toBe(one.totalPence);
  });
});
