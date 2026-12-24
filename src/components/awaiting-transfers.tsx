"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatClock, formatPence, fulfilmentLabel } from "@/lib/format";
import { GraphQLDanClient } from "@/lib/graphql-client";
import { useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { useTapGuard } from "@/lib/tap-guard";
import type { AwaitingPayment } from "@/lib/types";
import { Button, Pill } from "./ui";

const CHECK_EVERY_MS = 10_000;
/** How long the first answer may take before the page says that it does not know. The usual one is well inside it. */
const SLOW_MS = 1_000;

/**
 * How many transfers wait. Until the cloud has first answered: "asking", the
 * moment of the usual quick answer, then "unknown", when it is slow or has
 * failed. Neither is none.
 */
export type WaitingTransfers = number | "asking" | "unknown";

const wentWrong = (caught: unknown) => ({ message: caught instanceof Error ? caught.message : null });

/**
 * Bank transfers waiting for the shop to see the money arrive. They are held in
 * the Dan cloud, where customers' orders are taken, so the list comes from
 * there. Paid sends the order to the board; Not received tells the customer.
 * `onWaiting` hears how many wait: a closed shop's board is not covered while
 * one does (DAN-264).
 */
export function AwaitingTransfers({ onWaiting }: { onWaiting: (waiting: WaitingTransfers) => void }) {
  const { t } = useI18n();
  const shop = useShop();
  const guard = useTapGuard();
  const session = shop.persisted.session;
  // The switch is for what a customer may choose. Off, or not known yet, says nothing of whether one waits: the cloud is asked all the same (DAN-264).
  const off = shop.snapshot?.ordering.settings.bankTransfer === false;
  const cloudUrl = session?.mode === "remote" ? session.cloudUrl : null;
  const cloudToken = session?.mode === "remote" ? session.cloudToken : null;
  const [list, setList] = useState<AwaitingPayment[]>([]);
  // What went wrong, in the cloud's words; null in it where there are none.
  const [error, setError] = useState<{ message: string | null } | null>(null);
  const [answered, setAnswered] = useState(false);
  const [overdue, setOverdue] = useState(false);
  // Being answered, until the board is read again: still counted, or a closed shop's cover would come and go before the paid order is there.
  const [settling, setSettling] = useState<string[]>([]);

  // Two looks can be on their way at once, the regular one and the one after an action: only the last one asked counts (DAN-211).
  const asked = useRef(0);
  // Nothing here may change at a render, as `t` does: the look below starts again with it, and asks the cloud at once (DAN-211).
  const load = useCallback(async () => {
    if (!cloudUrl || !cloudToken) return;
    const ask = ++asked.current;
    try {
      const next = await new GraphQLDanClient(cloudUrl, cloudToken).getAwaitingPayments();
      if (ask !== asked.current) return;
      setList(next);
      setError(null);
      setAnswered(true);
    } catch (caught) {
      if (ask === asked.current) setError(wentWrong(caught));
    }
  }, [cloudUrl, cloudToken]);

  useEffect(() => {
    if (!cloudUrl || !cloudToken) return;
    let cancelled = false;
    const tick = () => {
      if (!cancelled) void load();
    };
    tick();
    const timer = window.setInterval(tick, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [cloudUrl, cloudToken, load]);

  const asks = Boolean(cloudUrl && cloudToken);
  useEffect(() => {
    if (!asks || answered) return;
    const timer = window.setTimeout(() => setOverdue(true), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, [asks, answered]);
  const waiting: WaitingTransfers = !asks ? 0 : answered ? list.length + settling.filter((id) => !list.some((entry) => entry.id === id)).length : !overdue && !error ? "asking" : off ? 0 : "unknown";
  useEffect(() => onWaiting(waiting), [onWaiting, waiting]);

  // The demo has no bank transfers waiting: they are the Dan cloud's.
  if (session?.mode !== "remote" || !cloudUrl || !cloudToken) return null;
  if (list.length === 0 && (off || !error)) return null;

  const act = (id: string, work: (client: GraphQLDanClient) => Promise<void>) => {
    const done = guard.run(() => work(new GraphQLDanClient(cloudUrl, cloudToken)));
    if (!done) return;
    setSettling((current) => [...current, id]);
    void done
      .then(async () => {
        setList((current) => current.filter((entry) => entry.id !== id));
        await Promise.all([load(), shop.retryRemote().catch(() => undefined)]);
      })
      .catch(async (caught: unknown) => {
        // It may have lapsed, or been answered on another device: the list first, then what went wrong.
        await load();
        setError(wentWrong(caught));
      })
      .finally(() => setSettling((current) => current.filter((entry) => entry !== id)));
  };

  return (
    <section className="mb-6 card p-card" aria-labelledby="awaiting-title" data-testid="awaiting-transfers">
      <h2 id="awaiting-title" className="flex flex-wrap items-center gap-2.5 type-section">
        {t("awaitingTitle")}
        {/* Amber, as everything still to pay (DAN-191). No number until the cloud has answered: none known is not none (DAN-211). */}
        {answered ? <Pill tone="warn">{list.length}</Pill> : null}
      </h2>
      <p className="mt-1 type-hint text-ink-soft">{t("awaitingHint")}</p>
      {error ? (
        <p className="mt-2 type-hint text-accent-ink" role="alert">
          {error.message ?? t("errGeneric")}
        </p>
      ) : null}
      <ul className="mt-2 divide-y divide-rule-faint *:last:pb-0">
        {list.map((entry) => (
          <li key={entry.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3" data-testid="awaiting-transfer">
            <div className="min-w-0 flex-1">
              <p className="font-display text-2xl tracking-[0.06em]" data-testid="awaiting-reference">
                {entry.reference}
              </p>
              <p>
                {/* A customer may skip their name and phone when paying by transfer (DAN-117): only what was given. */}
                <span className="font-display">{formatPence(entry.totalPence)}</span>
                {[entry.customerName, entry.phone].filter(Boolean).map((part) => ` · ${part}`)}
              </p>
              <p className="type-hint text-ink-soft">
                {fulfilmentLabel(entry, t)} · {entry.lines.map((line) => `${line.qty}× ${line.nameEn}`).join(", ")} · {t("awaitingLapses")}{" "}
                {formatClock(new Date(entry.expiresAt))}
              </p>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="accent" onClick={() => act(entry.id, (client) => client.markBankTransferPaid(entry.id))}>
                {t("awaitingPaid")}
              </Button>
              <Button type="button" variant="neutral" onClick={() => act(entry.id, (client) => client.rejectBankTransfer(entry.id))}>
                {t("awaitingReject")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
