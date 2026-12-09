import { describe, expect, it } from "vitest";
import { focusRoute, normalizeFocus } from "./focus";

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
