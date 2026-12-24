/**
 * What the Dan cloud's live channel says changed in the shop, by the names
 * the cloud sends (its `ShopEventKind`). `floorplan` is one word there.
 */
export const SHOP_EVENT_KINDS = ["order", "catalog", "customers", "theme", "settings", "printing", "floorplan", "booking", "bank_transfer", "resync"] as const;
export type ShopEventKind = (typeof SHOP_EVENT_KINDS)[number];

/** The part of the shop an event asks the dashboard to load again. */
export type Reload = "order" | "menu" | "customers" | "settings" | "printing" | "floor" | "bookings" | "transfers" | "all";

/**
 * What to load again for an event. The floor plan's own (DAN-81, DAN-130):
 * the owner changed the plan, a table's key was reissued, a table opened,
 * was joined, started paying or closed, its shared cart changed or it
 * called staff. Those reload only the Floor plan pages, never the whole
 * shop. A table booking made, changed, seated, cancelled or seen (DAN-157)
 * reloads only what shows bookings: the Bookings page, the floor plan and
 * the unseen count. A bank transfer that started to wait, ran out or was marked
 * not received (DAN-272) reloads only the list of transfers; one marked Paid
 * comes as an order. A kind this dashboard does not know loads everything, as `resync`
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
    case "bank_transfer":
      return "transfers";
    default:
      return "all";
  }
}
