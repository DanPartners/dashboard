"use client";

import { useEffect, useState } from "react";
import { formatPence, primaryName, secondaryName } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useIsOwner, useShop } from "@/lib/shop-context";
import type { SalesRange, SalesSummary } from "@/lib/types";
import { PageTitle, Toggle } from "./ui";

export function SalesView() {
  const { t, locale } = useI18n();
  const shop = useShop();
  const isOwner = useIsOwner();
  const [range, setRange] = useState<SalesRange>("today");
  const [summary, setSummary] = useState<SalesSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const orderCount = shop.snapshot?.orders.length ?? 0;
  const loadSales = shop.loadSales;

  useEffect(() => {
    if (!isOwner) return;
    let cancelled = false;
    loadSales(range)
      .then((next) => {
        if (!cancelled) setSummary(next);
      })
      .catch(() => {
        if (!cancelled) setError("generic");
      });
    return () => {
      cancelled = true;
    };
  }, [range, orderCount, loadSales, isOwner]);

  const maxQty = summary?.topItems[0]?.qty ?? 1;

  return (
    <div>
      <PageTitle title={t("salesTitle")} gloss={locale === "zh-Hant" ? "Sales" : "營業"} />
      {!isOwner ? <p className="max-w-form text-ink-soft" data-testid="sales-owner-only">{t("salesOwnerOnly")}</p> : null}
      <div className={isOwner ? "flex gap-2" : "hidden"}>
        <Toggle pressed={range === "today"} onClick={() => setRange("today")}>
          {t("salesToday")}
        </Toggle>
        <Toggle pressed={range === "week"} onClick={() => setRange("week")}>
          {t("salesWeek")}
        </Toggle>
      </div>
      {error ? <p className="mt-4 notice text-accent-ink">{t("errGeneric")}</p> : null}
      {summary && summary.orderCount === 0 ? <p className="mt-section text-ink-soft">{t("salesEmpty")}</p> : null}
      {summary && summary.orderCount > 0 ? (
        <>
          <dl className="mt-section grid gap-6 sm:grid-cols-3">
            <Stat label={t("salesTakings")} value={formatPence(summary.totalPence)} />
            <Stat label={t("salesOrders")} value={String(summary.orderCount)} note={`${summary.openCount} ${t("salesOpen")}`} />
            <Stat label={t("salesAverage")} value={formatPence(summary.averagePence)} />
          </dl>
          {/* What was taken in person, by how staff said it was paid, and what is still open (DAN-75). A shop server from before it says nothing. */}
          {summary.cashPence !== undefined && (summary.cashPence || summary.cardMachinePence || summary.toPayPence) ? (
            <section className="mt-section" data-testid="sales-in-person">
              <h2 className="type-section">{t("salesInPerson")}</h2>
              <dl className="mt-3 grid gap-6 sm:grid-cols-3">
                <Stat label={t("salesCash")} value={formatPence(summary.cashPence ?? 0)} />
                <Stat label={t("salesCardMachine")} value={formatPence(summary.cardMachinePence ?? 0)} />
                <Stat label={t("salesToPay")} value={formatPence(summary.toPayPence ?? 0)} />
              </dl>
            </section>
          ) : null}
          <section className="mt-section max-w-form">
            <h2 className="type-section">{t("salesSplit")}</h2>
            <div className="mt-3 flex h-3 overflow-hidden border border-rule" aria-hidden>
              <span className="bg-ink" style={{ width: `${(summary.collectionCount / summary.orderCount) * 100}%` }} />
              <span className="bg-accent" style={{ width: `${(summary.deliveryCount / summary.orderCount) * 100}%` }} />
              <span className="bg-ink-soft" style={{ width: `${(summary.eatInCount / summary.orderCount) * 100}%` }} />
            </div>
            <p className="mt-2 text-sm">
              {t("fulfilCollection")} {summary.collectionCount}
              <span className="mx-3 text-rule">|</span>
              {t("fulfilDelivery")} {summary.deliveryCount}
              <span className="mx-3 text-rule">|</span>
              {t("fulfilEatIn")} {summary.eatInCount}
            </p>
          </section>
          <section className="mt-section max-w-form">
            <h2 className="type-section">{t("salesTop")}</h2>
            <ol className="mt-3 divide-y divide-rule border-y border-rule">
              {summary.topItems.map((item) => (
                <li key={item.number} className="py-3">
                  <div className="flex items-baseline gap-3">
                    <span className="w-10 font-display text-accent-ink">{item.number}</span>
                    <span className="min-w-0 flex-1">
                      {primaryName(item.nameEn, item.nameZh, locale)}
                      <span className="ml-2 font-zh text-sm text-ink-soft">{secondaryName(item.nameEn, item.nameZh, locale)}</span>
                    </span>
                    <span className="font-display">×{item.qty}</span>
                  </div>
                  <div className="mt-2 ml-[3.25rem]">
                    <div className="h-0.5 bg-accent" style={{ width: `${Math.max(8, (item.qty / maxQty) * 100)}%` }} />
                  </div>
                  <p className="mt-1 ml-[3.25rem] type-hint text-ink-soft">{formatPence(item.totalPence)}</p>
                </li>
              ))}
            </ol>
          </section>
        </>
      ) : null}
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="border-t border-rule pt-3">
      <dt className="type-label text-ink-soft">{label}</dt>
      <dd className="mt-2 font-display text-4xl leading-none">{value}</dd>
      {note ? <p className="mt-2 type-hint text-ink-soft">{note}</p> : null}
    </div>
  );
}
