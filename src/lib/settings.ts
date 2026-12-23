import type { CopyKey } from "./i18n";
import { squareCardsOff, type PaymentsStatus } from "./payments";

/**
 * Settings: every setting of the shop in one place, one page per section
 * (RK, 27 Nov 2026, DAN-33). Order of the list is the owner's order of need:
 * who the shop is, how it takes orders, its QR codes, its printers and
 * kitchen screens, what
 * was done in the shop, the outside services, and the owner's account (their
 * password and what the shop has agreed with Dan). Every section is the owner's: the owner is the only person who
 * signs in (DAN-94).
 */
export type SettingsSection = "shop" | "domain" | "ordering" | "tables" | "bookings" | "printers" | "kitchen" | "activity" | "integrations" | "ai" | "account";

export const SETTINGS_ROUTE = "/shop/settings";
export const settingsRoute = (section: SettingsSection) => `${SETTINGS_ROUTE}/${section}`;

export const SETTINGS_SECTIONS: { id: SettingsSection; label: CopyKey; gloss: CopyKey; hint: CopyKey }[] = [
  { id: "shop", label: "settingsShop", gloss: "settingsShopZh", hint: "settingsShopHint" },
  // The shop's web addresses and which one QR codes use, with the cloud.
  { id: "domain", label: "settingsDomain", gloss: "settingsDomainZh", hint: "settingsDomainHint" },
  { id: "ordering", label: "settingsOrdering", gloss: "settingsOrderingZh", hint: "settingsOrderingHint" },
  { id: "tables", label: "settingsTables", gloss: "settingsTablesZh", hint: "settingsTablesHint" },
  // Table bookings, on Dan Pro with table service on (DAN-157); listed only with table service on (DAN-162).
  { id: "bookings", label: "settingsBookings", gloss: "settingsBookingsZh", hint: "settingsBookingsHint" },
  // Kitchen printers that print by themselves, through the cloud (DAN-129).
  { id: "printers", label: "settingsPrinters", gloss: "settingsPrintersZh", hint: "settingsPrintersHint" },
  // Kitchen screens by station, on Dan Pro (DAN-133).
  { id: "kitchen", label: "settingsKitchen", gloss: "settingsKitchenZh", hint: "settingsKitchenHint" },
  // The activity log (DAN-44), its own page since there are no staff (RK, 1 Dec 2026, DAN-94).
  { id: "activity", label: "activityTitle", gloss: "activityTitleZh", hint: "settingsActivityHint" },
  { id: "integrations", label: "settingsIntegrations", gloss: "settingsIntegrationsZh", hint: "settingsIntegrationsHint" },
  // Dan Pro: the owner's own AI key, or Claude and ChatGPT through Dan's MCP.
  { id: "ai", label: "settingsAi", gloss: "settingsAiZh", hint: "settingsAiHint" },
  // The owner's account (RK, 17 Dec 2026, DAN-161): password, Dan Plan (the deal, Dan's terms and the plan) and signing out.
  { id: "account", label: "settingsAccount", gloss: "settingsAccountZh", hint: "settingsAccountHint" },
];

export type IntegrationState = "connected" | "attention" | "not_connected" | "needs_cloud" | "checking" | "disabled";

/** The POS the shop takes Dan card payments on: Square, or Stripe. */
export type PosChoice = "stripe" | "square";

/**
 * How the Stripe integration stands, from the cloud's payments status. It
 * needs attention when the account is started but cannot take charges, or
 * when Stripe holds its payouts.
 *
 * When the shop's till is Square, the cloud reports `connected` for Square,
 * not Stripe. Callers that show Stripe as a POS must use `stripePosState`.
 */
export function stripeState(status: { available: boolean; connected: boolean; accountReady?: boolean; payoutsEnabled?: boolean } | null, cloud: boolean): IntegrationState {
  if (!cloud) return "needs_cloud";
  if (!status) return "checking";
  if (!status.connected) return "not_connected";
  if (!status.accountReady) return "attention";
  // An older cloud does not say: no news is not a hold.
  if (status.payoutsEnabled === false) return "attention";
  return "connected";
}

/** The POS in use. An older cloud with no till is Stripe. */
export function chosenPos(status: { till?: string } | null | undefined): PosChoice {
  return status?.till === "square" ? "square" : "stripe";
}

/** Whether Square belongs on the Integrations list. */
export function showsSquarePos(status: { squareAvailable?: boolean; till?: string } | null | undefined): boolean {
  return Boolean(status?.squareAvailable || status?.till === "square");
}

/**
 * How Square stands as a POS. The other POS is disabled while Stripe is in
 * use, even when Square itself is not connected.
 */
export function squareState(
  status: {
    till?: string;
    squareReady?: boolean;
    squareRevoked?: boolean;
    squareProblem?: string | null;
    squareLocationId?: string | null;
    squareLocations?: PaymentsStatus["squareLocations"];
  } | null,
  cloud: boolean,
): IntegrationState {
  if (!cloud) return "needs_cloud";
  if (!status) return "checking";
  if (chosenPos(status) !== "square") return "disabled";
  if (status.squareRevoked || status.squareProblem || squareCardsOff(status)) return "attention";
  if (status.squareReady) return "connected";
  return "not_connected";
}

/**
 * How Stripe stands as a POS. Disabled while Square is in use, so switching
 * till does not make Stripe look disconnected.
 */
export function stripePosState(
  status: { available: boolean; connected: boolean; accountReady?: boolean; payoutsEnabled?: boolean; till?: string } | null,
  cloud: boolean,
): IntegrationState {
  if (!cloud) return "needs_cloud";
  if (!status) return "checking";
  if (chosenPos(status) === "square") return "disabled";
  return stripeState(status, cloud);
}

/**
 * The sections a shop sees: Table bookings only while table service is on,
 * as the menu's Bookings (RK, 17 Dec 2026, DAN-162), and AI assistant only
 * where the cloud has the assistant.
 */
export function shownSections(shop: { ai: boolean; tables: boolean; kitchen?: boolean; printers?: boolean }): typeof SETTINGS_SECTIONS {
  const kitchen = shop.kitchen ?? true;
  const printers = shop.printers ?? true;
  return SETTINGS_SECTIONS.filter(
    (section) =>
      (section.id !== "ai" || shop.ai) &&
      (section.id !== "bookings" || shop.tables) &&
      (section.id !== "kitchen" || kitchen) &&
      (section.id !== "printers" || printers),
  );
}
