/**
 * Dan's plans for shops (RK, 2 Dec 2026, DAN-109): Dan Basic, which every
 * shop is on today, and Dan Pro, a subscription that unlocks every Pro
 * feature at once. The Dan cloud keeps a shop's plan; Dan sets it. Pro has
 * no price yet. A feature not built yet shows where it will live, locked on
 * Basic, and "Coming soon" either way. Sales shows only what is built
 * (DAN-224), so its two are not named there. The first built is the shop's
 * own address (RK, 3 Dec 2026, DAN-121), locked on Basic in Settings, Domain.
 * Stock counts (DAN-138) are locked on Basic in the item editor; kitchen
 * screens (DAN-133) in Settings, Kitchen screens, with no Kitchen page;
 * menu languages (DAN-137) in Menu, Languages. The assistant (DAN-140,
 * DAN-144) is locked on Basic at its chat button, in Settings, AI assistant,
 * and where Menu, Import a menu reads with AI.
 * Menus by time of day (DAN-166) are locked on Basic in Menu, Menus by time
 * of day; a cloud from before them does not offer the tool.
 */

export type Plan = "BASIC" | "PRO";

/** Dan Pro's features, by the names the cloud uses. */
export const PRO_FEATURES = [
  "BOOKINGS",
  "SALES_ANALYTICS",
  "REPORTS",
  "ORDERING_PAGE_CONTENT",
  "LOYALTY",
  "PROMO_CODES",
  "SCHEDULED_ORDERS",
  "FEE_DISCOUNT",
  "OWN_ADDRESS",
  "SHOP_ASSISTANT",
  "STOCK_COUNTS",
  "TABLE_CALLS",
  "KITCHEN_SCREENS",
  "MENU_LANGUAGES",
  "TIMED_MENUS",
] as const;
export type ProFeature = (typeof PRO_FEATURES)[number];

export type PlanFeature = { feature: ProFeature; unlocked: boolean; built: boolean };

export type ShopPlan = {
  plan: Plan;
  features: PlanFeature[];
  /** Banners the ordering page may have; null for no limit. */
  bannerLimit: number | null;
  videoBanners: boolean;
  /** What Dan's change of plan means for the shop, until somebody closes it (DAN-211, text 47). */
  notice?: PlanNotice | null;
  /** The plan is not read yet, or could not be read: nothing is locked meanwhile (DAN-211, text 47). */
  unknown?: "loading" | "failed";
};

/** Dan moved the shop to another plan: to which, and what the shop has that the move changes. */
export type PlanNotice = { to: Plan; timedMenus: boolean; stockCounts: boolean; tableCalls: boolean };

/** Dan Basic, as the cloud describes it: what the demo, and a cloud from before plans, are on. */
export const BASIC_PLAN: ShopPlan = {
  plan: "BASIC",
  features: PRO_FEATURES.map((feature) => ({ feature, unlocked: false, built: false })),
  bannerLimit: 1,
  videoBanners: false,
  notice: null,
};

const unknownPlan = (unknown: "loading" | "failed"): ShopPlan => ({
  plan: "BASIC",
  features: PRO_FEATURES.map((feature) => ({ feature, unlocked: true, built: true })),
  bannerLimit: null,
  videoBanners: true,
  unknown,
});

/** Until the plan is read, and when it cannot be read: no locks, and no plan named (DAN-211, text 47). */
export const LOADING_PLAN = unknownPlan("loading");
export const FAILED_PLAN = unknownPlan("failed");

/**
 * Where the shop stands with one feature: `locked` on a plan without it,
 * `soon` on a plan with it that is not built yet, `open` once it is both.
 */
export type FeatureState = "locked" | "soon" | "open";

export function featureState(plan: ShopPlan | null, feature: ProFeature): FeatureState {
  const found = (plan ?? BASIC_PLAN).features.find((entry) => entry.feature === feature);
  if (!found?.unlocked) return "locked";
  return found.built ? "open" : "soon";
}

/** Reads the cloud's answer, keeping only what this dashboard knows. */
export function readPlan(raw: unknown): ShopPlan {
  const value = (raw ?? {}) as Partial<ShopPlan>;
  const known = new Set<string>(PRO_FEATURES);
  const features = Array.isArray(value.features) ? value.features.filter((entry) => entry && known.has(entry.feature)) : [];
  return {
    plan: value.plan === "PRO" ? "PRO" : "BASIC",
    features: PRO_FEATURES.map((feature) => {
      const found = features.find((entry) => entry.feature === feature);
      return { feature, unlocked: Boolean(found?.unlocked), built: Boolean(found?.built) };
    }),
    bannerLimit: typeof value.bannerLimit === "number" ? value.bannerLimit : value.plan === "PRO" ? null : 1,
    videoBanners: value.videoBanners === true,
    notice: readNotice((raw as { planNotice?: unknown } | null)?.planNotice),
  };
}

function readNotice(raw: unknown): PlanNotice | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (value.to !== "PRO" && value.to !== "BASIC") return null;
  return { to: value.to, timedMenus: value.timedMenus === true, stockCounts: value.stockCounts === true, tableCalls: value.tableCalls === true };
}

/** The sentence Orders shows for a change of plan: only what is true for the shop (DAN-211, text 47). */
export function planNoticeWords(notice: PlanNotice): "planNowBasicBoth" | "planNowBasicTimed" | "planNowBasicCounts" | "planNowBasic" | "planNowProCalls" | "planNowPro" {
  if (notice.to === "PRO") return notice.tableCalls ? "planNowProCalls" : "planNowPro";
  if (notice.timedMenus && notice.stockCounts) return "planNowBasicBoth";
  if (notice.timedMenus) return "planNowBasicTimed";
  return notice.stockCounts ? "planNowBasicCounts" : "planNowBasic";
}
