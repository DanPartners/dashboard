"use client";

import { useEffect, useState } from "react";
import { formatClock, formatPence, fulfilmentLabel, placedAt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useTapGuard, type TapGuard } from "@/lib/tap-guard";
import type { AwaitingPayment } from "@/lib/types";
import { useTransfers } from "./transfers-provider";
import { Button, Pill } from "./ui";
import { WithReference } from "./with-reference";

/**
 * Bank transfers waiting for the shop to see the money arrive. They are held in
 * the Dan cloud, where customers' orders are taken, so the list comes from
 * there (`TransfersProvider`). Paid sends the order to the board; Not received
 * asks once, then tells the customer (DAN-272).
 *
 * One whose time ran out, or that was marked not received, stays under them
 * until the end of the next day, with Paid: the money may have come late. The
 * switch for bank transfers says nothing here: it is for new orders only.
 */
export function AwaitingTransfers() {
  const { t } = useI18n();
  const { waits, late, answered, error } = useTransfers();
  // One for the card: once a row is answered, the next one slides under the finger.
  const guard = useTapGuard();
  // For the day beside a late one's time: a tablet stays open past midnight.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  if (waits.length === 0 && late.length === 0 && !error) return null;

  return (
    <section className="mb-6 card p-card" aria-labelledby="awaiting-title" data-testid="awaiting-transfers">
      <h2 id="awaiting-title" className="flex flex-wrap items-center gap-2.5 type-section">
        {t("awaitingTitle")}
        {/* Amber, as everything still to pay (DAN-191). No number until the cloud has answered: none known is not none (DAN-211). */}
        {answered ? <Pill tone="warn">{waits.length}</Pill> : null}
      </h2>
      <p className="mt-1 type-hint text-ink-soft">{t("awaitingHint")}</p>
      {error ? (
        <p className="mt-2 type-hint text-accent-ink" role="alert">
          {error.message ?? t("errGeneric")}
        </p>
      ) : null}
      {waits.length > 0 ? (
        <ul className="mt-2 divide-y divide-rule-faint *:last:pb-0">
          {waits.map((entry) => (
            <WaitingTransfer key={entry.id} entry={entry} guard={guard} />
          ))}
        </ul>
      ) : null}
      {late.length > 0 ? (
        <section className="mt-4 border-t border-rule pt-4" aria-labelledby="late-title" data-testid="late-transfers">
          <h3 id="late-title" className="type-sub">
            {t("awaitingLate")}
          </h3>
          <ul className="mt-1 divide-y divide-rule-faint *:last:pb-0">
            {late.map((entry) => (
              <LateTransfer key={entry.id} entry={entry} now={now} guard={guard} />
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}

/** The sum, and who sent it: a customer may skip their name and phone when paying by transfer (DAN-117), so only what was given. */
function Sender({ entry }: { entry: AwaitingPayment }) {
  return (
    <p className="wrap-anywhere">
      <span className="font-display">{formatPence(entry.totalPence)}</span>
      {[entry.customerName, entry.phone].filter(Boolean).map((part) => ` · ${part}`)}
    </p>
  );
}

const dishes = (entry: AwaitingPayment) => entry.lines.map((line) => `${line.qty}× ${line.nameEn}`).join(", ");

function WaitingTransfer({ entry, guard }: { entry: AwaitingPayment; guard: TapGuard }) {
  const { t } = useI18n();
  const { paid, notReceived } = useTransfers();
  const [asking, setAsking] = useState(false);
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3" data-testid="awaiting-transfer">
      <div className="min-w-0 flex-1">
        <p className="font-display text-2xl tracking-[0.06em] whitespace-nowrap" data-testid="awaiting-reference">
          {entry.reference}
        </p>
        <Sender entry={entry} />
        <p className="type-hint text-ink-soft">
          {fulfilmentLabel(entry, t)} · {dishes(entry)} · {t("awaitingLapses")} {formatClock(new Date(entry.expiresAt))}
        </p>
      </div>
      {asking ? (
        // Not received ends the order: asked once (DAN-272), in the row, as Reject is on a ticket.
        <div className="basis-full tile p-3 text-sm leading-snug" role="group" aria-label={t("awaitingReject")} data-testid="awaiting-end">
          <p>
            <WithReference words={t("awaitingEnd").replace("{total}", formatPence(entry.totalPence))} reference={entry.reference} />
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button type="button" variant="danger" onClick={() => void guard.run(() => notReceived(entry))} data-testid="awaiting-end-yes">
              {t("awaitingEndYes")}
            </Button>
            <Button type="button" variant="neutral" onClick={() => setAsking(false)} data-testid="awaiting-end-keep">
              {t("awaitingEndKeep")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button type="button" variant="accent" onClick={() => void guard.run(() => paid(entry))}>
            {t("awaitingPaid")}
          </Button>
          {/* The question comes under the finger that asked it: the second tap of a double tap does not answer it. */}
          <Button type="button" variant="neutral" onClick={() => void guard.run(async () => setAsking(true))} data-testid="awaiting-reject">
            {t("awaitingReject")}
          </Button>
        </div>
      )}
    </li>
  );
}

/**
 * A late one. Its table may have another party at it by now: the table, and
 * when the order was sent, stand in full ink beside Paid, so the owner sees
 * which sitting it was. Not received is not offered: it has ended already.
 */
function LateTransfer({ entry, now, guard }: { entry: AwaitingPayment; now: number; guard: TapGuard }) {
  const { t, locale } = useI18n();
  const { paid } = useTransfers();
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3" data-testid="late-transfer" data-state={entry.state}>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-display text-xl tracking-[0.06em]">
          <span className="whitespace-nowrap" data-testid="awaiting-reference">{entry.reference}</span>
          {/* Its time did not run out: somebody here said so. */}
          {entry.state === "rejected" ? <Pill>{t("awaitingMarked")}</Pill> : null}
        </p>
        <Sender entry={entry} />
        <p data-testid="late-when">
          {fulfilmentLabel(entry, t)} · {t("awaitingSent").replace("{time}", placedAt(entry.createdAt, now, locale))}
        </p>
        <p className="type-hint text-ink-soft">{dishes(entry)}</p>
      </div>
      <Button type="button" variant="neutral" onClick={() => void guard.run(() => paid(entry))}>
        {t("awaitingPaid")}
      </Button>
    </li>
  );
}
