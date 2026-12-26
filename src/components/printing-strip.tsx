"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { orderLabel } from "@/lib/format";
import { cloudMessage, useI18n } from "@/lib/i18n";
import { CHECK_EVERY_MS, dismissPrintJob, getPrinting, needsSomeone, neverConnected, onPrinting, retryPrintJob, STATE_WORDS, type FailedTicket, type Printing } from "@/lib/printers";
import { useShop } from "@/lib/shop-context";
import type { Session } from "@/lib/types";
import { printOrder } from "./print-ticket";
import { buttonClass } from "./ui";
import { useVisitor } from "./visitor-view";

/** At most this many tickets given up are shown; the rest are counted. */
const SHOWN = 3;

/**
 * A strip on every device under the support band (RK, 6 Dec 2026, DAN-129),
 * only while printing needs someone: a kitchen printer that went quiet or
 * has no paper, its cover open or a jam, and each ticket the cloud gave up
 * on, with Try again, Print here (DAN-107's printing on this device) and
 * Dismiss. Nothing shows while all is well, nor for a demo's visitor.
 */
export function PrintingStrip({ session }: { session: Session }) {
  const { t } = useI18n();
  const shop = useShop();
  const visitor = useVisitor();
  const cloudUrl = session.cloudUrl ?? null;
  const cloudToken = session.cloudToken ?? null;
  const live = Boolean(cloudUrl && cloudToken) && !visitor;
  const [printing, setPrinting] = useState<Printing | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const load = useCallback(async () => {
    if (!cloudUrl || !cloudToken) return;
    try {
      setPrinting(await getPrinting(cloudUrl, cloudToken));
    } catch {
      // Not knowing is not a printing problem: the strip waits for the next check.
    }
  }, [cloudUrl, cloudToken]);

  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    const tick = () => {
      if (!cancelled) void load();
    };
    tick();
    const stop = onPrinting(tick);
    const timer = window.setInterval(tick, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      stop();
      window.clearInterval(timer);
    };
  }, [live, load]);

  if (!live || !cloudUrl || !cloudToken) return null;
  const { down, failed } = needsSomeone(printing);
  if (down.length === 0 && failed.length === 0) return null;

  const act = async (ticket: FailedTicket, work: () => Promise<void>) => {
    setBusy(ticket.id);
    setError(null);
    try {
      await work();
      setPrinting((current) => (current ? { ...current, failed: current.failed.filter((entry) => entry.id !== ticket.id) } : current));
      void load();
    } catch (caught) {
      setError(cloudMessage(caught, t));
    } finally {
      setBusy(null);
    }
  };
  const orderOf = (ticket: FailedTicket) => (ticket.orderId ? (shop.snapshot?.orders.find((order) => order.id === ticket.orderId) ?? null) : null);

  return (
    <div className="no-print space-y-1 bg-accent-soft px-4 py-2 md:px-8" role="status" aria-label={t("printingStrip")} data-testid="printing-strip">
      {down.map((status) => (
        <p key={status.printerId} className="type-hint" data-testid="printing-down" data-printer={status.printerId} data-state={status.state}>
          {neverConnected(status) ? (
            // An order waits for a printer that has never been in touch (DAN-211, text 38): said in a sentence, from the first one on.
            <span className="font-medium">
              {t(status.waitingOrders === 1 ? "printingNotConnectedOne" : "printingNotConnectedMany")
                .replace("{printer}", () => status.name)
                .replace("{n}", String(status.waitingOrders))}
            </span>
          ) : (
            <>
              <span className="font-medium">{status.name}</span> · {t(STATE_WORDS[status.state])}
              {status.waiting > 0 ? <> · {t("printerWaiting").replace("{n}", String(status.waiting))}</> : null}
            </>
          )}
        </p>
      ))}
      {failed.slice(0, SHOWN).map((ticket) => {
        const order = orderOf(ticket);
        const what = ticket.table
          ? t("printingBillFailed").replace("{table}", ticket.table).replace("{printer}", ticket.printerName)
          : ticket.orderNumber === null
            ? t("printingTestFailed").replace("{printer}", ticket.printerName)
            : t("printingFailed").replace("{number}", orderLabel(ticket.orderNumber)).replace("{printer}", ticket.printerName);
        return (
          <div key={ticket.id} className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="printing-failed" data-job={ticket.id}>
            <p className="min-w-0 flex-1 type-hint">
              <span className="font-medium">{what}</span> <span className="text-ink-soft">{ticket.reason}</span>
            </p>
            <span className="flex shrink-0 gap-2">
              <StripButton disabled={busy === ticket.id} onClick={() => void act(ticket, () => retryPrintJob(cloudUrl, cloudToken, ticket.id))} testId="printing-retry">
                {t("printingRetry")}
              </StripButton>
              {order ? (
                <StripButton
                  disabled={busy === ticket.id}
                  // Only prints (DAN-211, text 38): if the print box is closed again, the line still says that the kitchen has no ticket.
                  onClick={() => printOrder(order)}
                  testId="printing-here"
                >
                  {t("printingHere")}
                </StripButton>
              ) : null}
              <StripButton disabled={busy === ticket.id} onClick={() => void act(ticket, () => dismissPrintJob(cloudUrl, cloudToken, ticket.id))} testId="printing-dismiss">
                {t("printingDismiss")}
              </StripButton>
            </span>
          </div>
        );
      })}
      {failed.length > SHOWN ? (
        <p className="type-hint text-ink-soft" data-testid="printing-more">
          {t("printingMore").replace("{n}", String(failed.length - SHOWN))}
        </p>
      ) : null}
      {error ? (
        <p className="type-hint text-accent-ink" role="alert" data-testid="printing-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function StripButton({ disabled, onClick, testId, children }: { disabled: boolean; onClick: () => void; testId: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={buttonClass("neutral", "sm")}
      data-testid={testId}
    >
      {children}
    </button>
  );
}
