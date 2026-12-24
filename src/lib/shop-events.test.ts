import { describe, expect, it } from "vitest";
import { reloadFor, SHOP_EVENT_KINDS } from "./shop-events";

describe("the shop's live events", () => {
  it("are named as the cloud sends them", () => {
    expect([...SHOP_EVENT_KINDS]).toEqual(["order", "catalog", "customers", "theme", "settings", "printing", "floorplan", "booking", "bank_transfer", "resync"]);
  });

  it("load again only the part that changed", () => {
    expect(reloadFor("order")).toBe("order");
    expect(reloadFor("catalog")).toBe("menu");
    expect(reloadFor("customers")).toBe("customers");
    expect(reloadFor("settings")).toBe("settings");
    expect(reloadFor("printing")).toBe("printing");
  });

  it("load only the floor plan for the cloud's `floorplan`, never the whole shop", () => {
    // Sent for every table that opens or closes, each change to a table's cart and each call from a table.
    expect(reloadFor("floorplan")).toBe("floor");
  });

  it("a booking event reloads bookings (DAN-157)", () => {
    // Made, changed, seated, cancelled or seen: the Bookings page, the floor plan and the unseen count load again.
    expect(reloadFor("booking")).toBe("bookings");
  });

  it("a bank transfer's own event reloads the transfers alone (DAN-272)", () => {
    expect(reloadFor("bank_transfer")).toBe("transfers");
  });

  it("load everything for a resync, a theme change and a kind from a newer cloud", () => {
    expect(reloadFor("resync")).toBe("all");
    expect(reloadFor("theme")).toBe("all");
    expect(reloadFor("floor_plan")).toBe("all");
    expect(reloadFor("something_new")).toBe("all");
  });
});
