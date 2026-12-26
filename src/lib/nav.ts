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
 * `count`: a number beside it while above 0. Bookings: the online ones staff
 * have not seen (DAN-157) and the ones a guest cancelled (DAN-211, text 43). Orders: the orders in New and the bank transfers
 * that wait for the money (DAN-267, DAN-272). Floor plan: the calls from
 * tables that nobody has marked as seen (DAN-211, text 54).
 *
 * Floor plan shows only while table service is on (RK, 14 Dec 2026, DAN-155,
 * reversing 13 Dec), and so does Bookings (RK, 17 Dec 2026, DAN-162), which
 * also stays while a booking is still to come (DAN-211, text 43). Opened
 * from an old link with it off, each page says to switch table service on in
 * Settings, Ordering.
 *
 * A Pro feature's link carries a small Pro tag on every plan, and the lock
 * too on Dan Basic (DAN-162).
 *
 * `loyalty`: only for a kind of shop that has Loyalty. A stall does not
 * (RK, 20 Dec 2026, DAN-174); the page itself still opens from an old link.
 */
export type NavItem = {
  href: string;
  label: CopyKey;
  gloss: CopyKey;
  pro?: ProFeature;
  tables?: boolean;
  kitchen?: boolean;
  loyalty?: boolean;
  count?: "bookings" | "orders" | "calls";
};

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/shop/orders", label: "navOrders", gloss: "navOrdersZh", count: "orders" },
  { href: FLOOR_ROUTE, label: "navFloor", gloss: "navFloorZh", tables: true, count: "calls" },
  { href: KITCHEN_ROUTE, label: "navKitchen", gloss: "navKitchenZh", kitchen: true },
  { href: "/shop/bookings", label: "navBookings", gloss: "navBookingsZh", pro: "BOOKINGS", tables: true, count: "bookings" },
  { href: "/shop/menu", label: "navMenu", gloss: "navMenuZh" },
  FEATURES.stamps
    ? { href: "/shop/loyalty", label: "navStamps", gloss: "navStampsZh", loyalty: true }
    : { href: "/shop/loyalty", label: "navLoyalty", gloss: "navLoyaltyZh", pro: "LOYALTY", loyalty: true },
  { href: "/shop/sales", label: "navSales", gloss: "navSalesZh" },
  { href: SETTINGS_ROUTE, label: "navSettings", gloss: "navSettingsZh" },
];

/** The links a shop sees: table service, kitchen screens, Loyalty for its kind (shown unless told otherwise), and a demo visitor's limits. */
export function visibleNav(
  items: readonly NavItem[],
  shop: { tables: boolean; kitchen: boolean; loyalty?: boolean; visitor?: boolean; bookingsAhead?: boolean },
  hiddenForVisitor: readonly string[] = [],
): NavItem[] {
  // Bookings stays for as long as one is still to come, table service off too (DAN-211, text 43).
  const tables = (item: NavItem) => shop.tables || (item.count === "bookings" && Boolean(shop.bookingsAhead));
  return items.filter(
    (item) => (!shop.visitor || !hiddenForVisitor.includes(item.href)) && (!item.tables || tables(item)) && (!item.kitchen || shop.kitchen) && (!item.loyalty || shop.loyalty !== false),
  );
}

/** The tag beside a link: Pro for a Dan Pro feature, on every plan (DAN-162). */
export function navTag(item: NavItem): "pro" | null {
  return item.pro ? "pro" : null;
}

/** The number beside a link, or none while it is 0. */
export function navCount(item: NavItem, counts: { bookings: number; orders: number; calls?: number }): number | null {
  if (!item.count) return null;
  const count = counts[item.count] ?? 0;
  return count > 0 ? count : null;
}
