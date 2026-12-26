import { ALLERGENS_GROUP, type ConstraintGroup } from "./constraints";
import type { OrderingSettings, ShopType } from "./ordering";
import { SHOP_TYPES } from "./ordering";

/**
 * What each kind of shop shows in the dashboard (19 Dec 2026). The kind
 * chooses the focused interface: features that do not belong to it stay
 * hidden, rather than shown as off. A leftover switch already on in the
 * cloud still shows, so an older shop does not lose a live way of ordering
 * or its orders. So do Printers and Menus by time of day while the shop has
 * any (RK, 22 Dec 2026, DAN-201): the cloud goes on using them, so the owner
 * needs the page to change or remove them. Allergens stay available for every kind: customers are
 * asked about them on every order in a shop that sells food or drink, which
 * is the cloud's to say (DAN-309).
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
  /** Menus by time of day, on the Menu page. */
  timedMenus: boolean;
  /** Catalogue wording for an e-commerce shop, instead of Menu. */
  catalogue: boolean;
  /** The Loyalty link in the menus. Not for a stall (RK, 20 Dec 2026, DAN-174). */
  loyalty: boolean;
};

export const SHOP_CAPABILITIES: Record<ShopType, ShopCapabilities> = {
  stall: { tableService: false, delivery: false, eatIn: false, kitchen: true, printers: true, timedMenus: true, catalogue: false, loyalty: false },
  retail: { tableService: false, delivery: false, eatIn: false, kitchen: false, printers: false, timedMenus: false, catalogue: true, loyalty: true },
  takeaway: { tableService: false, delivery: true, eatIn: false, kitchen: true, printers: true, timedMenus: true, catalogue: false, loyalty: true },
  cafe: { tableService: false, delivery: false, eatIn: true, kitchen: true, printers: true, timedMenus: true, catalogue: false, loyalty: true },
  restaurant: { tableService: true, delivery: true, eatIn: true, kitchen: true, printers: true, timedMenus: true, catalogue: false, loyalty: true },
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

/** Kitchen screens: the kind offers them, or they are already in use. */
export function showsKitchen(type: ShopType, inUse = false): boolean {
  return capabilitiesOf(type).kitchen || inUse;
}

/** Printers: the kind offers them, or the shop has one. */
export function showsPrinters(type: ShopType, hasAny = false): boolean {
  return capabilitiesOf(type).printers || hasAny;
}

/** Menus by time of day: the kind offers them, or the shop has one. */
export function showsTimedMenus(type: ShopType, hasAny = false): boolean {
  return capabilitiesOf(type).timedMenus || hasAny;
}

export function usesCatalogue(type: ShopType): boolean {
  return capabilitiesOf(type).catalogue;
}

/** Whether this kind sells food or drink, by the cloud's own rule: every kind but an e-commerce shop. */
export function sellsFood(type: ShopType): boolean {
  return type !== "retail";
}

/** Whether the menus offer Loyalty: every kind but a stall. The page still opens from an old link. */
export function showsLoyalty(type: ShopType): boolean {
  return capabilitiesOf(type).loyalty;
}

/** Settings asks before a change of kind: the first pick in the setup does not. */
export function shopTypeSwitchNeedsConfirm(current: ShopType, next: ShopType): boolean {
  return current !== next;
}

/**
 * Whether a change of kind brings the allergen question to every order (RK,
 * 22 Dec 2026, DAN-199; DAN-309): an e-commerce shop that may still choose,
 * about to become a kind that sells food. The cloud does it; Settings says so
 * first.
 */
export function allergensComeBackOn(current: ShopType, next: ShopType, groups: ConstraintGroup[]): boolean {
  return !sellsFood(current) && sellsFood(next) && groups.some((group) => group.id === ALLERGENS_GROUP && !group.askFixed);
}

/** The ordering switches this kind shows, keeping a leftover way that is already on. */
export function shownOrderWays(type: ShopType, settings: LiveOrdering): ("collection" | "table" | "delivery")[] {
  const ways: ("collection" | "table" | "delivery")[] = ["collection"];
  if (showsTableService(type, settings)) ways.push("table");
  if (showsDelivery(type, settings)) ways.push("delivery");
  return ways;
}

/** Every kind has a capability row. */
export function capabilityKinds(): readonly ShopType[] {
  return SHOP_TYPES;
}
