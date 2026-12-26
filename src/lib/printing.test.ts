import { describe, expect, it } from "vitest";
import { DEFAULT_BOARD } from "./board";
import { billTotals, isAccepting, onPrintingChange, printedOrder, printingBill, printingOrder, setPrintingBill, setPrintingOrder } from "./printing";
import type { Order } from "./types";

const order = (over: Partial<Order> = {}): Order => ({
  id: "o1",
  number: 42,
  createdAt: "2026-12-02T14:05:00.000Z",
  source: "online",
  fulfilment: "collection",
  status: "new",
  customerName: "Amy",
  phone: "07700 900123",
  address: "",
  notes: "No onions",
  lines: [
    {
      itemId: "i1",
      number: 3,
      nameEn: "Original Osaka",
      nameZh: "元祖大阪",
      qty: 2,
      unitPricePence: 850,
      kind: "item",
      components: [],
      options: [{ groupId: "g", groupEn: "Pieces", groupZh: "粒數", choiceId: "eight", nameEn: "8 pieces", nameZh: "8粒", pricePence: 150 }],
      addons: [{ id: "a1", nameEn: "Extra mayo", nameZh: "加沙律醬", kind: "fixed", value: 50, amountPence: 100 }],
    },
  ],
  totalPence: 1980,
  addons: [{ id: "svc", nameEn: "Service", nameZh: "服務費", kind: "percent", value: 1000, amountPence: 180 }],
  payment: { method: "card", status: "paid" },
  ...over,
});

describe("a printed ticket (DAN-107)", () => {
  it("is the order with prices: each line with its choices, extras and what it came to, the charges and the total", () => {
    const printed = printedOrder(order());
    expect(printed.lines).toHaveLength(1);
    expect(printed.lines[0]).toMatchObject({ number: 3, nameEn: "Original Osaka", nameZh: "元祖大阪", qty: 2, totalPence: 2 * 850 + 100 });
    expect(printed.lines[0].details.map((detail) => [detail.nameEn, detail.addon])).toEqual([
      ["8 pieces", false],
      ["Extra mayo", true],
    ]);
    expect(printed.charges).toEqual([{ id: "svc", nameEn: "Service", nameZh: "服務費", rate: "10%", amount: "£1.80" }]);
    expect(printed.totalPence).toBe(1980);
  });

  it("keeps with each line the allergens the order kept, for the words under it (DAN-308)", () => {
    const allergens = { listed: [{ id: "eggs", nameEn: "Eggs", nameZh: "蛋" }], notGivenFor: [] };
    const line = order().lines[0];
    expect(printedOrder(order({ lines: [{ ...line, allergens }] })).lines[0].allergens).toEqual(allergens);
    // An order from before the cloud kept them has none to say.
    expect(printedOrder(order()).lines[0].allergens).toBeNull();
  });

  it("says paid, not paid yet, or nothing for an old order without a payment", () => {
    expect(printedOrder(order()).paid).toBe(true);
    expect(printedOrder(order({ payment: { method: "at_shop", status: "due" } })).paid).toBe(false);
    expect(printedOrder(order({ payment: null })).paid).toBeNull();
  });

  it("says a cancelled order is cancelled, and no other is", () => {
    expect(printedOrder(order({ status: "cancelled" })).cancelled).toBe(true);
    for (const status of ["new", "preparing", "ready", "completed"] as const) {
      expect(printedOrder(order({ status })).cancelled).toBe(false);
    }
  });

  it("puts the promo code after the charges, and a free order is paid (DAN-67)", () => {
    const promo = { codeId: "c1", code: "LUNCH10", kind: "fixed" as const, value: 200, amountPence: -200 };
    const printed = printedOrder(order({ promo, totalPence: 1780 }));
    expect(printed.charges.map((charge) => [charge.nameEn, charge.amount])).toEqual([
      ["Service", "£1.80"],
      ["Code LUNCH10", "−£2.00"],
    ]);
    expect(printedOrder(order({ promo, totalPence: 0, payment: { method: "at_shop", status: "paid", free: true } })).paid).toBe(true);
  });

  it("puts no phone number or address on paper unless it is a delivery", () => {
    const collection = printedOrder(order({ address: "1 High St" }));
    expect(collection.phone).toBe("");
    expect(collection.address).toBe("");
    expect(collection.deliveryFeePence).toBeNull();
    const delivery = printedOrder(
      order({ fulfilment: "delivery", address: " 1 High St, Leeds ", deliveryFeePence: 250, payment: { method: "at_shop", status: "due" } }),
    );
    expect(delivery.phone).toBe("07700 900123");
    expect(delivery.address).toBe("1 High St, Leeds");
    expect(delivery.deliveryFeePence).toBe(250);
    expect(delivery.cashOnDelivery).toBe(true);
    expect(printedOrder(order({ fulfilment: "delivery", address: "1 High St" })).cashOnDelivery).toBe(false);
  });

  it("opens a set meal into its dishes", () => {
    const set = order({
      lines: [{ itemId: "s", number: 20, nameEn: "Set A", nameZh: "A餐", qty: 1, unitPricePence: 1200, kind: "set", components: [{ number: 3, nameEn: "Original Osaka", nameZh: "元祖大阪", qty: 1 }] }],
    });
    expect(printedOrder(set).lines[0].parts).toEqual([{ nameEn: "Original Osaka", nameZh: "元祖大阪", qty: 1 }]);
  });
});

