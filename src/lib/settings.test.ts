import { describe, expect, it } from "vitest";
import { MOVED_PAGES } from "./old-addresses";
import { SETTINGS_SECTIONS, settingsRoute, stripeState } from "./settings";

describe("Settings", () => {
  it("lists the sections, in the owner's order of need", () => {
    // As the wiki's Settings table has them: Activity between QR codes and Integrations (DAN-94). No Order columns: one board for every shop (DAN-118). Printers after QR codes (DAN-129).
    // AI assistant sits with the outside services, before the plan (Dan Pro).
    expect(SETTINGS_SECTIONS.map((section) => section.id)).toEqual(["shop", "domain", "ordering", "tables", "bookings", "printers", "kitchen", "activity", "integrations", "ai", "subscription"]);
  });

  it("forwards every page that moved into Settings to a section that exists", () => {
    const sections = SETTINGS_SECTIONS.map((section) => settingsRoute(section.id));
    const intoSettings = MOVED_PAGES.filter(({ to }) => to.startsWith("/shop/settings"));
    for (const { from, to } of intoSettings) {
      expect(sections.some((route) => to === route || to.startsWith(`${route}/`)), `${from} → ${to}`).toBe(true);
    }
    expect(intoSettings.map((page) => page.from).sort()).toEqual([
      "/shop/ordering",
      "/shop/payments",
      "/shop/settings/integrations/uber",
      "/shop/settings/staff",
      "/shop/settings/staff/activity",
      "/shop/tools",
    ]);
  });

  it("says how Stripe stands, and that a payout hold needs the owner", () => {
    const status = (extra: object) => ({ available: true, connected: true, accountReady: true, payoutsEnabled: true, ...extra });
    expect(stripeState(null, false)).toBe("needs_cloud");
    expect(stripeState(null, true)).toBe("checking");
    expect(stripeState(status({ connected: false, accountReady: false }), true)).toBe("not_connected");
    expect(stripeState(status({ accountReady: false }), true)).toBe("attention");
    expect(stripeState(status({ payoutsEnabled: false }), true)).toBe("attention");
    expect(stripeState(status({}), true)).toBe("connected");
    // An older cloud does not say whether Stripe pays out: that is not a hold.
    expect(stripeState(status({ payoutsEnabled: undefined }), true)).toBe("connected");
  });
});
