import { describe, expect, it } from "vitest";
import { allergensGroup } from "./constraints";
import { SHOP_TYPES } from "./ordering";
import {
  allergensDefaultOn,
  capabilitiesOf,
  draftsToDefaultAllergensOff,
  SHOP_CAPABILITIES,
  shopTypeSwitchNeedsConfirm,
  shownOrderWays,
  showsDelivery,
  showsKitchen,
  showsLoyalty,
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
    expect(capabilitiesOf("stall")).toMatchObject({ tableService: false, delivery: false, eatIn: false, kitchen: true, printers: true, allergensDefaultOn: true, catalogue: false });
    expect(shownOrderWays("stall", off)).toEqual(["collection"]);
    expect(showsTableService("stall", off)).toBe(false);
    expect(showsDelivery("stall", off)).toBe(false);
  });

  it("hides Loyalty from a stall, and keeps it for every other kind (RK, 20 Dec 2026, DAN-174)", () => {
    expect(showsLoyalty("stall")).toBe(false);
    for (const type of SHOP_TYPES.filter((kind) => kind !== "stall")) expect(showsLoyalty(type)).toBe(true);
  });

  it("gives an e-commerce shop collection, the catalogue and payments, hides hospitality features, and starts allergens off", () => {
    expect(capabilitiesOf("retail")).toMatchObject({ tableService: false, delivery: false, eatIn: false, kitchen: false, printers: false, allergensDefaultOn: false, catalogue: true });
    expect(shownOrderWays("retail", off)).toEqual(["collection"]);
    expect(showsKitchen("retail")).toBe(false);
    expect(showsPrinters("retail")).toBe(false);
    expect(allergensDefaultOn("retail")).toBe(false);
    expect(allergensDefaultOn("stall")).toBe(true);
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
    expect(capabilitiesOf("restaurant")).toMatchObject({ tableService: true, delivery: true, eatIn: true, kitchen: true, printers: true, allergensDefaultOn: true });
    expect(shownOrderWays("restaurant", off)).toEqual(["collection", "table", "delivery"]);
  });

  it("still shows a leftover way or kitchen already on, so live orders are not hidden", () => {
    expect(shownOrderWays("stall", tablesOn)).toEqual(["collection", "table"]);
    expect(shownOrderWays("retail", deliveryOn)).toEqual(["collection", "delivery"]);
    expect(shownOrderWays("cafe", { table: true, delivery: true, uberDirect: false })).toEqual(["collection", "table", "delivery"]);
    expect(showsKitchen("retail", true)).toBe(true);
    expect(showsPrinters("retail", true)).toBe(true);
  });

  it("turns allergens off for e-commerce unless an item already carries one", () => {
    const groups = [allergensGroup(true), { id: "g-legal", nameEn: "Legal", nameZh: "", locked: false, on: true, ask: "every_order" as const, confirmEn: "", confirmZh: "", entries: [] }];
    const drafts = draftsToDefaultAllergensOff("retail", groups, false);
    expect(drafts?.find((group) => group.id === "allergens")?.on).toBe(false);
    expect(draftsToDefaultAllergensOff("retail", groups, true)).toBeNull();
    expect(draftsToDefaultAllergensOff("stall", groups, false)).toBeNull();
    expect(draftsToDefaultAllergensOff("retail", [allergensGroup(false)], false)).toBeNull();
  });

  it("asks before Settings changes the kind, and not when the same kind is picked again", () => {
    expect(shopTypeSwitchNeedsConfirm("stall", "retail")).toBe(true);
    expect(shopTypeSwitchNeedsConfirm("restaurant", "restaurant")).toBe(false);
  });
});
