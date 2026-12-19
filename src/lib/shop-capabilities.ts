import { ALLERGENS_GROUP, carried, type ConstraintGroup } from "./constraints";
import type { MenuItem } from "./types";
import type { OrderingSettings, ShopType } from "./ordering";
import { SHOP_TYPES } from "./ordering";

/**
 * What each kind of shop shows in the dashboard (19 Dec 2026). The kind
 * chooses the focused interface: features that do not belong to it stay
 * hidden, rather than shown as off. A leftover switch already on in the
 * cloud still shows, so an older shop does not lose a live way of ordering
 * or its orders.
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
  /** Food allergen fields and the allergens constraint group. */
  allergens: boolean;
  /** Catalogue wording for a retail shop, instead of Menu. */
  catalogue: boolean;
};

export const SHOP_CAPABILITIES: Record<ShopType, ShopCapabilities> = {
  stall: { tableService: false, delivery: false, eatIn: false, kitchen: true, printers: true, allergens: true, catalogue: false },
  retail: { tableService: false, delivery: false, eatIn: false, kitchen: false, printers: false, allergens: false, catalogue: true },
  takeaway: { tableService: false, delivery: true, eatIn: false, kitchen: true, printers: true, allergens: true, catalogue: false },
  cafe: { tableService: false, delivery: false, eatIn: true, kitchen: true, printers: true, allergens: true, catalogue: false },
  restaurant: { tableService: true, delivery: true, eatIn: true, kitchen: true, printers: true, allergens: true, catalogue: false },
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

/** Allergen fields: food shops, or a retail shop whose items already carry allergens. */
export function showsAllergens(type: ShopType, alreadyTagged = false): boolean {
  return capabilitiesOf(type).allergens || alreadyTagged;
}

export function usesCatalogue(type: ShopType): boolean {
  return capabilitiesOf(type).catalogue;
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

/** Whether any item already carries an allergen, so a retail shop still sees those fields. */
export function itemsCarryAllergens(items: Pick<MenuItem, "allergens" | "constraints">[]): boolean {
  return items.some((item) => carried(item).some((ref) => ref.startsWith(`${ALLERGENS_GROUP}/`)));
}

/** Constraint groups the item editor offers: allergens hidden for retail unless already tagged. */
export function shownConstraintGroups(type: ShopType, groups: ConstraintGroup[], alreadyTagged = false): ConstraintGroup[] {
  if (showsAllergens(type, alreadyTagged)) return groups;
  return groups.filter((group) => group.id !== ALLERGENS_GROUP);
}

/** Every kind has a capability row. */
export function capabilityKinds(): readonly ShopType[] {
  return SHOP_TYPES;
}
