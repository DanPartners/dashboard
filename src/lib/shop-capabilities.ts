import { ALLERGENS_GROUP, carried, draftOf, type ConstraintGroup, type GroupDraft } from "./constraints";
import type { MenuItem } from "./types";
import type { OrderingSettings, ShopType } from "./ordering";
import { SHOP_TYPES } from "./ordering";

/**
 * What each kind of shop shows in the dashboard (19 Dec 2026). The kind
 * chooses the focused interface: features that do not belong to it stay
 * hidden, rather than shown as off. A leftover switch already on in the
 * cloud still shows, so an older shop does not lose a live way of ordering
 * or its orders. Allergens stay available for every kind: an e-commerce
 * shop starts with them off, and can turn them on for food or edible goods.
 */
export type ShopCapabilities = {
  /** Table service, the floor plan, table cards and table bookings. */
  tableService: boolean;
  /** Delivery by the shop. */
  delivery: boolean;
  /** Eat in at the counter: New order offers Eat in or Takeaway. */
  eatIn: boolean;
  /** Kitchen screens. */
  kitchen: boolean;
  /** Kitchen printers. */
  printers: boolean;
  /** Whether allergens start on. Every kind can still turn them on or off. */
  allergensDefaultOn: boolean;
  /** Catalogue wording for an e-commerce shop, instead of Menu. */
  catalogue: boolean;
  /** The Loyalty link in the menus. Not for a stall (RK, 20 Dec 2026, DAN-174). */
  loyalty: boolean;
};

export const SHOP_CAPABILITIES: Record<ShopType, ShopCapabilities> = {
  stall: { tableService: false, delivery: false, eatIn: false, kitchen: true, printers: true, allergensDefaultOn: true, catalogue: false, loyalty: false },
  retail: { tableService: false, delivery: false, eatIn: false, kitchen: false, printers: false, allergensDefaultOn: false, catalogue: true, loyalty: true },
  takeaway: { tableService: false, delivery: true, eatIn: false, kitchen: true, printers: true, allergensDefaultOn: true, catalogue: false, loyalty: true },
  cafe: { tableService: false, delivery: false, eatIn: true, kitchen: true, printers: true, allergensDefaultOn: true, catalogue: false, loyalty: true },
  restaurant: { tableService: true, delivery: true, eatIn: true, kitchen: true, printers: true, allergensDefaultOn: true, catalogue: false, loyalty: true },
};

export function capabilitiesOf(type: ShopType): ShopCapabilities {
  return SHOP_CAPABILITIES[type];
}

type LiveOrdering = Pick<OrderingSettings, "table" | "delivery" | "uberDirect">;

/** Table service UI: the kind offers it, or the shop already has it on. */
export function showsTableService(type: ShopType, settings: Pick<OrderingSettings, "table">): boolean {
  return capabilitiesOf(type).tableService || settings.table;
}

/** Delivery UI: the kind offers it, or the shop already has delivery on. */
export function showsDelivery(type: ShopType, settings: Pick<OrderingSettings, "delivery" | "uberDirect">): boolean {
  return capabilitiesOf(type).delivery || settings.delivery || settings.uberDirect;
}

/** Kitchen screens and printers: the kind offers them, or they are already in use. */
export function showsKitchen(type: ShopType, inUse = false): boolean {
  return capabilitiesOf(type).kitchen || inUse;
}

export function showsPrinters(type: ShopType, inUse = false): boolean {
  return capabilitiesOf(type).printers || inUse;
}

/** Whether this kind starts with allergens asked. E-commerce starts with them off. */
export function allergensDefaultOn(type: ShopType): boolean {
  return capabilitiesOf(type).allergensDefaultOn;
}

export function usesCatalogue(type: ShopType): boolean {
  return capabilitiesOf(type).catalogue;
}

/** Whether the menus offer Loyalty: every kind but a stall. The page still opens from an old link. */
export function showsLoyalty(type: ShopType): boolean {
  return capabilitiesOf(type).loyalty;
}

/** Settings asks before a change of kind: the first pick in the setup does not. */
export function shopTypeSwitchNeedsConfirm(current: ShopType, next: ShopType): boolean {
  return current !== next;
}

/** The ordering switches this kind shows, keeping a leftover way that is already on. */
export function shownOrderWays(type: ShopType, settings: LiveOrdering): ("collection" | "table" | "delivery")[] {
  const ways: ("collection" | "table" | "delivery")[] = ["collection"];
  if (showsTableService(type, settings)) ways.push("table");
  if (showsDelivery(type, settings)) ways.push("delivery");
  return ways;
}

/** Whether any item already carries an allergen. */
export function itemsCarryAllergens(items: Pick<MenuItem, "allergens" | "constraints">[]): boolean {
  return items.some((item) => carried(item).some((ref) => ref.startsWith(`${ALLERGENS_GROUP}/`)));
}

/**
 * Drafts that turn allergens off for a kind that starts with them off,
 * unless an item already carries one. Null when nothing needs saving.
 */
export function draftsToDefaultAllergensOff(type: ShopType, groups: ConstraintGroup[], tagged: boolean): GroupDraft[] | null {
  if (allergensDefaultOn(type) || tagged) return null;
  const allergens = groups.find((group) => group.id === ALLERGENS_GROUP);
  if (!allergens?.on) return null;
  return groups.map((group) => {
    const draft = draftOf(group);
    return group.id === ALLERGENS_GROUP ? { ...draft, on: false } : draft;
  });
}

/** Every kind has a capability row. */
export function capabilityKinds(): readonly ShopType[] {
  return SHOP_TYPES;
}
