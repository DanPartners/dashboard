/**
 * What the Dan cloud's live channel says changed in the shop, by the names
 * the cloud sends (its `ShopEventKind`). `floorplan` is one word there.
 */
export const SHOP_EVENT_KINDS = ["order", "catalog", "customers", "theme", "settings", "printing", "floorplan", "booking", "resync"] as const;
export type ShopEventKind = (typeof SHOP_EVENT_KINDS)[number];

/** The part of the shop an event asks the dashboard to load again. */
export type Reload = "order" | "menu" | "customers" | "settings" | "printing" | "floor" | "bookings" | "all";

/**
 * What to load again for an event. The floor plan's own (DAN-81, DAN-130):
 * the owner changed the plan, a table's key was reissued, a table opened,
 * was joined, started paying or closed, its shared cart changed or it
 * called staff. Those reload only the Floor plan pages, never the whole
 * shop. A table booking made, changed, seated, cancelled or seen (DAN-157)
 * reloads only what shows bookings: the Bookings page, the floor plan and
 * the unseen count. A kind this dashboard does not know loads everything, as `resync`
 * does, so a newer cloud is never ignored.
 */
export function reloadFor(kind: string): Reload {
  switch (kind) {
    case "order":
      return "order";
    case "catalog":
      return "menu";
    case "customers":
      return "customers";
    case "settings":
      return "settings";
    case "printing":
      return "printing";
    case "floorplan":
      return "floor";
    case "booking":
      return "bookings";
    default:
      return "all";
  }
}
