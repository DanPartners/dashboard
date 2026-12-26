import { describe, expect, it } from "vitest";
import { keepSlip, keptSlip, KEPT_SLIPS_KEY, type KeptSlip } from "./kept-slip";

function fakeStore() {
  const held = new Map<string, string>();
  return { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value), removeItem: (key: string) => void held.delete(key), held };
}
const slip: Omit<KeptSlip, "at"> = { lines: [{ number: 12, qty: 2, options: [], addons: [] }], billTicked: null, kind: null, phone: "", name: "", table: "", notes: "no onion", sent: [["mark", "key"]] };

describe("the order being made is kept on the device (DAN-211, text 25)", () => {
  it("shows again what was typed, with what it was sent with", () => {
    const store = fakeStore();
    keepSlip(store, "shop-a", "", slip, 1000);
    expect(keptSlip(store, "shop-a", "", 2000)).toEqual({ ...slip, at: 1000 });
  });

  it("each table has an order of its own, and so has Create order without a table", () => {
    const store = fakeStore();
    keepSlip(store, "shop-a", "5", { ...slip, table: "5", kind: "eat_in" }, 1000);
    expect(keptSlip(store, "shop-a", "7", 2000)).toBeNull();
    expect(keptSlip(store, "shop-a", "", 2000)).toBeNull();
    expect(keptSlip(store, "shop-a", "5", 2000)?.table).toBe("5");
  });

  it("does not follow to another shop on the same tablet", () => {
    const store = fakeStore();
    keepSlip(store, "shop-a", "", slip, 1000);
    expect(keptSlip(store, "shop-b", "", 2000)).toBeNull();
  });

  it("is forgotten once placed or emptied", () => {
    const store = fakeStore();
    keepSlip(store, "shop-a", "", slip, 1000);
    keepSlip(store, "shop-a", "", { ...slip, lines: [], notes: "", sent: [] }, 2000);
    expect(keptSlip(store, "shop-a", "", 3000)).toBeNull();
    expect(store.held.has(KEPT_SLIPS_KEY)).toBe(false);
  });

  it("is dropped after a day, and what cannot be read is no order", () => {
    const store = fakeStore();
    keepSlip(store, "shop-a", "", slip, 1000);
    expect(keptSlip(store, "shop-a", "", 1000 + 24 * 60 * 60 * 1000)).toBeNull();
    store.setItem(KEPT_SLIPS_KEY, "not json");
    expect(keptSlip(store, "shop-a", "", 2000)).toBeNull();
    store.setItem(KEPT_SLIPS_KEY, JSON.stringify({ "shop-a": { "": { lines: [{ number: "x", qty: 1 }, { number: 3, qty: 500 }], at: 1000 } } }));
    expect(keptSlip(store, "shop-a", "", 2000)?.lines).toEqual([{ number: 3, qty: 99, options: [], addons: [] }]);
  });
});
