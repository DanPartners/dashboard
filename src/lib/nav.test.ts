import { describe, expect, it } from "vitest";
import { FLOOR_ROUTE } from "./floor";
import { KITCHEN_ROUTE } from "./focus";
import { NAV_ITEMS, navCount, navTag, visibleNav } from "./nav";

describe("the dashboard menu", () => {
  it("shows Floor plan only while table service is on (DAN-155)", () => {
    const floor = NAV_ITEMS.find((item) => item.href === FLOOR_ROUTE);
    expect(floor?.tables).toBe(true);
    expect(NAV_ITEMS.map((item) => item.href).indexOf(FLOOR_ROUTE)).toBe(1);

    const off = visibleNav(NAV_ITEMS, { tables: false, kitchen: false });
    expect(off.map((item) => item.href)).not.toContain(FLOOR_ROUTE);
    expect(off.map((item) => item.href)).not.toContain(KITCHEN_ROUTE);
    expect(off.at(-1)?.href).toBe("/shop/settings");
    expect(visibleNav(NAV_ITEMS, { tables: true, kitchen: false }).map((item) => item.href)).toContain(FLOOR_ROUTE);
  });

  it("still hides the kitchen link until the shop uses kitchen screens", () => {
    expect(visibleNav(NAV_ITEMS, { tables: true, kitchen: false }).some((item) => item.href === KITCHEN_ROUTE)).toBe(false);
    expect(visibleNav(NAV_ITEMS, { tables: false, kitchen: true }).some((item) => item.href === KITCHEN_ROUTE)).toBe(true);
  });

  it("keeps Bookings, and not Floor plan, with table service off while a booking is still to come (DAN-211, text 43)", () => {
    const shown = visibleNav(NAV_ITEMS, { tables: false, kitchen: false, bookingsAhead: true }).map((item) => item.href);
    expect(shown).toContain("/shop/bookings");
    expect(shown).not.toContain(FLOOR_ROUTE);
    expect(visibleNav(NAV_ITEMS, { tables: false, kitchen: false, bookingsAhead: false }).map((item) => item.href)).not.toContain("/shop/bookings");
  });

  it("hides a visitor's links and nothing else", () => {
    const shown = visibleNav(NAV_ITEMS, { tables: true, kitchen: false, visitor: true }, ["/shop/loyalty"]);
    expect(shown.map((item) => item.href)).toContain(FLOOR_ROUTE);
    expect(shown.map((item) => item.href)).not.toContain("/shop/loyalty");
  });

  it("the Bookings item shows the unseen count while above 0 (DAN-157)", () => {
    const bookings = NAV_ITEMS.find((item) => item.href === "/shop/bookings")!;
    const orders = NAV_ITEMS.find((item) => item.href === "/shop/orders")!;
    expect(navCount(bookings, { bookings: 3, orders: 0 })).toBe(3);
    expect(navCount(bookings, { bookings: 0, orders: 2 })).toBeNull();
    expect(navCount(orders, { bookings: 3, orders: 0 })).toBeNull();
  });

  it("the Orders item shows how many need someone while above 0 (DAN-267, DAN-272)", () => {
    const orders = NAV_ITEMS.find((item) => item.href === "/shop/orders")!;
    expect(navCount(orders, { bookings: 0, orders: 3 })).toBe(3);
    // Calls from tables that nobody has marked as seen, beside Floor plan (DAN-211, text 54).
    const floor = NAV_ITEMS.find((item) => item.href === "/shop/floor")!;
    expect(navCount(floor, { bookings: 3, orders: 3, calls: 2 })).toBe(2);
    expect(navCount(floor, { bookings: 3, orders: 3, calls: 0 })).toBeNull();
    expect(navCount(floor, { bookings: 3, orders: 3 })).toBeNull();
    expect(NAV_ITEMS.filter((item) => item.count).map((item) => item.href)).toEqual(["/shop/orders", "/shop/floor", "/shop/bookings"]);
  });

  it("shows Bookings only while table service is on, as Floor plan (RK, 17 Dec 2026, DAN-162)", () => {
    const bookings = NAV_ITEMS.find((item) => item.href === "/shop/bookings")!;
    expect(bookings.tables).toBe(true);
    expect(visibleNav(NAV_ITEMS, { tables: false, kitchen: false }).map((item) => item.href)).not.toContain("/shop/bookings");
    expect(visibleNav(NAV_ITEMS, { tables: true, kitchen: false }).map((item) => item.href)).toContain("/shop/bookings");
  });

  it("tags Loyalty and Bookings Pro on every plan, and nothing else (DAN-162)", () => {
    const tagged = NAV_ITEMS.filter((item) => navTag(item) === "pro").map((item) => item.href);
    expect(tagged).toEqual(["/shop/bookings", "/shop/loyalty"]);
    expect(navTag(NAV_ITEMS.find((item) => item.href === "/shop/orders")!)).toBeNull();
  });

  it("hides Loyalty from a kind of shop that does not have it: a stall (RK, 20 Dec 2026, DAN-174)", () => {
    const loyalty = NAV_ITEMS.find((item) => item.href === "/shop/loyalty")!;
    expect(loyalty.loyalty).toBe(true);
    const stall = visibleNav(NAV_ITEMS, { tables: false, kitchen: true, loyalty: false }).map((item) => item.href);
    expect(stall).not.toContain("/shop/loyalty");
    expect(stall).toEqual(["/shop/orders", KITCHEN_ROUTE, "/shop/menu", "/shop/sales", "/shop/settings"]);
    // Every other kind keeps it, and a caller that does not say keeps it too.
    expect(visibleNav(NAV_ITEMS, { tables: false, kitchen: false, loyalty: true }).map((item) => item.href)).toContain("/shop/loyalty");
    expect(visibleNav(NAV_ITEMS, { tables: false, kitchen: false }).map((item) => item.href)).toContain("/shop/loyalty");
  });
});