describe("accepting an order", () => {
  it("is moving it on out of New, to any later column, and not sending it back", () => {
    const fresh = order({ status: "new", column: null });
    expect(isAccepting(DEFAULT_BOARD, fresh, "preparing")).toBe(true);
    expect(isAccepting(DEFAULT_BOARD, fresh, "ready")).toBe(true);
    expect(isAccepting(DEFAULT_BOARD, fresh, "new")).toBe(false);
    const preparing = order({ status: "preparing", column: null });
    expect(isAccepting(DEFAULT_BOARD, preparing, "ready")).toBe(false);
    expect(isAccepting(DEFAULT_BOARD, preparing, "new")).toBe(false);
  });
});

describe("the order being printed", () => {
  it("is one at a time, and tells whoever is showing it", () => {
    const seen: (string | null)[] = [];
    const stop = onPrintingChange(() => seen.push(printingOrder()?.id ?? null));
    setPrintingOrder(order({ id: "a" }));
    setPrintingOrder(order({ id: "b" }));
    setPrintingOrder(null);
    stop();
    setPrintingOrder(order({ id: "c" }));
    expect(seen).toEqual(["a", "b", null]);
    setPrintingOrder(null);
  });
});

describe("a table's bill (DAN-81)", () => {
  it("adds up every open order at the table, what was paid and what is still to pay", () => {
    const bill = {
      table: "5",
      orders: [
        order({ id: "a", fulfilment: "eat_in", totalPence: 1200, payment: { method: "at_shop", status: "due" } }),
        order({ id: "b", fulfilment: "eat_in", totalPence: 800, payment: { method: "card", status: "paid" } }),
        order({ id: "c", fulfilment: "eat_in", totalPence: 450, payment: { method: "at_shop", status: "due" } }),
      ],
    };
    expect(billTotals(bill)).toEqual({ totalPence: 2450, paidPence: 800, toPayPence: 1650 });
    expect(billTotals({ table: "5", orders: [] })).toEqual({ totalPence: 0, paidPence: 0, toPayPence: 0 });
  });

  it("is printed instead of an order, and an order instead of it", () => {
    setPrintingBill({ table: "5", orders: [order({ id: "a" })] });
    expect(printingBill()?.table).toBe("5");
    expect(printingOrder()).toBeNull();
    setPrintingOrder(order({ id: "b" }));
    expect(printingBill()).toBeNull();
    expect(printingOrder()?.id).toBe("b");
    setPrintingBill({ table: "7", orders: [] });
    expect(printingOrder()).toBeNull();
    setPrintingBill(null);
    expect(printingBill()).toBeNull();
  });
});
