import { describe, expect, it } from "vitest";
import { changedFields, entriesOnTop, onTop, rowsOnTop, same } from "./own-changes";

describe("a save changes only what was changed on that page (DAN-211, text 35)", () => {
  it("knows plain data that is the same", () => {
    expect(same({ a: [1, { b: null }] }, { a: [1, { b: null }] })).toBe(true);
    expect(same({ a: [1] }, { a: [1, 2] })).toBe(false);
    expect(same({ a: undefined }, {})).toBe(true);
  });

  it("sends only the fields that differ from the page as it was opened", () => {
    expect(changedFields({ name: "Rice", price: 390, soldOut: false }, { name: "Steamed rice", price: 390, soldOut: false })).toEqual({ name: "Steamed rice" });
    expect(changedFields({ name: "Rice", list: ["a"] }, { name: "Rice", list: ["a"] })).toEqual({});
  });

  it("keeps what another device changed, and both changes of one switch go to the later save", () => {
    const was = { delivery: true, collection: true, payments: { collection: { card: true, cash: true } } };
    const live = { ...was, delivery: false };
    const now = { ...was, payments: { collection: { card: false, cash: true } } };
    expect(onTop(live, was, now)).toEqual({ delivery: false, collection: true, payments: { collection: { card: false, cash: true } } });
    expect(onTop({ ...was, delivery: false }, was, { ...was, delivery: true, collection: false })).toEqual({ ...was, delivery: false, collection: false });
    expect(onTop({ on: false }, { on: true }, { on: false })).toEqual({ on: false });
  });

  it("a list of dates or allergens goes by its entries", () => {
    expect(entriesOnTop(["2026-12-26"], [], ["2027-01-01"])).toEqual(["2026-12-26", "2027-01-01"]);
    expect(entriesOnTop(["peanuts"], [], ["milk"])).toEqual(["peanuts", "milk"]);
    expect(entriesOnTop(["a", "b"], ["a", "b"], ["b"])).toEqual(["b"]);
    expect(entriesOnTop(["b"], ["a", "b"], ["a", "b"])).toEqual(["b"]);
  });

  it("a charge taken away on one device stays away when the other changes another one", () => {
    const service = { id: "s", name: "Service charge", pence: 0 };
    const bag = { id: "b", name: "Carrier bag", pence: 10 };
    expect(rowsOnTop([bag], [service, bag], [service, { ...bag, pence: 20 }])).toEqual([{ ...bag, pence: 20 }]);
    expect(rowsOnTop([service, { ...bag, pence: 20 }], [service, bag], [bag])).toEqual([{ ...bag, pence: 20 }]);
  });

  it("a row added on either device stays, and a moved row keeps this page's order", () => {
    const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => ({ id, name: id }));
    expect(rowsOnTop([a, b, d], [a, b], [a, b, c])).toEqual([a, b, d, c]);
    expect(rowsOnTop([a, b, d], [a, b], [b, a])).toEqual([b, a, d]);
  });
});
