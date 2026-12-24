import { describe, expect, it } from "vitest";
import { MockDanServer } from "./testing/mock-server";
import { applyEdit, canReject, cancelPlan, counterReturn, courierBooked, editedBy, paidDifference, refundState } from "./order-edit";
import { createSeedState } from "./testing/seed";
import type { MenuItem, Order, Session } from "./types";

const state = createSeedState(new Date("2026-11-26T19:00:00Z"));
const menu: MenuItem[] = state.items;
const price = (number: number) => menu.find((item) => item.number === number)!.pricePence;

function placed(lines: [number, number][], patch: Partial<Order> = {}): Order {
  const made = lines.map(([number, qty]) => {
    const item = menu.find((entry) => entry.number === number)!;
    return { itemId: item.id, number, nameEn: item.nameEn, nameZh: item.nameZh, qty, unitPricePence: item.pricePence, kind: item.kind, components: [] };
  });
  return {
    id: "o1",
    number: 12,
    createdAt: "2026-11-26T18:00:00.000Z",
    source: "phone",
    fulfilment: "collection",
    status: "preparing",
    customerName: "Mrs Wong",
    phone: "07700 900123",
    address: "",
    notes: "",
    lines: made,
    totalPence: made.reduce((sum, line) => sum + line.qty * line.unitPricePence, 0),
    ...patch,
  };
}
const code = (run: () => unknown) => {
  try {
    run();
    return "ok";
  } catch (error) {
    return (error as { code?: string }).code ?? "?";
  }
};

