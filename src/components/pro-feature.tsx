"use client";

import { useEffect, useId, useState } from "react";
import { useI18n, type CopyKey } from "@/lib/i18n";
import { BASIC_PLAN, featureState, type ProFeature, type ShopPlan } from "@/lib/plans";
import { useShop } from "@/lib/shop-context";
import { PageTitle } from "./ui";

/**
 * Dan Pro's features where they will live (RK, 2 Dec 2026, DAN-109): on Dan
 * Basic each is locked and "Coming soon"; on Dan Pro, "Coming soon" without
 * the lock, until it is built. None is built yet. The plan is the cloud's.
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

/** A small padlock, drawn. */
export function LockIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={`inline-block size-3.5 shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.6">
      <rect x="3" y="7" width="10" height="7" rx="1" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
  );
}

/** One Pro feature, where it will live: its name, a line on what it does, and "Coming soon". */
export function ProFeatureCard({ feature, className = "" }: { feature: ProFeature; className?: string }) {
  const { t } = useI18n();
  const plan = usePlan();
  const state = featureState(plan, feature);
  const [told, setTold] = useState(false);
  const noteId = useId();
  const words = WORDS[feature];
  return (
    <section className={`border border-dashed border-rule bg-paper-raised p-4 ${className}`} data-testid="pro-feature" data-feature={feature} data-state={state}>
      <button
        type="button"
        className="flex w-full min-h-control cursor-pointer items-start justify-between gap-3 text-left"
        aria-expanded={told}
        aria-controls={noteId}
        onClick={() => setTold((shown) => !shown)}
      >
        <span className="min-w-0">
          <span className="flex items-center gap-2 type-sub">
            {state === "locked" ? <LockIcon className="text-ink-soft" /> : null}
            {t(words.title)}
            {state === "locked" ? <span className="sr-only">{t("proLocked")}</span> : null}
          </span>
          <span className="mt-1 block type-hint text-ink-soft">{t(words.body)}</span>
        </span>
        <span className="shrink-0 border border-rule px-1.5 py-0.5 type-tag text-ink-soft" data-testid="pro-coming-soon">
          {t("proComingSoon")}
        </span>
      </button>
      {told ? (
        <p id={noteId} className="mt-2 type-hint" data-testid="pro-note">
          {state === "locked" ? t("proLockedNote") : t("proIncludedNote")}
        </p>
      ) : null}
    </section>
  );
}

/** A page that is only a Pro feature for now (Bookings, Loyalty). */
export function ProFeaturePage({ feature, title, gloss }: { feature: ProFeature; title: CopyKey; gloss: CopyKey }) {
  const { t } = useI18n();
  return (
    <div>
      <PageTitle title={t(title)} gloss={t(gloss)} />
      <ProFeatureCard feature={feature} className="max-w-form" />
    </div>
  );
}

/** Settings, Subscription: the shop's plan, in a line (DAN-109). No price: Pro's is undecided. */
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
