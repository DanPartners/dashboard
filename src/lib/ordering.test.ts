import { describe, expect, it } from "vitest";
import { byWay, checkedBank, checkOrdering, DEFAULT_ORDERING, normalised, normalizeSetup, sortCodeDisplay, takesAny, usableNow, wayOn, type OrderingSettings } from "./ordering";

const on = (patch: Partial<OrderingSettings>) => ({ ...DEFAULT_ORDERING, ...patch });
const bank = { accountName: " Golden  Dragon Ltd ", sortCode: "12-34-56", accountNumber: "1234 5678", referencePrefix: "gd" };
const codeOf = (fn: () => void) => {
  try {
    fn();
    return "ok";
  } catch (error) {
    return (error as { code?: string }).code;
  }
};

describe("order and payment methods", () => {
  it("default to what v0.1 offered", () => {
    expect(DEFAULT_ORDERING).toMatchObject({ till: true, table: true, collection: true, delivery: false, uberDirect: false, payInPerson: true, stripe: true, bankTransfer: false });
    expect(codeOf(() => checkOrdering(DEFAULT_ORDERING, null, false))).toBe("ok");
  });

  it("never leave nothing to order or pay with", () => {
    expect(codeOf(() => checkOrdering(on({ till: false, table: false, collection: false }), null, false))).toBe("no_order_method");
    expect(codeOf(() => checkOrdering(on({ table: false, collection: false }), null, false))).toBe("ok");
    expect(codeOf(() => checkOrdering(on({ payInPerson: false, stripe: false }), null, false))).toBe("no_payment_method");
  });

  it("need a delivery fee and minimum, Uber's account, and bank details first", () => {
    expect(codeOf(() => checkOrdering(on({ delivery: true }), null, false))).toBe("delivery_needs_fee");
    expect(codeOf(() => checkOrdering(on({ delivery: true, deliveryFeePence: 0, deliveryMinimumPence: 0 }), null, false))).toBe("ok");
    expect(codeOf(() => checkOrdering(on({ uberDirect: true }), null, false))).toBe("uber_not_set_up");
    expect(codeOf(() => checkOrdering(on({ bankTransfer: true }), null, false))).toBe("bank_details_needed");
    expect(codeOf(() => checkOrdering(on({ bankTransfer: true }), checkedBank(bank), false))).toBe("ok");
  });

  it("check bank details as the server does", () => {
    expect(checkedBank(bank)).toEqual({ accountName: "Golden Dragon Ltd", sortCode: "123456", accountNumber: "12345678", referencePrefix: "GD" });
    expect(codeOf(() => checkedBank({ ...bank, sortCode: "12345" }))).toBe("bank_sort_code");
    expect(codeOf(() => checkedBank({ ...bank, accountNumber: "1234567" }))).toBe("bank_account_number");
    expect(codeOf(() => checkedBank({ ...bank, referencePrefix: "G-D" }))).toBe("bank_reference_prefix");
    expect(sortCodeDisplay("123456")).toBe("12-34-56");
  });

  it("read back from storage leniently, never as nothing", () => {
    expect(normalizeSetup(null).settings).toEqual(DEFAULT_ORDERING);
    expect(normalizeSetup({ settings: { till: false, table: false, collection: false } }).settings).toEqual(DEFAULT_ORDERING);
    expect(normalizeSetup({ settings: { table: false } }).settings.table).toBe(false);
    expect(normalizeSetup({ settings: { uberDirect: true } }).settings.uberDirect).toBe(false);
  });
});

describe("each way of ordering has its own payments (DAN-63)", () => {
  const after = { inPerson: true, card: false, bankTransfer: false };
  const card = { inPerson: false, card: true, bankTransfer: false };
  const transfer = { inPerson: false, card: false, bankTransfer: true };
  const nothing = { inPerson: false, card: false, bankTransfer: false };

  it("gives every way what the shop-wide switches say, for settings from before", () => {
    const before = on({ payInPerson: true, stripe: false, bankTransfer: false });
    expect(byWay(before)).toEqual({ table: after, collection: after, delivery: after });
    expect(normalised(before).payments).toEqual({ table: after, collection: after, delivery: after });
  });

  it("keeps the shop-wide switches saying what the ways that are on take", () => {
    const mixed = normalised(on({ payments: { table: after, collection: card, delivery: transfer } }));
    // Delivery is off: its bank transfer does not count, and asks for no bank details.
    expect([mixed.payInPerson, mixed.stripe, mixed.bankTransfer]).toEqual([true, true, false]);
    expect(codeOf(() => checkOrdering(mixed, null, false))).toBe("ok");
    const delivering = normalised(on({ delivery: true, deliveryFeePence: 0, deliveryMinimumPence: 0, payments: { table: after, collection: card, delivery: transfer } }));
    expect(delivering.bankTransfer).toBe(true);
    expect(codeOf(() => checkOrdering(delivering, null, false))).toBe("bank_details_needed");
  });

  it("asks every way that is on to take something", () => {
    const none = on({ payments: { table: after, collection: nothing, delivery: card } });
    expect(codeOf(() => checkOrdering(none, null, false))).toBe("no_payment_method");
    expect(codeOf(() => checkOrdering({ ...none, collection: false }, null, false))).toBe("ok");
    // The till alone needs no payment set.
    expect(codeOf(() => checkOrdering(on({ table: false, collection: false, payments: { table: nothing, collection: nothing, delivery: nothing } }), null, false))).toBe("ok");
  });

  it("knows which ways are on, and what of a way's payments can be used now", () => {
    expect(wayOn(on({ delivery: false, uberDirect: true }), "delivery")).toBe(true);
    expect(wayOn(on({ table: false }), "table")).toBe(false);
    // Card only, with no card payments connected: nothing to pay with, so the way is not offered.
    expect(takesAny(usableNow(card, false, false))).toBe(false);
    expect(takesAny(usableNow(card, true, false))).toBe(true);
    expect(usableNow({ inPerson: true, card: true, bankTransfer: true }, false, false)).toEqual(after);
  });

  it("reads a saved setup with each way's payments, and falls back when they are not whole", () => {
    const saved = normalizeSetup({ settings: { ...DEFAULT_ORDERING, payments: { table: after, collection: card, delivery: card } }, bank: null });
    expect(saved.settings.payments).toEqual({ table: after, collection: card, delivery: card });
    const broken = normalizeSetup({ settings: { ...DEFAULT_ORDERING, payments: { table: after } }, bank: null });
    expect(broken.settings.payments?.collection).toEqual({ inPerson: true, card: true, bankTransfer: false });
  });
});