describe("the owner's change to an order, by the server's rules", () => {
  it("notes each detail before and after, and leaves the bill alone", () => {
    const order = placed([[81, 1]]);
    const applied = applyEdit(order, { customerName: "  Mr Wong ", phone: "07700 900123", notes: "No onions" }, menu, [], false);
    expect(applied.changes).toEqual([
      { field: "customerName", before: "Mrs Wong", after: "Mr Wong" },
      { field: "notes", before: "", after: "No onions" },
    ]);
    expect(applied.lines).toEqual([]);
    expect(applied.order.editCount).toBe(1);
    expect(applied.order.totalPence).toBe(order.totalPence);
  });

  it("changes nothing when nothing differs, whatever order the dishes are listed in", () => {
    const order = placed([[81, 2], [1, 1]]);
    const same = applyEdit(order, { customerName: "Mrs Wong", lines: [{ number: 1, qty: 1 }, { number: 81, qty: 2 }] }, menu, [], false);
    expect(same.changes).toEqual([]);
    expect(same.lines).toEqual([]);
    expect(same.order).toEqual(order);
  });

  it("keeps the price a dish was sold at, and prices an added dish from the menu now", () => {
    const order = placed([[81, 2], [1, 1]]);
    const dearer = menu.map((item) => (item.number === 81 ? { ...item, pricePence: item.pricePence + 100 } : item));
    const applied = applyEdit(order, { lines: [{ number: 81, qty: 3 }, { number: 3, qty: 2 }] }, dearer, [], false);
    expect(applied.order.lines.map((line) => [line.number, line.qty, line.unitPricePence])).toEqual([
      [81, 3, price(81)],
      [3, 2, price(3)],
    ]);
    expect(applied.order.totalPence).toBe(3 * price(81) + 2 * price(3));
    expect(applied.lines.map((line) => [line.number, line.beforeQty, line.afterQty])).toEqual([
      [1, 1, 0],
      [3, 0, 2],
      [81, 2, 3],
    ]);
  });

  it("checks the list of dishes", () => {
    const order = placed([[81, 1]]);
    const edit = (lines: { number: number; qty: number }[], from = menu) => code(() => applyEdit(order, { lines }, from, [], false));
    expect(edit([])).toBe("invalid");
    expect(edit([{ number: 81, qty: 0 }])).toBe("invalid");
    expect(edit([{ number: 81, qty: 100 }])).toBe("invalid");
    expect(edit([{ number: 81, qty: 1 }, { number: 81, qty: 2 }])).toBe("invalid");
    expect(edit([{ number: 81, qty: 1 }, { number: 9999, qty: 1 }])).toBe("unknown_item");
    const soldOut = menu.map((item) => ({ ...item, soldOut: true }));
    expect(edit([{ number: 81, qty: 1 }, { number: 3, qty: 1 }], soldOut)).toBe("sold_out");
    // A dish already on the order can still change when it has sold out since.
    expect(edit([{ number: 81, qty: 4 }], soldOut)).toBe("ok");
  });

  it("keeps what was taken beside the new bill of a paid order, and never touches payment", () => {
    const order = placed([[81, 2]], { payment: { method: "card", status: "paid" } });
    const more = applyEdit(order, { lines: [{ number: 81, qty: 3 }] }, menu, [], false).order;
    expect(more.paidPence).toBe(order.totalPence);
    expect(more.payment).toEqual(order.payment);
    expect(paidDifference(more)).toEqual({ paidPence: order.totalPence, differencePence: price(81) });
    const less = applyEdit(more, { lines: [{ number: 81, qty: 1 }] }, menu, [], false).order;
    expect(less.paidPence).toBe(order.totalPence);
    expect(paidDifference(less)).toEqual({ paidPence: order.totalPence, differencePence: -price(81) });
    // Back to what was paid: nothing to collect or refund.
    const back = applyEdit(less, { lines: [{ number: 81, qty: 2 }] }, menu, [], false).order;
    expect(paidDifference(back)).toBeNull();
    // Details alone, or an order not paid yet: nothing taken to keep.
    expect(applyEdit(order, { notes: "x" }, menu, [], false).order.paidPence).toBeUndefined();
    const due = placed([[81, 2]], { payment: { method: "at_shop", status: "due" } });
    expect(applyEdit(due, { lines: [{ number: 81, qty: 3 }] }, menu, [], false).order.paidPence).toBeUndefined();
    expect(paidDifference(placed([[81, 1]]))).toBeNull();
  });

  it("goes by what the cloud says of the difference: settled sums count, and a cancelled order has none (DAN-273)", () => {
    const less = placed([[81, 1]], { payment: { method: "card", status: "paid" }, paidPence: 780, settledPence: null, differencePence: -390 });
    expect(paidDifference(less)).toEqual({ paidPence: 780, differencePence: -390 });
    const settled = { ...less, settledPence: -390, differencePence: null };
    expect(paidDifference(settled)).toBeNull();
    // Changed again after it was settled: only the new difference, before it is saved too.
    const again = applyEdit(settled, { lines: [{ number: 81, qty: 3 }] }, menu, [], false).order;
    expect(paidDifference(again)).toEqual({ paidPence: 390, differencePence: 780 });
    // An order from a cloud before this, changed and then called off.
    expect(paidDifference({ ...less, differencePence: undefined, status: "cancelled" })).toBeNull();
  });

  it("keeps a delivery fee in the bill, locks the address while a courier is booked, and keeps a delivery's address", () => {
    const base = placed([[81, 2]], { fulfilment: "delivery", address: "1 High St", deliveryFeePence: 250 });
    const order = { ...base, totalPence: base.totalPence + 250 };
    expect(applyEdit(order, { lines: [{ number: 81, qty: 1 }] }, menu, [], false).order.totalPence).toBe(price(81) + 250);
    expect(code(() => applyEdit(order, { address: "2 Low Rd" }, menu, [], true))).toBe("address_locked");
    expect(code(() => applyEdit(order, { address: "1 High St", notes: "Ring", lines: [{ number: 81, qty: 3 }] }, menu, [], true))).toBe("ok");
    expect(applyEdit(order, { address: "2 Low Rd" }, menu, [], false).order.address).toBe("2 Low Rd");
    expect(code(() => applyEdit(order, { address: " " }, menu, [], false))).toBe("invalid");
    expect(courierBooked({ courier: null })).toBe(false);
    const courier = { deliveryId: "del_1", status: "pickup", trackingUrl: "", feePence: 0, pickupEta: "", dropoffEta: "", courierName: "", problem: "" };
    expect(courierBooked({ courier })).toBe(true);
    expect(courierBooked({ courier: { ...courier, status: "delivered" } })).toBe(false);
    expect(courierBooked({ courier: { ...courier, deliveryId: "", status: "failed" } })).toBe(false);
  });

  it("keeps the order's promo code and works it out again on the bill as it is now, never on the delivery fee (DAN-67)", () => {
    const food = 2 * price(81);
    const tenth = Math.round(food / 10);
    const base = placed([[81, 2]], { fulfilment: "delivery", address: "1 High St", deliveryFeePence: 250 });
    const promo = { codeId: "c1", code: "LUNCH10", kind: "percent" as const, value: 1000, amountPence: -tenth };
    const order = { ...base, promo, totalPence: food - tenth + 250 };
    const more = applyEdit(order, { lines: [{ number: 81, qty: 4 }] }, menu, [], false).order;
    expect(more.promo).toEqual({ ...promo, amountPence: -2 * tenth });
    expect(more.totalPence).toBe(2 * food - 2 * tenth + 250);
    // A fixed amount stays what it was, but never takes the food below nothing; the fee is still paid.
    const fixed = { ...order, promo: { ...promo, kind: "fixed" as const, value: food, amountPence: -food }, totalPence: 250 };
    const less = applyEdit(fixed, { lines: [{ number: 81, qty: 1 }] }, menu, [], false).order;
    expect(less.promo?.amountPence).toBe(-price(81));
    expect(less.totalPence).toBe(250);
    // Details alone leave the code as it was.
    expect(applyEdit(order, { notes: "Ring" }, menu, [], false).order.promo).toEqual(promo);
  });

  it("gives only an eat-in order a table, and keeps one", () => {
    const eatIn = placed([[81, 1]], { fulfilment: "eat_in", table: "7" });
    expect(applyEdit(eatIn, { table: " Patio  2 " }, menu, [], false).order.table).toBe("Patio 2");
    // The table can be left empty (DAN-78): taking it off is a change like any other.
    const cleared = applyEdit(eatIn, { table: "" }, menu, [], false);
    expect(cleared.order.table).toBeNull();
    expect(cleared.changes[0].field).toBe("table");
    // An order placed with no table can still have its other details changed.
    const unseated = placed([[81, 1]], { fulfilment: "eat_in", table: null });
    expect(applyEdit(unseated, { table: "", notes: "By the window" }, menu, [], false).order.notes).toBe("By the window");
    expect(applyEdit(unseated, { table: "" }, menu, [], false).order.table ?? null).toBeNull();
    expect(code(() => applyEdit(eatIn, { table: "<script>" }, menu, [], false))).toBe("bad_table");
    expect(code(() => applyEdit(placed([[81, 1]]), { table: "3" }, menu, [], false))).toBe("invalid");
  });

  it("leaves a cancelled order alone, and lets a completed one be corrected", () => {
    expect(code(() => applyEdit(placed([[81, 1]], { status: "cancelled" }), { notes: "x" }, menu, [], false))).toBe("order_cancelled");
    expect(code(() => applyEdit(placed([[81, 1]], { status: "completed" }), { notes: "x" }, menu, [], false))).toBe("ok");
  });
});

