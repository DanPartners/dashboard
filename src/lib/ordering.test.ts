import { describe, expect, it } from "vitest";
import { bankOnPage, byWay, checkedBank, checkOrdering, composeOrdering, DEFAULT_ORDERING, normalised, normalizeSetup, sortCodeDisplay, takesAny, usableNow, wayOn, fullNow, type Full, type OrderingSettings } from "./ordering";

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
  it("default to collection, paid in person or by card (DAN-89)", () => {
    expect(DEFAULT_ORDERING).toMatchObject({ till: true, table: false, collection: true, delivery: false, uberDirect: false, payInPerson: true, stripe: true, bankTransfer: false });
    expect(codeOf(() => checkOrdering(DEFAULT_ORDERING, null, false))).toBe("ok");
  });

  it("never leave nothing to order or pay with", () => {
    expect(codeOf(() => checkOrdering(on({ till: false, table: false, collection: false }), null, false))).toBe("no_order_method");
    // The till alone is not enough: one way customers order stays on (DAN-143).
    expect(codeOf(() => checkOrdering(on({ table: false, collection: false }), null, false))).toBe("no_order_method");
    // Collection, table service and delivery are switches of their own, alone or together (DAN-143, in place of DAN-89).
    for (const table of [false, true]) {
      for (const collection of [false, true]) {
        for (const delivery of [false, true]) {
          const settings = on({ table, collection, delivery, deliveryFeePence: 0, deliveryMinimumPence: 0 });
          expect(codeOf(() => checkOrdering(settings, null, false)), JSON.stringify({ table, collection, delivery })).toBe(table || collection || delivery ? "ok" : "no_order_method");
        }
      }
    }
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

  it("gives every way what the shop-wide switches say, for settings from before, but a delivery no cash (DAN-118)", () => {
    const before = on({ payInPerson: true, stripe: false, bankTransfer: false });
    const noCash = { ...after, inPerson: false };
    expect(byWay(before)).toEqual({ table: after, collection: after, delivery: noCash });
    expect(normalised(before).payments).toEqual({ table: after, collection: after, delivery: noCash });
    // Saved with cash on delivery before it was switched off: read as the cloud reads it.
    expect(byWay(on({ payments: { table: after, collection: after, delivery: { ...card, inPerson: true } } })).delivery).toEqual(card);
  });

  it("keeps the shop-wide switches saying what the ways that are on take", () => {
    const mixed = normalised(on({ payments: { table: after, collection: card, delivery: transfer } }));
    // Table service is off and delivery is off: their payments do not count, and ask for no bank details.
    expect([mixed.payInPerson, mixed.stripe, mixed.bankTransfer]).toEqual([false, true, false]);
    expect(codeOf(() => checkOrdering(mixed, null, false))).toBe("ok");
    const tables = normalised(on({ table: true, collection: false, payments: { table: after, collection: card, delivery: transfer } }));
    expect([tables.payInPerson, tables.stripe, tables.bankTransfer]).toEqual([true, false, false]);
    const delivering = normalised(on({ delivery: true, deliveryFeePence: 0, deliveryMinimumPence: 0, payments: { table: after, collection: card, delivery: transfer } }));
    expect(delivering.bankTransfer).toBe(true);
    expect(codeOf(() => checkOrdering(delivering, null, false))).toBe("bank_details_needed");
  });

  it("asks every way that is on to take something", () => {
    const none = on({ payments: { table: after, collection: nothing, delivery: card } });
    expect(codeOf(() => checkOrdering(none, null, false))).toBe("no_payment_method");
    expect(codeOf(() => checkOrdering({ ...none, table: true, collection: false }, null, false))).toBe("ok");
    // The till alone is not a way to order (DAN-89, DAN-143).
    expect(codeOf(() => checkOrdering(on({ table: false, collection: false, payments: { table: nothing, collection: nothing, delivery: nothing } }), null, false))).toBe("no_order_method");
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

describe("bank boxes that are not on the page (DAN-211, text 46)", () => {
  const half = { accountName: "Golden Dragon", sortCode: "12-3", accountNumber: "", referencePrefix: "" };
  const saved = { accountName: "Golden Dragon Ltd", sortCode: "123456", accountNumber: "12345678", referencePrefix: "GD" };

  it("a half-filled box blocks a save only while it is shown", () => {
    const settings = normalised({ ...DEFAULT_ORDERING, bankTransfer: false });
    expect(() => composeOrdering(settings, "", "", bankOnPage(true, half, null), false)).toThrow();
    expect(composeOrdering(settings, "", "", bankOnPage(false, half, null), false).bank).toBeNull();
  });

  it("keeps what the shop had saved when the boxes are hidden", () => {
    expect(bankOnPage(false, half, saved)).toEqual(saved);
    expect(bankOnPage(true, half, saved)).toEqual(half);
  });
});

describe("the limits of waiting orders that are reached (DAN-265)", () => {
  const opening = { open: true, reason: "owner" as const, since: null };

  it("says each limit once, in a set order, with the cloud's number", () => {
    const full = [
      { kind: "TRANSFER", limit: 100 },
      { kind: "PAID", limit: 25 },
      { kind: "PAID", limit: 25 },
      { kind: "LATER", limit: 5 },
    ] as unknown as Full[];
    expect(fullNow({ ...opening, full })).toEqual([
      { kind: "PAID", limit: 25 },
      { kind: "TRANSFER", limit: 100 },
    ]);
  });

  it("says nothing with room, for a demo, and for a cloud from before the limits", () => {
    expect(fullNow({ ...opening, full: [] })).toEqual([]);
    expect(fullNow(opening)).toEqual([]);
    expect(fullNow({ ...opening, full: null })).toEqual([]);
    expect(fullNow(null)).toEqual([]);
  });
});

describe("a delivery fee as a person types it (DAN-211, text 36)", () => {
  const save = async (fee: string, minimum: string) => {
    const { composeOrdering, DEFAULT_ORDERING, EMPTY_BANK } = await import("./ordering");
    return composeOrdering({ ...DEFAULT_ORDERING, delivery: true }, fee, minimum, EMPTY_BANK, false).settings;
  };

  it("reads 2,50 and £ 2.50 as £2.50", async () => {
    expect((await save("2,50", "£ 10")).deliveryFeePence).toBe(250);
    expect((await save("£ 2.50", "0")).deliveryMinimumPence).toBe(0);
  });

  it("says how to write it when a filled box cannot be read or is above £100, and keeps the other sentence for an empty box", async () => {
    for (const fee of ["2.50 pounds", "150", "1,000"]) await expect(save(fee, "10")).rejects.toMatchObject({ code: "delivery_unreadable" });
    await expect(save("", "10")).rejects.toMatchObject({ code: "delivery_needs_fee" });
  });
});

describe("how far the shop delivers, in its own words (DAN-211, text 33)", () => {
  it("takes 60 letters at most, in either language, and reads what was saved", () => {
    expect(codeOf(() => checkOrdering(on({ deliveryAreaEn: "within 3 miles", deliveryAreaZh: "" }), null, false))).toBe("ok");
    expect(codeOf(() => checkOrdering(on({ deliveryAreaZh: "\u5167".repeat(60) }), null, false))).toBe("ok");
    expect(codeOf(() => checkOrdering(on({ deliveryAreaEn: "a".repeat(61) }), null, false))).toBe("delivery_area_too_long");
    expect(normalizeSetup({ settings: { ...DEFAULT_ORDERING, deliveryAreaEn: "RG1 to RG6" } }).settings.deliveryAreaEn).toBe("RG1 to RG6");
    expect("deliveryAreaEn" in normalizeSetup({ settings: DEFAULT_ORDERING }).settings).toBe(false);
  });
});
