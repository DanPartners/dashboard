/**
 * Old addresses, and where each one goes now. They forward for good, so
 * bookmarks, a tablet's home screen, a banner's link and a Stripe link made
 * before a page moved or went keep working. Read by next.config.ts.
 *
 * `has` matches the query too (Next's redirect `has`): an entry with it is
 * tried before the plain one for the same address, as Next tries them in
 * order. The query string goes with the forward.
 */
export type MovedPage = {
  from: string;
  to: string;
  has?: { type: "query"; key: string; value?: string }[];
};

export const MOVED_PAGES: MovedPage[] = [
  // Pages that moved into Settings (DAN-33).
  { from: "/shop/ordering", to: "/shop/settings/ordering" },
  // The board's columns were a setting (DAN-90) until every shop had the same four (RK, 3 Dec 2026, DAN-118): to the board itself.
  { from: "/shop/board", to: "/shop/orders" },
  { from: "/shop/settings/flow", to: "/shop/orders" },
  // Stripe sent owners back here after connecting; the connection now lives under Integrations.
  { from: "/shop/payments", to: "/shop/settings/integrations/stripe" },
  { from: "/shop/tools", to: "/shop/settings/tables" },
  // Uber Direct is parked (RK, 1 Dec 2026, DAN-89): its page goes, and Integrations is Stripe's.
  { from: "/shop/settings/integrations/uber", to: "/shop/settings/integrations" },
  // The restaurant setup goes (RK, 1 Dec 2026, DAN-93). The Ticket page's order opens on its own page.
  { from: "/shop/ticket", has: [{ type: "query", key: "order", value: "(?<id>.+)" }], to: "/shop/orders/:id" },
  { from: "/shop/ticket", to: "/shop/orders" },
  // The views (the pass, the owner's own): the Orders board is where orders are made. The
  // kitchen's address is its own page again, the kitchen screen by station (DAN-133).
  { from: "/shop/pass", to: "/shop/orders" },
  { from: "/shop/view/:id", to: "/shop/orders" },
  // There is no shop server (RK, 1 Dec 2026, DAN-94): the page that connected to one by its address goes, and the owner signs in on the first page.
  { from: "/connect", to: "/" },
  // Nor staff: the activity log that was under Settings, Staff is a section of its own (DAN-94).
  { from: "/shop/settings/staff", to: "/shop/settings/activity" },
  { from: "/shop/settings/staff/activity", to: "/shop/settings/activity" },
  // Subscription is now Account, with the password and signing out (RK, 17 Dec 2026, DAN-161).
  { from: "/shop/settings/subscription", to: "/shop/settings/account" },
];
