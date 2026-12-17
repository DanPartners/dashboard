import { describe, expect, it } from "vitest";
import { MockDanServer } from "./testing/mock-server";
import { DEFAULT_ORDERING } from "./ordering";

const counterOrder = { source: "counter" as const, fulfilment: "collection" as const, lines: [{ number: 81, qty: 1 }] };

describe("the demo shop's order and payment methods", () => {
  it("start as v0.1's offer and keep the shop's rules", async () => {
    const server = new MockDanServer();
    expect((await server.getOrderingSettings()).settings).toEqual(DEFAULT_ORDERING);
    await expect(server.updateOrderingSettings({ ...DEFAULT_ORDERING, payInPerson: false, stripe: false })).rejects.toMatchObject({ code: "no_payment_method" });
    await expect(server.updateOrderingSettings({ ...DEFAULT_ORDERING, delivery: true })).rejects.toMatchObject({ code: "delivery_needs_fee" });
    await expect(server.updateOrderingSettings({ ...DEFAULT_ORDERING, bankTransfer: true })).rejects.toMatchObject({ code: "bank_details_needed" });
    const saved = await server.updateOrderingSettings(
      { ...DEFAULT_ORDERING, bankTransfer: true },
      { accountName: "Golden Dragon", sortCode: "12-34-56", accountNumber: "12345678", referencePrefix: "gd" },
    );
    expect(saved.bank).toMatchObject({ sortCode: "123456", referencePrefix: "GD" });
    // Kept in the demo's state (saved to this browser with it).
    expect(server.getState().ordering?.settings.bankTransfer).toBe(true);
  });

  it("always takes the shop's own orders, and only drifts in online orders the shop takes", async () => {
    const server = new MockDanServer();
    // The till switch is gone (DAN-91): one saved off reads as on, and New order still takes an order.
    await server.updateOrderingSettings({ ...DEFAULT_ORDERING, till: false });
    expect((await server.getOrderingSettings()).settings.till).toBe(true);
    expect((await server.createOrder(counterOrder)).source).toBe("counter");
    // Table service alone: an online collection order is not taken.
    await server.updateOrderingSettings({ ...DEFAULT_ORDERING, table: true, collection: false });
    await expect(server.createOrder({ ...counterOrder, source: "online" })).rejects.toMatchObject({ code: "method_off" });
    // Table service and collection together (DAN-143): both are taken.
    await server.updateOrderingSettings({ ...DEFAULT_ORDERING, table: true });
    expect((await server.createOrder({ ...counterOrder, source: "online" })).source).toBe("online");
    await expect(server.updateOrderingSettings({ ...DEFAULT_ORDERING, table: false, collection: false })).rejects.toMatchObject({ code: "no_order_method" });
    await server.updateOrderingSettings({ ...DEFAULT_ORDERING, stripe: false });
    const online = await server.createOrder({ ...counterOrder, source: "online" });
    expect(online.payment?.method).toBe("at_shop");
  });

  it("is open until the owner closes it; closed, it takes no online order but the shop's own still go through (DAN-88)", async () => {
    const server = new MockDanServer();
    expect((await server.getOrderingSettings()).opening).toEqual({ open: true, reason: "owner", since: null });
    const closed = await server.setOpen(false);
    expect(closed).toMatchObject({ open: false, reason: "owner" });
    expect(closed.since).not.toBeNull();
    // Closing a closed shop again changes nothing, its time included.
    expect((await server.setOpen(false)).since).toBe(closed.since);
    await expect(server.createOrder({ ...counterOrder, source: "online" })).rejects.toMatchObject({ code: "not_taking_orders" });
    expect((await server.createOrder(counterOrder)).source).toBe("counter");
    // Kept in the demo's state, so it lasts across a reload.
    expect(server.getState().opening?.open).toBe(false);
    await server.setOpen(true);
    expect((await server.createOrder({ ...counterOrder, source: "online" })).source).toBe("online");
  });

  it("shows customers no estimated wait until the owner turns it on (DAN-58)", async () => {
    const server = new MockDanServer();
    expect((await server.getOrderingSettings()).showWait).toBe(false);
    expect(await server.setShowWait(true)).toBe(true);
    expect((await server.getOrderingSettings()).showWait).toBe(true);
    // Kept in the demo's state, so it lasts across a reload; saving the other settings leaves it.
    expect(server.getState().showWait).toBe(true);
    await server.updateOrderingSettings({ ...DEFAULT_ORDERING });
    expect((await server.getOrderingSettings()).showWait).toBe(true);
  });
});
