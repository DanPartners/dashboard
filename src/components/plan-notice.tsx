"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { useState } from "react";
import { FLOOR_ROUTE } from "@/lib/floor";
import { cloudMessage, useI18n } from "@/lib/i18n";
import { putPlan } from "@/lib/plan-store";
import { planNoticeWords } from "@/lib/plans";
import { settingsRoute } from "@/lib/settings";
import { useShop } from "@/lib/shop-context";
import { planKey, usePlan } from "./pro-feature";
import { buttonClass, IconButton } from "./ui";

/**
 * Dan moved the shop to another plan (DAN-211, text 47): Orders says what
 * that changes for customers, with the way to the page that matters, until
 * somebody closes it. Closed on one device, it is gone on every one: the
 * cloud keeps it and tells the others.
 */
export function PlanNotice() {
  const { t } = useI18n();
  const shop = useShop();
  const plan = usePlan();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const notice = plan.notice ?? null;
  if (!notice) return null;
  const key = planKey(shop.persisted.session);
  const close = () => {
    setBusy(true);
    setFailed(null);
    shop
      .closePlanNotice()
      .then((next) => putPlan(key, next))
      .catch((error: unknown) => setFailed(cloudMessage(error, t)))
      .finally(() => setBusy(false));
  };
  const way = buttonClass("neutral");
  return (
    <div className="mb-4 max-w-form notice type-hint" role="status" data-testid="plan-notice" data-plan={notice.to}>
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1">{t(planNoticeWords(notice))}</p>
        <IconButton label={t("planNoticeClose")} disabled={busy} onClick={close} data-testid="plan-notice-close">
          <X className="size-5" aria-hidden />
        </IconButton>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {notice.to === "BASIC" ? (
          <Link href="/shop/menu" className={way} data-testid="plan-notice-menu">
            {t("navMenu")}
          </Link>
        ) : notice.tableCalls ? (
          <>
            <Link href={FLOOR_ROUTE} className={way} data-testid="plan-notice-floor">
              {t("navFloor")}
            </Link>
            <Link href={settingsRoute("ordering")} className={way} data-testid="plan-notice-calls">
              {t("planNoticeCalls")}
            </Link>
          </>
        ) : (
          <Link href={settingsRoute("account")} className={way} data-testid="plan-notice-account">
            {t("planYours")}
          </Link>
        )}
      </div>
      {failed ? (
        <p className="mt-2 text-accent-ink" role="alert">
          {failed}
        </p>
      ) : null}
    </div>
  );
}
