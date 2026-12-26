import { describe, expect, it } from "vitest";
import { allergensGroup } from "./constraints";
import { SHOP_TYPES } from "./ordering";
import {
  allergensComeBackOn,
  capabilitiesOf,
  SHOP_CAPABILITIES,
  shopTypeSwitchNeedsConfirm,
  shownOrderWays,
  showsDelivery,
  showsKitchen,
  showsLoyalty,
  showsPrinters,
  showsTableService,
  showsTimedMenus,
  usesCatalogue,
} from "./shop-capabilities";

const off = { table: false, delivery: false, uberDirect: false };
const tablesOn = { table: true, delivery: false, uberDirect: false };
const deliveryOn = { table: false, delivery: true, uberDirect: false };

describe("what each kind of shop shows", () => {
  it("has a row for every kind, and nothing else", () => {
    expect(Object.keys(SHOP_CAPABILITIES)).toEqual([...SHOP_TYPES]);
  });

  it("gives a stall collection, the menu, payments and kitchen tools, and hides tables and delivery", () => {
    expect(capabilitiesOf("stall")).toMatchObject({ tableService: false, delivery: false, eatIn: false, kitchen: true, printers: true, catalogue: false });
    expect(shownOrderWays("stall", off)).toEqual(["collection"]);
    expect(showsTableService("stall", off)).toBe(false);
    expect(showsDelivery("stall", off)).toBe(false);
  });

  it("hides Loyalty from a stall, and keeps it for every other kind (RK, 20 Dec 2026, DAN-174)", () => {
    expect(showsLoyalty("stall")).toBe(false);
    for (const type of SHOP_TYPES.filter((kind) => kind !== "stall")) expect(showsLoyalty(type)).toBe(true);
  });

  it("gives an e-commerce shop collection, the catalogue and payments, and hides hospitality features", () => {
    expect(capabilitiesOf("retail")).toMatchObject({ tableService: false, delivery: false, eatIn: false, kitchen: false, printers: false, timedMenus: false, catalogue: true });
    expect(shownOrderWays("retail", off)).toEqual(["collection"]);
    expect(showsKitchen("retail")).toBe(false);
    expect(showsPrinters("retail")).toBe(false);
    expect(showsTimedMenus("retail")).toBe(false);
    expect(usesCatalogue("retail")).toBe(true);
    expect(usesCatalogue("stall")).toBe(false);
  });

  it("gives a takeaway collection, delivery, the menu and kitchen tools, and hides tables", () => {
    expect(capabilitiesOf("takeaway")).toMatchObject({ tableService: false, delivery: true, eatIn: false, kitchen: true });
    expect(shownOrderWays("takeaway", off)).toEqual(["collection", "delivery"]);
    expect(showsTableService("takeaway", off)).toBe(false);
  });

  it("gives a cafe collection, eat in at the counter and kitchen tools, and hides tables and delivery", () => {
    expect(capabilitiesOf("cafe")).toMatchObject({ tableService: false, delivery: false, eatIn: true, kitchen: true, printers: true });
    expect(shownOrderWays("cafe", off)).toEqual(["collection"]);
    expect(showsTableService("cafe", off)).toBe(false);
    expect(showsDelivery("cafe", off)).toBe(false);
  });

  it("gives a restaurant table service, delivery, collection and kitchen tools", () => {
    expect(capabilitiesOf("restaurant")).toMatchObject({ tableService: true, delivery: true, eatIn: true, kitchen: true, printers: true });
    expect(shownOrderWays("restaurant", off)).toEqual(["collection", "table", "delivery"]);
  });

  it("still shows a leftover way or kitchen already on, so live orders are not hidden", () => {
    expect(shownOrderWays("stall", tablesOn)).toEqual(["collection", "table"]);
    expect(shownOrderWays("retail", deliveryOn)).toEqual(["collection", "delivery"]);
    expect(shownOrderWays("cafe", { table: true, delivery: true, uberDirect: false })).toEqual(["collection", "table", "delivery"]);
    expect(showsKitchen("retail", true)).toBe(true);
    expect(showsPrinters("retail", true)).toBe(true);
  });

  it("offers menus by time of day to every kind that sells food, and to an e-commerce shop only while it has any (RK, 22 Dec 2026, DAN-201)", () => {
    for (const type of SHOP_TYPES.filter((kind) => kind !== "retail")) expect(showsTimedMenus(type), type).toBe(true);
    expect(showsTimedMenus("retail", true)).toBe(true);
  });

  it("knows when a change of kind brings the allergen question to every order: from e-commerce, while it is the owner's to choose (DAN-199, DAN-309)", () => {
    for (const next of ["stall", "takeaway", "cafe", "restaurant"] as const) expect(allergensComeBackOn("retail", next, [allergensGroup(false)]), next).toBe(true);
    // Already asked, or still an e-commerce shop: nothing changes.
    // Asked already, and yet only when something is tagged: a shop that sells food asks on every order.
    expect(allergensComeBackOn("retail", "takeaway", [allergensGroup(true, "when_tagged")])).toBe(true);
    // Nothing changes where the cloud asks on every order already.
    expect(allergensComeBackOn("retail", "takeaway", [{ ...allergensGroup(true), askFixed: true }])).toBe(false);
    expect(allergensComeBackOn("retail", "retail", [allergensGroup(false)])).toBe(false);
    // Switched off by hand in a shop that sells food: the owner's choice stays.
    expect(allergensComeBackOn("takeaway", "cafe", [allergensGroup(false)])).toBe(false);
    expect(allergensComeBackOn("takeaway", "retail", [allergensGroup(false)])).toBe(false);
  });

  it("asks before Settings changes the kind, and not when the same kind is picked again", () => {
    expect(shopTypeSwitchNeedsConfirm("stall", "retail")).toBe(true);
    expect(shopTypeSwitchNeedsConfirm("restaurant", "restaurant")).toBe(false);
  });
});
