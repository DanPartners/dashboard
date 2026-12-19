import { describe, expect, it } from "vitest";
import { allergensGroup } from "./constraints";
import { SHOP_TYPES } from "./ordering";
import {
  capabilitiesOf,
  SHOP_CAPABILITIES,
  shopTypeSwitchNeedsConfirm,
  shownConstraintGroups,
  shownOrderWays,
  showsAllergens,
  showsDelivery,
  showsKitchen,
  showsPrinters,
  showsTableService,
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
    expect(capabilitiesOf("stall")).toMatchObject({ tableService: false, delivery: false, eatIn: false, kitchen: true, printers: true, allergens: true, catalogue: false });
    expect(shownOrderWays("stall", off)).toEqual(["collection"]);
    expect(showsTableService("stall", off)).toBe(false);
    expect(showsDelivery("stall", off)).toBe(false);
  });

  it("gives a retail shop collection, the catalogue and payments, and hides food and hospitality features", () => {
    expect(capabilitiesOf("retail")).toMatchObject({ tableService: false, delivery: false, eatIn: false, kitchen: false, printers: false, allergens: false, catalogue: true });
    expect(shownOrderWays("retail", off)).toEqual(["collection"]);
    expect(showsKitchen("retail")).toBe(false);
    expect(showsPrinters("retail")).toBe(false);
    expect(showsAllergens("retail")).toBe(false);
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
    expect(capabilitiesOf("restaurant")).toMatchObject({ tableService: true, delivery: true, eatIn: true, kitchen: true, printers: true, allergens: true });
    expect(shownOrderWays("restaurant", off)).toEqual(["collection", "table", "delivery"]);
  });

  it("still shows a leftover way or kitchen already on, so live orders are not hidden", () => {
    expect(shownOrderWays("stall", tablesOn)).toEqual(["collection", "table"]);
    expect(shownOrderWays("retail", deliveryOn)).toEqual(["collection", "delivery"]);
    expect(shownOrderWays("cafe", { table: true, delivery: true, uberDirect: false })).toEqual(["collection", "table", "delivery"]);
    expect(showsKitchen("retail", true)).toBe(true);
    expect(showsPrinters("retail", true)).toBe(true);
    expect(showsAllergens("retail", true)).toBe(true);
  });

  it("hides the allergens group for a retail shop unless an item already carries one", () => {
    const groups = [allergensGroup(true), { id: "g-legal", nameEn: "Legal", nameZh: "", locked: false, on: true, ask: "every_order" as const, confirmEn: "", confirmZh: "", entries: [] }];
    expect(shownConstraintGroups("retail", groups).map((group) => group.id)).toEqual(["g-legal"]);
    expect(shownConstraintGroups("retail", groups, true).map((group) => group.id)).toEqual(["allergens", "g-legal"]);
    expect(shownConstraintGroups("stall", groups).map((group) => group.id)).toEqual(["allergens", "g-legal"]);
  });

  it("asks before Settings changes the kind, and not when the same kind is picked again", () => {
    expect(shopTypeSwitchNeedsConfirm("stall", "retail")).toBe(true);
    expect(shopTypeSwitchNeedsConfirm("restaurant", "restaurant")).toBe(false);
  });
});
