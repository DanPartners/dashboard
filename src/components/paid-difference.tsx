"use client";

import { useState } from "react";
import { isDanError } from "@/lib/errors";
import { formatPence, paidOnlineBy } from "@/lib/format";
import { messageForError, useI18n } from "@/lib/i18n";
import { paidDifference } from "@/lib/order-edit";
import { useShop } from "@/lib/shop-context";
import type { TapGuard } from "@/lib/tap-guard";
import type { Order } from "@/lib/types";
import { Button } from "./ui";

const TOOK_ONLINE = { card: "paidTookCard", bank_app: "paidTookBankApp", online: "paidTookOnline" } as const;

/**
 * For an order already paid whose bill a change has moved: what was taken,
 * the bill now, and the difference. The owner settles it outside Dan; on the
 * order's own page (`settle`) one press on Settled then takes the line away,
 * on every device and on the customer's page (RK, 24 Dec 2026, DAN-273).
 */
export function PaidDifference({
  order,
  settle,
  className = "",
}: {
  order: Pick<Order, "id" | "status" | "paidPence" | "totalPence" | "payment" | "differencePence">;
  settle?: { guard: TapGuard; onSettled: (order: Order) => void };
  className?: string;
}) {
  const { t } = useI18n();
  const shop = useShop();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Settled refused because the order is another by now: the sum it was pressed for, and the one read again since (null: not read).
  const [refused, setRefused] = useState<{ pressed: number | null; now: number | null } | null>(null);
  const difference = paidDifference(order);
  if (refused) {
    // What is said of a sum goes when the sum does, and does not come back with it (DAN-273).
    const shown = difference?.differencePence ?? null;
    if (shown === null || (shown !== refused.now && shown !== refused.pressed)) setRefused(null);
    else if (shown === refused.now && refused.pressed !== null) setRefused({ pressed: null, now: shown });
  }
  if (!difference) return null;
  const online = paidOnlineBy(order.payment);
  const took = online ? TOOK_ONLINE[online] : order.payment?.method === "bank_transfer" ? "paidTookBank" : "paidTook";

  // The sum that was on the screen goes with the press: the cloud refuses it when it is another by now.
  const press = (onSettled: (order: Order) => void, guard: TapGuard) => {
    const done = guard.run(() => shop.settleDifference(order.id, difference.differencePence));
    if (!done) return;
    setBusy(true);
    setProblem(null);
    setRefused(null);
    void done
      .then(onSettled)
      .catch(async (error: unknown) => {
        const code = isDanError(error) ? error.code : undefined;
        if (code !== "difference_changed") return setProblem(messageForError(code, t, error instanceof Error ? error.message : undefined));
        // Read again: an order the board does not have is not brought by the board. Only a sum that was read is called the one now.
        const now = await shop.loadOrder(order.id).catch(() => null);
        if (now) onSettled(now);
        setRefused({ pressed: difference.differencePence, now: (now && paidDifference(now)?.differencePence) ?? null });
      })
      .finally(() => setBusy(false));
  };

  const said = refused ? t(difference.differencePence === refused.now ? "errDifferenceChanged" : "errDifferenceUnread") : problem;

  return (
    <div className={`notice-bad px-3 py-2 text-sm leading-snug ${className}`} data-testid="paid-difference">
      <p>
        {t(took)} {formatPence(difference.paidPence)}. {t("paidBillNow")} {formatPence(order.totalPence)}.{" "}
        <strong className="font-display">
          {formatPence(Math.abs(difference.differencePence))} {t(difference.differencePence > 0 ? "paidToCollect" : "paidToRefund")}
        </strong>
        .
      </p>
      {/* A cloud from before Settled says nothing of the difference itself, and has no such call. */}
      {settle && order.differencePence !== undefined ? (
        <Button type="button" variant="neutral" className="mt-2" disabled={busy} onClick={() => press(settle.onSettled, settle.guard)} data-testid="settle-difference">
          {t("settled")}
        </Button>
      ) : null}
      {said ? (
        <p className="mt-2" role="alert" data-testid="settle-problem">
          {said}
        </p>
      ) : null}
    </div>
  );
}