describe("the demo keeps the record as the cloud does", () => {
  it("records each change and each move, oldest first, and never the changes that changed nothing", async () => {
    const server = new MockDanServer({ state: createSeedState(new Date("2026-11-26T19:00:00Z")) });
    const { orders } = await server.getOrders();
    const order = orders.find((entry) => entry.status === "preparing")!;
    const first = order.lines[0];
    const edited = await server.editOrder(order.id, { customerName: "Changed Name", lines: [{ number: first.number, qty: first.qty + 1 }] });
    expect(edited.editCount).toBe(1);
    expect(edited.totalPence).toBeGreaterThan(0);
    await server.editOrder(order.id, { customerName: "Changed Name" });
    const moved = await server.moveOrderTo(order.id, "new");
    expect(moved.status).toBe("new");
    await server.moveOrderTo(order.id, "new");
    const reopened = await server.moveOrderTo((await server.moveOrderTo(order.id, "completed")).id, "ready");
    expect(reopened.status).toBe("ready");
    const record = await server.getOrderEdits(order.id);
    expect(record.map((entry) => entry.kind)).toEqual(["edit", "move", "move", "move"]);
    expect(record[0].changes[0]).toMatchObject({ field: "customerName", after: "Changed Name" });
    expect(record[1].changes).toEqual([{ field: "column", before: "Preparing", after: "New" }]);
    expect(record[3].changes).toEqual([{ field: "column", before: "Completed", after: "Ready" }]);
    expect((await server.getOrder(order.id)).status).toBe("ready");
    await expect(server.moveOrderTo(order.id, "attic")).rejects.toMatchObject({ code: "not_found" });
    await expect(server.getOrder("nope")).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("cancelling an order, and money already paid online", () => {
  // £11.70 by card, a dish off, £3.90 given back and marked Settled, then called off: the card gets the rest (DAN-273).
  const partSettled = placed([[81, 2]], { payment: { method: "card", status: "paid" }, paidPence: 1170, totalPence: 780, settledPence: -390, differencePence: null, giveBack: { paymentPence: 780, counterPence: 0 } });

  it("names the rest, not the first payment, when the refund of a part-settled order fails (DAN-273)", () => {
    expect(refundState({ ...partSettled, status: "cancelled", refund: "failed" })).toEqual({ state: "failed", pence: 780 });
    for (const refund of ["refunded", "pending", null]) expect(refundState({ ...partSettled, status: "cancelled", refund })?.pence).toBe(780);
    expect(cancelPlan(partSettled)).toEqual({ kind: "card", pence: 780, counterPence: 0, rest: true });
  });

  it("waits for no refund when all of the payment went back before the cancel (DAN-273)", () => {
    const nothing = { ...partSettled, totalPence: 390, settledPence: -780, giveBack: { paymentPence: 0, counterPence: 390 } };
    expect(refundState({ ...nothing, status: "cancelled", refund: null })).toBeNull();
    expect(cancelPlan(nothing)).toMatchObject({ kind: "none", counterPence: 390 });
  });

  it("knows a payment that has gone back in full from none at all (DAN-273)", () => {
    // The cloud says null once there is nothing left to give back, as it does for a demo's pretend card.
    const allBack = { ...partSettled, totalPence: 0, settledPence: -1170, giveBack: null };
    expect(cancelPlan(allBack)).toEqual({ kind: "none", counterPence: 0, allBack: true });
    // Nothing paid, a free order, and a demo's pretend card: nothing went back.
    expect(cancelPlan(placed([[81, 1]]))).toEqual({ kind: "none", counterPence: 0, allBack: false });
    expect(cancelPlan({ ...partSettled, totalPence: 0, paidPence: 0, settledPence: null, giveBack: null })).toMatchObject({ allBack: false });
    expect(cancelPlan({ ...partSettled, settledPence: null, giveBack: null })).toMatchObject({ kind: "none", allBack: false });
    // Paid at the counter and given back by hand: nothing was paid online.
    expect(cancelPlan({ ...allBack, payment: { method: "at_shop", status: "paid" } })).toMatchObject({ allBack: false });
  });

  it("gives back by hand what was taken at the counter: the whole of an order paid there, or the sum on top of a card or a transfer (DAN-273)", () => {
    const cash = placed([[81, 2]], { payment: { method: "at_shop", status: "paid" }, giveBack: { paymentPence: 0, counterPence: 780 } });
    expect(cancelPlan(cash)).toMatchObject({ kind: "none", counterPence: 780 });
    const onTop = placed([[81, 3]], { payment: { method: "bank_transfer", status: "paid" }, paidPence: 780, settledPence: 390, giveBack: { paymentPence: 780, counterPence: 390 } });
    expect(cancelPlan(onTop)).toEqual({ kind: "bank", pence: 780, counterPence: 390, rest: false });
  });

  it("reminds of counter money on a cancelled order, whenever it was placed (DAN-273)", () => {
    const cash = (createdAt: string) => placed([[81, 2]], { status: "cancelled", createdAt, payment: { method: "at_shop", status: "paid" }, giveBack: { paymentPence: 0, counterPence: 780 } });
    expect(counterReturn(cash("2026-12-25T18:00:00Z"))).toBe(780);
    expect(counterReturn(cash("2026-11-20T18:00:00Z"))).toBe(780);
    expect(counterReturn({ ...cash("2026-12-25T18:00:00Z"), status: "new" })).toBe(0);
  });

  it("refunds a card in full for what was taken, leaves a bank transfer to the owner, and has nothing else to refund", () => {
    const card = placed([[81, 2]], { payment: { method: "card", status: "paid" } });
    expect(cancelPlan(card)).toMatchObject({ kind: "card", pence: card.totalPence, rest: false });
    // The bill was changed after it was paid: the card gets back what was taken.
    const changed = applyEdit(card, { lines: [{ number: 81, qty: 3 }] }, menu, [], false).order;
    expect(cancelPlan(changed)).toMatchObject({ kind: "card", pence: card.totalPence });
    expect(cancelPlan(placed([[81, 1]], { payment: { method: "bank_transfer", status: "paid" } }))).toMatchObject({ kind: "bank", pence: price(81) });
    expect(cancelPlan(placed([[81, 1]], { payment: { method: "at_shop", status: "due" } }))).toMatchObject({ kind: "none", counterPence: 0 });
    expect(cancelPlan(placed([[81, 1]], { payment: { method: "card", status: "due" } }))).toMatchObject({ kind: "none", counterPence: 0 });
    expect(cancelPlan(placed([[81, 1]]))).toMatchObject({ kind: "none", counterPence: 0 });
  });

  it("offers Reject on a new ticket to the owner, and to Dan support only with no card to refund (DAN-131)", () => {
    const signIn = (role: "owner" | "demo", support = false): Session => ({
      mode: "remote",
      serverUrl: "https://cloud.dan.partners",
      token: "t",
      shop: state.shop,
      staff: { id: "s", name: support ? "Dan support" : "Mei", role },
      support: support ? { endsAt: "2026-12-07T20:00:00Z" } : null,
    });
    const card = placed([[81, 1]], { status: "new", payment: { method: "card", status: "paid" } });
    const atShop = placed([[81, 1]], { status: "new", payment: { method: "at_shop", status: "due" } });
    expect(canReject(card, signIn("owner"))).toBe(true);
    expect(canReject({ ...card, status: "preparing" }, signIn("owner"))).toBe(false);
    expect(canReject(card, signIn("demo"))).toBe(false);
    expect(canReject(card, signIn("owner", true))).toBe(false);
    expect(canReject(atShop, signIn("owner", true))).toBe(true);
    expect(canReject(card, null)).toBe(false);
  });

  it("says where a cancelled order's money stands", () => {
    const card = placed([[81, 2]], { payment: { method: "card", status: "paid" } });
    expect(refundState(card)).toBeNull();
    const cancelled = { ...card, status: "cancelled" as const };
    expect(refundState(cancelled)).toEqual({ state: "pending", pence: card.totalPence });
    expect(refundState({ ...cancelled, refund: "refunded" })).toEqual({ state: "refunded", pence: card.totalPence });
    expect(refundState({ ...cancelled, refund: "failed" })).toEqual({ state: "failed", pence: card.totalPence });
    // Stripe holds it (DAN-131): followed until it is made or fails.
    expect(refundState({ ...cancelled, refund: "pending" })).toEqual({ state: "held", pence: card.totalPence });
    expect(refundState(placed([[81, 1]], { status: "cancelled", payment: { method: "bank_transfer", status: "paid" } }))).toEqual({ state: "bank", pence: price(81) });
    expect(refundState(placed([[81, 1]], { status: "cancelled" }))).toBeNull();
  });

  it("is the owner's in the demo too: any order not already cancelled, recorded, a card refunded", async () => {
    const server = new MockDanServer({ state: createSeedState(new Date("2026-11-26T19:00:00Z")) });
    const { orders } = await server.getOrders();
    const paid = orders.find((entry) => entry.payment?.method === "card" && entry.payment.status === "paid" && entry.status !== "completed")!;
    const cancelled = await server.cancelOrder(paid.id);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.refund).toBe("refunded");
    // Still new: a cancel turns it down, as the cloud does (DAN-131).
    expect(cancelled.rejected).toBe(true);
    const record = await server.getOrderEdits(paid.id);
    expect(record.map((entry) => entry.kind)).toEqual(["reject"]);
    expect(record[0].changes).toEqual([
      { field: "status", before: "New", after: "Rejected" },
      { field: "refund", before: "", after: String(paid.totalPence) },
    ]);
    await expect(server.cancelOrder(paid.id)).rejects.toMatchObject({ code: "order_cancelled" });
    await expect(server.editOrder(paid.id, { notes: "x" })).rejects.toMatchObject({ code: "order_cancelled" });
    // A completed order too; nothing paid online, so nothing refunded.
    const done = orders.find((entry) => entry.status === "completed" && !entry.payment)!;
    const gone = await server.cancelOrder(done.id);
    expect(gone.status).toBe("cancelled");
    expect(gone.refund ?? null).toBeNull();
    expect(gone.rejected ?? false).toBe(false);
    expect((await server.getOrderEdits(done.id))[0].changes).toEqual([{ field: "status", before: "Completed", after: "Cancelled" }]);
  });

  it("rejects only an order still new (DAN-131)", async () => {
    const server = new MockDanServer({ state: createSeedState(new Date("2026-11-26T19:00:00Z")) });
    const { orders } = await server.getOrders();
    const fresh = orders.find((entry) => entry.status === "new")!;
    const rejected = await server.rejectOrder(fresh.id);
    expect([rejected.status, rejected.rejected]).toEqual(["cancelled", true]);
    expect((await server.getOrderEdits(fresh.id)).map((entry) => entry.kind)).toEqual(["reject"]);
    await expect(server.rejectOrder(fresh.id)).rejects.toMatchObject({ code: "order_cancelled" });
    const taken = orders.find((entry) => entry.status === "preparing" || entry.status === "ready")!;
    await expect(server.rejectOrder(taken.id)).rejects.toMatchObject({ code: "order_moved_on" });
  });
});

describe("who made a change, as the order's history says it (DAN-165)", () => {
  it("names the customer who added their own name and phone after sending, in the page's words", () => {
    expect(editedBy({ byId: "online", byName: "Online customer" }, "網上顧客")).toBe("網上顧客");
  });

  it("names the owner or staff by their own name", () => {
    expect(editedBy({ byId: "owner", byName: "Mei" }, "Online customer")).toBe("Mei");
  });
});
