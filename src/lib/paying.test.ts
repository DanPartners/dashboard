import { describe, expect, it } from "vitest";
import { MockDanServer } from "./testing/mock-server";
import { DEFAULT_ORDERING, type OrderingSettings } from "./ordering";
import { choiceFilter } from "./history";
import { isPaidInPerson, isToPay, mayPayLater, owesAtCollected, staffPayment, wayOf } from "./paying";
import { paidOnlineBy, paymentBadge, paymentLabel, paymentWords } from "./format";
import { copyFor, english, type CopyKey } from "./i18n";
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
  it("puts a manual order under the rule of its way of ordering", () => {
    expect(wayOf("eat_in")).toBe("table");
    expect(wayOf("collection")).toBe("collection");
    expect(wayOf("delivery")).toBe("delivery");
    expect(mayPayLater(rules, "eat_in")).toBe(true);
    expect(mayPayLater(rules, "collection")).toBe(false);
    // A way with no payment set is one the shop does not offer online: the shop can still take it to pay.
    expect(mayPayLater(rules, "delivery")).toBe(true);
  });

  it("starts an order Not paid yet, or Paid, and asks nothing about cash or card machine (DAN-91)", () => {
    expect(staffPayment(rules, "eat_in", "later")).toEqual({ method: "at_shop", status: "due" });
    expect(staffPayment(rules, "collection", "paid")).toEqual({ method: "at_shop", status: "paid" });
    expect(staffPayment(rules, "eat_in", "paid")).toEqual({ method: "at_shop", status: "paid" });
    expect(() => staffPayment(rules, "collection", "later")).toThrow(expect.objectContaining({ code: "payment_required" }));
  });

  it("says what is still to pay in person: any order not cancelled whose payment in person is due", () => {
    const order = (id: string, status: Order["status"], payment: Order["payment"]) => ({ id, status, payment });
    const due = { method: "at_shop", status: "due" } as const;
    const all = [
      order("done", "completed", due),
      order("cooking", "preparing", due),
      order("paid", "completed", { method: "at_shop", status: "paid" }),
      order("card", "completed", { method: "card", status: "paid" }),
      order("before", "completed", null),
      order("called-off", "cancelled", due),
    ];
    expect(all.filter(isToPay).map((entry) => entry.id)).toEqual(["done", "cooking"]);
  });

  it("calls a free order Free order, never to pay and never paid in person, so it cannot be marked not paid (DAN-67)", () => {
    const free = { status: "new", payment: { method: "at_shop", status: "paid", free: true }, fulfilment: "collection", totalPence: 0 } as const;
    expect(isToPay(free)).toBe(false);
    expect(isPaidInPerson(free)).toBe(false);
    expect(isPaidInPerson({ ...free, payment: { method: "at_shop", status: "paid" } })).toBe(true);
    expect(paymentLabel(free, english)).toEqual({ text: "Free order", paid: true });
    expect(paymentLabel({ ...free, payment: { method: "at_shop", status: "paid" } }, english)?.text).toBe("Paid");
  });

  it("says card only for an order paid by card: the bank app and any other way as they are (DAN-244)", () => {
    const chinese = (key: CopyKey) => copyFor("zh-Hant", key);
    for (const [onlineWay, by, en, zh] of [
      // From before the way was kept: by card.
      [undefined, "card", "Paid by card", "已用卡付款"],
      [null, "card", "Paid by card", "已用卡付款"],
      ["card", "card", "Paid by card", "已用卡付款"],
      ["pay_by_bank", "bank_app", "Paid by bank app", "已用銀行應用程式付款"],
      ["link", "online", "Paid online", "已網上付款"],
      ["other", "online", "Paid online", "已網上付款"],
      ["a_new_one", "online", "Paid online", "已網上付款"],
    ] as const) {
      const order = { payment: { method: "card", status: "paid", onlineWay }, fulfilment: "collection", totalPence: 2250 };
      expect(paidOnlineBy(order.payment), String(onlineWay)).toBe(by);
      expect(paymentWords(order, english), String(onlineWay)).toEqual({ text: en, paid: true });
      expect(paymentLabel(order, chinese)?.text, String(onlineWay)).toBe(zh);
      // The board's badge stays Paid, however it was paid (DAN-183).
      expect(paymentBadge(order, english)).toEqual({ text: "Paid", paid: true });
    }
    expect(paidOnlineBy({ method: "bank_transfer" })).toBeNull();
    expect(paidOnlineBy({ method: "at_shop", onlineWay: null })).toBeNull();
    expect(paidOnlineBy(null)).toBeNull();
  });

  it("says how an order is paid without the amount for the list, whose total stands beside it (DAN-190)", () => {
    const due = { payment: { method: "at_shop", status: "due" }, fulfilment: "collection", totalPence: 2250 };
    expect(paymentLabel(due, english)).toEqual({ text: "To pay at the shop · £22.50", paid: false });
    expect(paymentWords(due, english)).toEqual({ text: "To pay at the shop", paid: false });
    expect(paymentWords({ ...due, fulfilment: "delivery" }, english)).toEqual({ text: "Cash on delivery", paid: false });
    // Paid, there is no amount to leave out.
    const card = { ...due, payment: { method: "card", status: "paid" } };
    expect(paymentWords(card, english)).toEqual(paymentLabel(card, english));
    expect(paymentWords({ ...due, payment: null }, english)).toBeNull();
  });

  it("says only To pay or Paid on a ticket's badge, however it is paid (RK, 21 Dec 2026, DAN-183)", () => {
    expect(paymentBadge({ payment: { method: "at_shop", status: "due" } }, english)).toEqual({ text: "To pay", paid: false });
    expect(paymentBadge({ payment: { method: "bank_transfer", status: "due" } }, english)).toEqual({ text: "To pay", paid: false });
    expect(paymentBadge({ payment: { method: "at_shop", status: "paid" } }, english)).toEqual({ text: "Paid", paid: true });
    expect(paymentBadge({ payment: { method: "card", status: "paid" } }, english)).toEqual({ text: "Paid", paid: true });
    expect(paymentBadge({ payment: { method: "bank_transfer", status: "paid" } }, english)).toEqual({ text: "Paid", paid: true });
    // A free order has nothing to collect: Paid.
    expect(paymentBadge({ payment: { method: "at_shop", status: "paid", free: true } }, english)).toEqual({ text: "Paid", paid: true });
    // An order from before payments were kept has no badge.
    expect(paymentBadge({ payment: null }, english)).toBeNull();
  });
});

