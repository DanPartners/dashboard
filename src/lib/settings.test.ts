import { describe, expect, it } from "vitest";
import { MOVED_PAGES } from "./old-addresses";
import { SETTINGS_SECTIONS, chosenPos, settingsRoute, shownSections, showsSquarePos, squareState, stripePosState, stripeState } from "./settings";

describe("Settings", () => {
  it("lists the sections, in the owner's order of need", () => {
    // As the wiki's Settings table has them: Activity between QR codes and Integrations (DAN-94). No Order columns: one board for every shop (DAN-118). Printers after QR codes (DAN-129).
    // AI assistant sits with the outside services, before the owner's Account: password, Dan Plan and signing out (DAN-161).
    expect(SETTINGS_SECTIONS.map((section) => section.id)).toEqual(["shop", "domain", "ordering", "tables", "bookings", "printers", "kitchen", "activity", "integrations", "ai", "account"]);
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
      "/shop/settings/subscription",
      "/shop/tools",
    ]);
  });

  it("forwards Subscription to Account, where the plan now is (DAN-161)", () => {
    expect(MOVED_PAGES).toContainEqual({ from: "/shop/settings/subscription", to: "/shop/settings/account" });
  });

  it("shows Table bookings only with table service on, and AI assistant only with the assistant (DAN-162)", () => {
    const ids = (shop: { ai: boolean; tables: boolean }) => shownSections(shop).map((section) => section.id);
    expect(ids({ ai: true, tables: true })).toEqual(SETTINGS_SECTIONS.map((section) => section.id));
    expect(ids({ ai: true, tables: false })).not.toContain("bookings");
    expect(ids({ ai: true, tables: false })).toContain("tables");
    expect(ids({ ai: false, tables: true })).not.toContain("ai");
    expect(ids({ ai: false, tables: true })).toContain("bookings");
  });

  it("hides kitchen screens and printers when the kind of shop does not use them", () => {
    const ids = (shop: { ai: boolean; tables: boolean; kitchen: boolean; printers: boolean }) => shownSections(shop).map((section) => section.id);
    expect(ids({ ai: true, tables: false, kitchen: false, printers: false })).not.toContain("kitchen");
    expect(ids({ ai: true, tables: false, kitchen: false, printers: false })).not.toContain("printers");
    expect(ids({ ai: true, tables: false, kitchen: true, printers: true })).toContain("kitchen");
    expect(ids({ ai: true, tables: false, kitchen: true, printers: true })).toContain("printers");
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

  it("treats Stripe and Square as one POS choice, and disables the other", () => {
    const stripeOn = { available: true, connected: true, accountReady: true, payoutsEnabled: true, till: "none", squareAvailable: true, squareReady: false };
    const squareOn = { ...stripeOn, till: "square", connected: false, squareReady: true };
    expect(chosenPos(stripeOn)).toBe("stripe");
    expect(chosenPos(squareOn)).toBe("square");
    expect(chosenPos(null)).toBe("stripe");
    expect(showsSquarePos(stripeOn)).toBe(true);
    expect(showsSquarePos({ till: "none" })).toBe(false);
    expect(stripePosState(stripeOn, true)).toBe("connected");
    expect(squareState(stripeOn, true)).toBe("disabled");
    expect(stripePosState(squareOn, true)).toBe("disabled");
    expect(squareState(squareOn, true)).toBe("connected");
    expect(squareState({ till: "square", squareReady: false }, true)).toBe("not_connected");
    expect(squareState({ till: "square", squareRevoked: true }, true)).toBe("attention");
    // The location in use lost its card payments at Square (DAN-254). Another one without them is no matter.
    const places = [{ id: "L_HIGH", name: "High Street", takesCards: true }, { id: "L_NEW", name: "New shop", takesCards: false }];
    expect(squareState({ ...squareOn, squareLocationId: "L_NEW", squareLocations: places }, true)).toBe("attention");
    expect(squareState({ ...squareOn, squareLocationId: "L_HIGH", squareLocations: places }, true)).toBe("connected");
  });
});
