"use client";

import { Lock } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useI18n, type CopyKey } from "@/lib/i18n";
import { BASIC_PLAN, featureState, type ProFeature, type ShopPlan } from "@/lib/plans";
import { useShop } from "@/lib/shop-context";
import { PageTitle, Pill } from "./ui";
import { MailDan } from "./mail-dan";

/**
 * Dan Pro's features where they will live (RK, 2 Dec 2026, DAN-109): on Dan
 * Basic each is locked and "Coming soon"; on Dan Pro, "Coming soon" without
 * the lock, until it is built. The plan is the cloud's. The shop's own
 * address is built (DAN-121): Settings, Domain shows it locked on Basic. A
 * built feature shown here on Basic (table bookings, DAN-157) says "Dan Pro"
 * and how to get it, not "Coming soon".
 */

const WORDS: Record<ProFeature, { title: CopyKey; body: CopyKey }> = {
  BOOKINGS: { title: "proBookings", body: "proBookingsBody" },
  SALES_ANALYTICS: { title: "proSalesAnalytics", body: "proSalesAnalyticsBody" },
  REPORTS: { title: "proReports", body: "proReportsBody" },
  ORDERING_PAGE_CONTENT: { title: "proOrderingPageContent", body: "proOrderingPageContentBody" },
  LOYALTY: { title: "proLoyalty", body: "proLoyaltyBody" },
  PROMO_CODES: { title: "proPromoCodes", body: "proPromoCodesBody" },
  SCHEDULED_ORDERS: { title: "proScheduledOrders", body: "proScheduledOrdersBody" },
  FEE_DISCOUNT: { title: "proFeeDiscount", body: "proFeeDiscountBody" },
  OWN_ADDRESS: { title: "proOwnAddress", body: "proOwnAddressBody" },
  SHOP_ASSISTANT: { title: "settingsAi", body: "settingsAiHint" },
  STOCK_COUNTS: { title: "proStockCounts", body: "proStockCountsBody" },
  TABLE_CALLS: { title: "proTableCalls", body: "proTableCallsBody" },
  KITCHEN_SCREENS: { title: "proKitchenScreens", body: "proKitchenScreensBody" },
  MENU_LANGUAGES: { title: "proMenuLanguages", body: "proMenuLanguagesBody" },
  TIMED_MENUS: { title: "proTimedMenus", body: "proTimedMenusBody" },
};

/** The last plan read, per sign-in, so a page does not flash its locks each time it opens. */
let cached: { key: string; plan: ShopPlan } | null = null;

/** The shop's plan: Basic until the cloud says otherwise. */
export function usePlan(): ShopPlan {
  const shop = useShop();
  const session = shop.persisted.session;
  const key = session ? `${session.mode}:${session.token ?? ""}` : "";
  const [plan, setPlan] = useState<ShopPlan>(() => (cached?.key === key ? cached.plan : BASIC_PLAN));
  const { loadPlan } = shop;
  useEffect(() => {
    if (!key) return;
    let live = true;
    loadPlan()
      .then((next) => {
        cached = { key, plan: next };
        if (live) setPlan(next);
      })
      // Unknown: Basic, as every shop is unless Dan says otherwise.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [key, loadPlan]);
  return plan;
}

/** A small padlock, from the one icon set (DAN-113). */
export function LockIcon({ className = "" }: { className?: string }) {
  return <Lock aria-hidden strokeWidth={2.25} className={`inline-block size-3.5 shrink-0 ${className}`} />;
}

/** One Pro feature, where it will live: its name, a line on what it does, and "Coming soon" (or "Dan Pro" once built). */
export function ProFeatureCard({ feature, className = "" }: { feature: ProFeature; className?: string }) {
  const { t } = useI18n();
  const plan = usePlan();
  const state = featureState(plan, feature);
  const built = plan.features.some((entry) => entry.feature === feature && entry.built);
  const [told, setTold] = useState(false);
  const noteId = useId();
  const words = WORDS[feature];
  return (
    <section className={`tile p-5 ${className}`} data-testid="pro-feature" data-feature={feature} data-state={state}>
      <button
        type="button"
        className="flex w-full min-h-control cursor-pointer flex-wrap items-start justify-between gap-x-3 gap-y-2 text-left"
        aria-expanded={told}
        aria-controls={noteId}
        onClick={() => setTold((shown) => !shown)}
      >
        <span className="min-w-0 grow basis-40">
          <span className="flex items-center gap-2 type-sub">
            {state === "locked" ? <LockIcon className="text-ink-soft" /> : null}
            {t(words.title)}
            {state === "locked" ? <span className="sr-only">{t("proLocked")}</span> : null}
          </span>
          <span className="mt-1 block type-hint text-ink-soft">{t(words.body)}</span>
        </span>
        <Pill tone="raised" className="shrink-0" data-testid="pro-coming-soon">
          {built ? t("planPro") : t("proComingSoon")}
        </Pill>
      </button>
      {told ? (
        <p id={noteId} className="mt-2 type-hint" data-testid="pro-note">
          {state === "locked" ? built ? <MailDan words={t("proBuiltNote")} subject="Dan Pro" /> : t("proLockedNote") : t("proIncludedNote")}
        </p>
      ) : null}
    </section>
  );
}

/** A page that is only a Pro feature for now (Bookings, Loyalty), with a line under its title when given (Loyalty, DAN-162). */
export function ProFeaturePage({ feature, title, gloss, lede }: { feature: ProFeature; title: CopyKey; gloss: CopyKey; lede?: CopyKey }) {
  const { t } = useI18n();
  return (
    <div>
      <PageTitle title={t(title)} gloss={t(gloss)} />
      {lede ? (
        <p className="-mt-2 mb-6 max-w-form type-lede text-ink-soft" data-testid="pro-page-lede">
          {t(lede)}
        </p>
      ) : null}
      <ProFeatureCard feature={feature} className="max-w-form" />
    </div>
  );
}

/** Settings, Account, Dan Plan: the shop's plan, in a line (DAN-109). No price: Pro's is undecided. */
export function PlanSection() {
  const { t } = useI18n();
  const plan = usePlan();
  return (
    <section className="space-y-3" data-testid="plan-section">
      <p className="type-label text-ink-soft">{t("planYours")}</p>
      <p className="font-display text-2xl" data-testid="plan-name" data-plan={plan.plan}>
        {t(plan.plan === "PRO" ? "planPro" : "planBasic")}
      </p>
      <p className="type-hint text-ink-soft">{t(plan.plan === "PRO" ? "planProHint" : "planBasicHint")}</p>
      <ProFeatureCard feature="FEE_DISCOUNT" className="max-w-form" />
    </section>
  );
}
