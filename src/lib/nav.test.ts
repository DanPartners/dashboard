import { describe, expect, it } from "vitest";
import { FLOOR_ROUTE } from "./floor";
import { KITCHEN_ROUTE } from "./focus";
import { NAV_ITEMS, navCount, visibleNav } from "./nav";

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

  it("hides a visitor's links and nothing else", () => {
    const shown = visibleNav(NAV_ITEMS, { tables: true, kitchen: false, visitor: true }, ["/shop/loyalty"]);
    expect(shown.map((item) => item.href)).toContain(FLOOR_ROUTE);
    expect(shown.map((item) => item.href)).not.toContain("/shop/loyalty");
  });

  it("the Bookings item shows the unseen count while above 0 (DAN-157)", () => {
    const bookings = NAV_ITEMS.find((item) => item.href === "/shop/bookings")!;
    const orders = NAV_ITEMS.find((item) => item.href === "/shop/orders")!;
    expect(navCount(bookings, { bookings: 3 })).toBe(3);
    expect(navCount(bookings, { bookings: 0 })).toBeNull();
    expect(navCount(orders, { bookings: 3 })).toBeNull();
  });
});
