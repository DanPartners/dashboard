"use client";

import { formatPence } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Order } from "@/lib/types";
import { Button } from "./ui";

/**
 * Asked once before an order to collect that is still to pay goes to
 * Completed (DAN-211, text 71): the customer is at the counter now, and the
 * moment to ask for the money goes with them. `onAnswer(true)` marks it paid
 * first; `onAnswer(false)` lets it go as it is, still to pay.
 */
export function CollectedAsk({ order, busy, onAnswer, onCancel }: { order: Order; busy: boolean; onAnswer: (paid: boolean) => void; onCancel: () => void }) {
  const { t } = useI18n();
  return (
    <div data-testid="collected-ask">
      <p className="font-medium text-warn-ink">{t("collectedAsk").replace("{amount}", formatPence(order.totalPence))}</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="neutral" disabled={busy} onClick={onCancel} data-testid="collected-cancel">
          {t("cancel")}
        </Button>
        <Button variant="neutral" disabled={busy} onClick={() => onAnswer(false)} data-testid="collected-not-paid">
          {t("collectedNotPaid")}
        </Button>
        <Button variant="ok" disabled={busy} onClick={() => onAnswer(true)} data-testid="collected-paid">
          {t("collectedPaid")}
        </Button>
      </div>
    </div>
  );
}
