import { describe, expect, it } from "vitest";
import { focusAllows, focusRoute, normalizeFocus } from "./focus";

describe("the saved lock", () => {
  it("keeps New order, the orders board or the kitchen screen, and nothing else", () => {
    expect(normalizeFocus({ position: "till" })).toEqual({ position: "till" });
    expect(normalizeFocus({ position: "board" })).toEqual({ position: "board" });
    expect(normalizeFocus({ position: "stations" })).toEqual({ position: "stations" });
    expect(focusRoute({ position: "stations" })).toBe("/shop/kitchen");
    expect(normalizeFocus({ position: "office" })).toBeNull();
    expect(normalizeFocus("kitchen")).toBeNull();
    expect(normalizeFocus(null)).toBeNull();
    expect(focusRoute({ position: "till" })).toBe("/shop/orders/new");
    expect(focusRoute({ position: "board" })).toBe("/shop/orders");
  });

  it("reads an old kitchen, pass or view lock as locked to the orders board", () => {
    expect(normalizeFocus({ position: "kitchen" })).toEqual({ position: "board" });
    expect(normalizeFocus({ position: "pass" })).toEqual({ position: "board" });
    expect(normalizeFocus({ position: "view", view: "kitchen" })).toEqual({ position: "board" });
    expect(normalizeFocus({ position: "view", view: "packing" })).toEqual({ position: "board" });
    expect(normalizeFocus({ position: "view" })).toEqual({ position: "board" });
  });
});

describe("what a locked tablet may show (DAN-172)", () => {
  it("is its own screen", () => {
    expect(focusAllows({ position: "board" }, "/shop/orders")).toBe(true);
    expect(focusAllows({ position: "till" }, "/shop/orders/new")).toBe(true);
    expect(focusAllows({ position: "stations" }, "/shop/kitchen")).toBe(true);
  });

  it("is also an order's own page, for a tablet locked to the board", () => {
    expect(focusAllows({ position: "board" }, "/shop/orders/7f3a")).toBe(true);
  });

  it("is never Create order or a page under an order, for a tablet locked to the board", () => {
    expect(focusAllows({ position: "board" }, "/shop/orders/new")).toBe(false);
    expect(focusAllows({ position: "board" }, "/shop/orders/7f3a/anything")).toBe(false);
    expect(focusAllows({ position: "board" }, "/shop/settings")).toBe(false);
  });

  it("is no order's page for a tablet locked to the till or the kitchen", () => {
    expect(focusAllows({ position: "till" }, "/shop/orders/7f3a")).toBe(false);
    expect(focusAllows({ position: "stations" }, "/shop/orders/7f3a")).toBe(false);
    expect(focusAllows({ position: "till" }, "/shop/orders")).toBe(false);
  });
});
