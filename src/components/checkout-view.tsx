"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ago, formatPence, orderLabel } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { openBills } from "@/lib/paying";
import { useShop } from "@/lib/shop-context";
import type { Order } from "@/lib/types";
import { viewGloss, viewName, type View } from "@/lib/views";
import { PayButtons } from "./pay-buttons";
import { WhereStrip } from "./where-strip";
import { PageTitle } from "./ui";

/** How many things are on a bill. */
const itemCount = (order: Order) => order.lines.reduce((sum, line) => sum + line.qty, 0);

/** A change to any order on the board: the bills are read again when it moves. */
const stamp = (orders: Order[]) => orders.map((order) => `${order.id}:${order.status}:${order.payment?.status ?? ""}`).join("|");

/**
 * A view with the "checkout" look (RK, 30 Nov 2026, DAN-75): the bills still
 * open. Orders that are completed and to pay in person, the oldest first,
 * whatever day they are from, each marked as paid by cash or by card
 * machine. One job on the page: take the money.
 */
export function CheckoutView({ view }: { view: View }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  // The shop server's list, which reaches back before today. Until it answers, today's orders say.
  const [listed, setListed] = useState<Order[] | null>(null);
  const focus = shop.persisted.focus;
  const locked = focus?.position === "view" && focus.view === view.id;
  const today = shop.snapshot?.orders ?? [];
  const changed = stamp(today);
  const { loadOrdersToPay } = shop;

  useEffect(() => {
    let cancelled = false;
    loadOrdersToPay()
      .then((orders) => {
        if (!cancelled) setListed(orders);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [loadOrdersToPay, changed]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => window.clearInterval(timer);
  }, []);

  // An order of today as the board has it now: paid here a moment ago, it goes at once.
  const fresh = new Map(today.map((order) => [order.id, order]));
  const bills = openBills([...(listed ?? []).map((order) => fresh.get(order.id) ?? order), ...today.filter((order) => !(listed ?? []).some((known) => known.id === order.id))]);
  const total = bills.reduce((sum, order) => sum + order.totalPence, 0);

  return (
    <div data-testid="checkout-view">
      {locked ? null : <PageTitle title={viewName(view, locale)} gloss={viewGloss(view, locale)} />}
      <p className="font-display text-lg text-ink-soft" data-testid="checkout-count">
        {bills.length === 0 ? t("checkoutEmpty") : t("checkoutCount").replace("{count}", String(bills.length)).replace("{total}", formatPence(total))}
      </p>
      {error ? (
        <p className="mt-3 border-l-2 border-accent pl-3" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] items-start gap-5">
        {bills.map((order) => (
          <article key={order.id} className="border border-rule bg-paper-raised p-4" data-testid="checkout-bill" data-order={order.id}>
            <WhereStrip order={order} size="pass" />
            <div className="mt-3 flex items-baseline justify-between gap-3">
              <h3 className="font-display text-3xl leading-none">
                <Link href={`/shop/orders/${order.id}`} className="underline decoration-rule underline-offset-4">
                  {orderLabel(order.number, t("numberWaiting"))}
                </Link>
              </h3>
              <span className="text-sm text-ink-soft">{ago(order.createdAt, now, locale, t("justNow"))}</span>
            </div>
            <p className="mt-3 font-display text-5xl leading-none" data-testid="checkout-total">
              {formatPence(order.totalPence)}
            </p>
            <p className="mt-2 text-ink-soft">{t(itemCount(order) === 1 ? "checkoutItem" : "checkoutItems").replace("{count}", String(itemCount(order)))}</p>
            <div className="mt-4">
              <PayButtons order={order} onError={setError} />
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