describe("paying in person, in the demo (DAN-75)", () => {
  const line = { number: 81, qty: 1 };

  it("takes a table order to pay, lists it under To pay until it is marked paid", async () => {
    const server = new MockDanServer();
    const toPay = async () => (await server.getOrderHistory(choiceFilter("to_pay"))).orders.map((entry) => entry.id);
    const before = await toPay();
    const order = await server.createOrder({ source: "counter", fulfilment: "eat_in", table: "5", lines: [line], pay: "later" });
    expect(order.payment).toEqual({ method: "at_shop", status: "due" });
    expect(await toPay()).toEqual([order.id, ...before]);
    await server.updateOrder(order.id, { status: "ready" });
    await server.updateOrder(order.id, { status: "completed" });
    expect(await toPay()).toContain(order.id);

    // Paid, with one tap: nothing asks how (DAN-91).
    const paid = await server.markOrderPaid(order.id);
    expect(paid.payment).toEqual({ method: "at_shop", status: "paid" });
    expect(await toPay()).toEqual(before);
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

describe("the money is asked about before an order to collect goes to Completed (DAN-211, text 71)", () => {
  const due = { method: "at_shop", status: "due" } as const;
  it("asks for an order to collect that is still to pay in person, and for no other", () => {
    expect(owesAtCollected({ status: "ready", fulfilment: "collection", payment: due })).toBe(true);
    // Paid, or paid online: nothing to ask.
    expect(owesAtCollected({ status: "ready", fulfilment: "collection", payment: { method: "at_shop", status: "paid" } })).toBe(false);
    expect(owesAtCollected({ status: "ready", fulfilment: "collection", payment: { method: "card", status: "paid" } })).toBe(false);
    // A table that pays at the end is served before it is paid: the question belongs to its bill and to Close table.
    expect(owesAtCollected({ status: "ready", fulfilment: "eat_in", payment: due })).toBe(false);
    expect(owesAtCollected({ status: "ready", fulfilment: "delivery", payment: due })).toBe(false);
    expect(owesAtCollected({ status: "cancelled", fulfilment: "collection", payment: due })).toBe(false);
  });
});
