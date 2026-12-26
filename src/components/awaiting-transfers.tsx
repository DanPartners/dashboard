"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { formatClock, formatPence, fulfilmentLabel, placedAt, primaryName } from "@/lib/format";
import { messageForError, useI18n } from "@/lib/i18n";
import { fullNow } from "@/lib/ordering";
import { useShop } from "@/lib/shop-context";
import { useStill, useStillRow, type Still } from "@/lib/still";
import { useTapGuard, type TapGuard } from "@/lib/tap-guard";
import type { AwaitingPayment } from "@/lib/types";
import { useWide } from "@/lib/use-wide";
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
 *
 * On a phone, two or more are one line that opens at a tap, and late ones
 * another, so the orders stay on the screen. A check that failed is said
 * beside what was last known; alone only when none has worked yet: after one
 * that found nothing, the next puts it right (DAN-211, text 65).
 */
export function AwaitingTransfers() {
  const { t } = useI18n();
  const { waits, late, answered, error, cannotCheck } = useTransfers();
  const wide = useWide();
  const transfersFull = fullNow(useShop().snapshot?.ordering.opening).find((entry) => entry.kind === "TRANSFER");
  const [open, setOpen] = useState(false);
  const [lateOpen, setLateOpen] = useState(false);
  // Which one is being asked about: it stays in sight when another starts to wait.
  const [asking, setAsking] = useState<string | null>(null);
  // One for the card: once a row is answered, the next one slides under the finger.
  const guard = useTapGuard();
  // The rows move as transfers come and go: a tap counts only on one that stands still, each with its own pause (DAN-211, text 62).
  const still = useStill();
  // For the day beside a late one's time: a tablet stays open past midnight.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const ask = (id: string | null) => {
    setAsking(id);
    // Kept waiting: the list it was read in does not close on it.
    if (id === null) setOpen(true);
  };

  const none = waits.length === 0 && late.length === 0;
  if (none && !error) {
    if (answered || !cannotCheck) return null;
    return (
      <p className="mb-6 card p-card text-sm" role="alert" data-testid="awaiting-transfers">
        {t("awaitingCannot")}
      </p>
    );
  }
  const folds = !wide && waits.length > 1;
  const showsWaits = !folds || open || waits.some((entry) => entry.id === asking);
  const lateFolds = !wide && late.length > 0;
  // Only late ones on a phone: their line alone, until it is opened.
  const showsHead = !folds && (wide || waits.length > 0 || error || lateOpen);

  return (
    <section className="mb-6 card p-card" aria-labelledby="awaiting-title" data-testid="awaiting-transfers">
      <h2 id="awaiting-title" className={showsHead ? "flex flex-wrap items-center gap-2.5 type-section" : "sr-only"}>
        {t("awaitingTitle")}
        {/* Amber, as everything still to pay (DAN-191). No number until the cloud has answered: none known is not none (DAN-211). */}
        {answered && showsHead ? <Pill tone="warn">{waits.length}</Pill> : null}
      </h2>
      {folds ? (
        <Fold open={showsWaits} controls="awaiting-list" onClick={() => {
            setOpen(!showsWaits);
            setAsking(null);
          }} testId="awaiting-fold">
          {t("awaitingFold").replace("{count}", String(waits.length)).replace("{total}", sum(waits))}
        </Fold>
      ) : null}
      {showsWaits && (waits.length > 0 || showsHead) ? <p className="mt-1 type-hint text-ink-soft">{t("awaitingHint")}</p> : null}
      {error ? (
        <p className="mt-2 type-hint text-accent-ink" role="alert">
          {messageForError(error.code, t, error.message ?? undefined)}
        </p>
      ) : null}
      {cannotCheck ? (
        <p className="mt-2 type-hint text-accent-ink" role="alert">
          {t("awaitingCannot")}
        </p>
      ) : null}
      {transfersFull ? (
        // New customers are being turned away from this way to pay (DAN-265).
        <p className="mt-2 notice-bad type-hint" role="status" data-testid="awaiting-full">
          {t("awaitingFull").replace("{limit}", String(transfersFull.limit))}
        </p>
      ) : null}
      {waits.length > 0 && showsWaits ? (
        <ul id="awaiting-list" className="mt-2 divide-y divide-rule-faint *:last:pb-0">
          {waits.map((entry) => (
            <WaitingTransfer key={entry.id} entry={entry} guard={guard} still={still} asking={asking === entry.id} ask={ask} />
          ))}
        </ul>
      ) : null}
      {late.length > 0 ? (
        <section className={waits.length > 0 || showsHead ? "mt-4 border-t border-rule pt-4 max-md:mt-3 max-md:pt-3" : ""} aria-labelledby="late-title" data-testid="late-transfers">
          {lateFolds ? (
            <Fold open={lateOpen} controls="late-list" onClick={() => setLateOpen(!lateOpen)} testId="late-fold">
              {t(late.length === 1 ? "awaitingLateOne" : "awaitingLateMany").replace("{count}", String(late.length)).replace("{total}", sum(late))}
            </Fold>
          ) : null}
          <h3 id="late-title" className={!lateFolds || lateOpen ? "type-sub" : "sr-only"}>
            {t("awaitingLate")}
          </h3>
          {!lateFolds || lateOpen ? (
            <ul id="late-list" className="mt-1 divide-y divide-rule-faint *:last:pb-0">
              {late.map((entry) => (
                <LateTransfer key={entry.id} entry={entry} now={now} guard={guard} still={still} />
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </section>
  );
}

const sum = (entries: AwaitingPayment[]) => formatPence(entries.reduce((total, entry) => total + entry.totalPence, 0));

/** A phone's one line for several transfers: opens and closes at a tap. */
function Fold({ open, controls, onClick, testId, children }: { open: boolean; controls: string; onClick: () => void; testId: string; children: React.ReactNode }) {
  return (
    <button type="button" className="flex min-h-control w-full items-center justify-between gap-3 rounded-control text-left font-medium" aria-expanded={open} aria-controls={open ? controls : undefined} onClick={onClick} data-testid={testId}>
      <span className="min-w-0">{children}</span>
      <ChevronDown className={`size-5 shrink-0 text-ink-soft transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden />
    </button>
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

/** In the language of the screen, as on the tickets. */
const dishes = (entry: AwaitingPayment, locale: string) => entry.lines.map((line) => `${line.qty}× ${primaryName(line.nameEn, line.nameZh, locale)}`).join(locale === "zh-Hant" ? "、" : ", ");

function WaitingTransfer({ entry, guard, still, asking, ask }: { entry: AwaitingPayment; guard: TapGuard; still: Still; asking: boolean; ask: (id: string | null) => void }) {
  const row = useStillRow<HTMLLIElement>(still);
  const { t, locale } = useI18n();
  const { paid, notReceived } = useTransfers();
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3" data-testid="awaiting-transfer" {...row}>
      {/* The buttons under it on a phone, beside it from a tablet up. */}
      <div className="min-w-0 basis-full md:flex-1" data-testid="awaiting-words">
        <p className="font-display text-2xl tracking-[0.06em] whitespace-nowrap" data-testid="awaiting-reference">
          {entry.reference}
        </p>
        <Sender entry={entry} />
        <p className="type-hint text-ink-soft">
          {fulfilmentLabel(entry, t)} · {dishes(entry, locale)} · {t("awaitingLapses")} {formatClock(new Date(entry.expiresAt))}
        </p>
      </div>
      {asking ? (
        // Not received ends the order: asked once (DAN-272), in the row, as Reject is on a ticket.
        <div className="basis-full tile p-3 text-sm leading-snug" role="group" aria-label={t("awaitingReject")} data-testid="awaiting-end">
          <p>
            <WithReference words={t("awaitingEnd").replace("{total}", formatPence(entry.totalPence))} reference={entry.reference} />
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button type="button" variant="danger" onClick={() => void guard.run(() => notReceived(entry), entry.id)} data-testid="awaiting-end-yes">
              {t("awaitingEndYes")}
            </Button>
            <Button type="button" variant="neutral" onClick={() => ask(null)} data-testid="awaiting-end-keep">
              {t("awaitingEndKeep")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button type="button" variant="accent" onClick={() => void guard.run(() => paid(entry), entry.id)}>
            {t("awaitingPaid")}
          </Button>
          {/* The question comes under the finger that asked it: the second tap of a double tap does not answer it. */}
          <Button type="button" variant="neutral" onClick={() => void guard.run(async () => ask(entry.id), entry.id)} data-testid="awaiting-reject">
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
function LateTransfer({ entry, now, guard, still }: { entry: AwaitingPayment; now: number; guard: TapGuard; still: Still }) {
  const row = useStillRow<HTMLLIElement>(still);
  const { t, locale } = useI18n();
  const { paid } = useTransfers();
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3" data-testid="late-transfer" data-state={entry.state} {...row}>
      <div className="min-w-0 basis-full md:flex-1">
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-display text-xl tracking-[0.06em]">
          <span className="whitespace-nowrap" data-testid="awaiting-reference">{entry.reference}</span>
          {/* Its time did not run out: somebody here said so. */}
          {entry.state === "rejected" ? <Pill>{t("awaitingMarked")}</Pill> : null}
        </p>
        <Sender entry={entry} />
        <p data-testid="late-when">
          {fulfilmentLabel(entry, t)} · {t("awaitingSent").replace("{time}", placedAt(entry.createdAt, now, locale))}
        </p>
        <p className="type-hint text-ink-soft">{dishes(entry, locale)}</p>
      </div>
      <Button type="button" variant="neutral" onClick={() => void guard.run(() => paid(entry), entry.id)}>
        {t("awaitingPaid")}
      </Button>
    </li>
  );
}
