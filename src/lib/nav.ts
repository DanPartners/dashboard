import { FEATURES } from "./features";
import { FLOOR_ROUTE } from "./floor";
import { KITCHEN_ROUTE } from "./focus";
import type { CopyKey } from "./i18n";
import type { ProFeature } from "./plans";
import { SETTINGS_ROUTE } from "./settings";

/**
 * The dashboard menu (the desktop side menu and the phone menu share it).
 *
 * `tables`: only while table service is on.
 * `kitchen`: only while the shop uses kitchen screens.
 * `pro`: a Dan Pro feature, with a lock while the plan does not include it.
 * `count`: a number beside it while above 0 (DAN-157: online bookings staff
 * have not seen).
 *
 * Floor plan shows only while table service is on (RK, 14 Dec 2026, DAN-155,
 * reversing 13 Dec), and so does Bookings (RK, 17 Dec 2026, DAN-162). Opened
 * from an old link with it off, each page says to switch table service on in
 * Settings, Ordering.
 *
 * A Pro feature's link carries a small Pro tag on every plan, and the lock
 * too on Dan Basic (DAN-162).
 */
export type NavItem = {
  href: string;
  label: CopyKey;
  gloss: CopyKey;
  pro?: ProFeature;
  tables?: boolean;
  kitchen?: boolean;
  count?: "bookings";
};

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/shop/orders", label: "navOrders", gloss: "navOrdersZh" },
  { href: FLOOR_ROUTE, label: "navFloor", gloss: "navFloorZh", tables: true },
  { href: KITCHEN_ROUTE, label: "navKitchen", gloss: "navKitchenZh", kitchen: true },
  { href: "/shop/bookings", label: "navBookings", gloss: "navBookingsZh", pro: "BOOKINGS", tables: true, count: "bookings" },
  { href: "/shop/menu", label: "navMenu", gloss: "navMenuZh" },
  FEATURES.stamps
    ? { href: "/shop/loyalty", label: "navStamps", gloss: "navStampsZh" }
    : { href: "/shop/loyalty", label: "navLoyalty", gloss: "navLoyaltyZh", pro: "LOYALTY" },
  { href: "/shop/sales", label: "navSales", gloss: "navSalesZh" },
  { href: SETTINGS_ROUTE, label: "navSettings", gloss: "navSettingsZh" },
];

/** The links a shop sees: table service, kitchen screens, and a demo visitor's limits. */
export function visibleNav(items: readonly NavItem[], shop: { tables: boolean; kitchen: boolean; visitor?: boolean }, hiddenForVisitor: readonly string[] = []): NavItem[] {
  return items.filter((item) => (!shop.visitor || !hiddenForVisitor.includes(item.href)) && (!item.tables || shop.tables) && (!item.kitchen || shop.kitchen));
}

/** The tag beside a link: Pro for a Dan Pro feature, on every plan (DAN-162). */
export function navTag(item: NavItem): "pro" | null {
  return item.pro ? "pro" : null;
}

/** The number beside a link, or none while it is 0. */
export function navCount(item: NavItem, counts: { bookings: number }): number | null {
  if (!item.count) return null;
  const count = counts[item.count];
  return count > 0 ? count : null;
}
