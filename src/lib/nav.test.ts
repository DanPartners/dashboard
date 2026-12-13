import { describe, expect, it } from "vitest";
import { FLOOR_ROUTE } from "./floor";
import { KITCHEN_ROUTE } from "./focus";
import { NAV_ITEMS, visibleNav } from "./nav";

describe("the dashboard menu", () => {
  it("keeps Floor plan in the desktop menu and the phone menu when table service is off", () => {
    const floor = NAV_ITEMS.find((item) => item.href === FLOOR_ROUTE);
    expect(floor?.tables).toBeUndefined();
    expect(NAV_ITEMS.map((item) => item.href).indexOf(FLOOR_ROUTE)).toBe(1);

    const shown = visibleNav(NAV_ITEMS, { tables: false, kitchen: false });
    expect(shown.map((item) => item.href)).toContain(FLOOR_ROUTE);
    expect(shown.map((item) => item.href)).not.toContain(KITCHEN_ROUTE);
    expect(shown.at(-1)?.href).toBe("/shop/settings");
  });

  it("still hides the kitchen link until the shop uses kitchen screens", () => {
    expect(visibleNav(NAV_ITEMS, { tables: true, kitchen: false }).some((item) => item.href === KITCHEN_ROUTE)).toBe(false);
    expect(visibleNav(NAV_ITEMS, { tables: false, kitchen: true }).some((item) => item.href === KITCHEN_ROUTE)).toBe(true);
  });

  it("hides a visitor's links and nothing else", () => {
    const shown = visibleNav(NAV_ITEMS, { tables: false, kitchen: false, visitor: true }, ["/shop/loyalty"]);
    expect(shown.map((item) => item.href)).toContain(FLOOR_ROUTE);
    expect(shown.map((item) => item.href)).not.toContain("/shop/loyalty");
  });
});
