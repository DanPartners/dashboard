"use client";

import { useState } from "react";
import { isDanError } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { PAID_WITH, type PaidWith } from "@/lib/paying";
import { useShop } from "@/lib/shop-context";
import type { Order } from "@/lib/types";
import { Button } from "./ui";

/** What staff press for how the customer paid in person. */
export function paidWithLabel(paidWith: PaidWith): "payCash" | "payCardMachine" {
  return paidWith === "cash" ? "payCash" : "payCardMachine";
}

/**
 * "Paid by cash" and "Paid by card machine" for one order that is to pay in
 * person (RK, 30 Nov 2026, DAN-75): one tap marks it as paid, and Sales can
 * tell the two apart. The card machine is the shop's own.
 */
export function PayButtons({ order, onPaid, onError, size = "large" }: { order: Order; onPaid?: (order: Order) => void; onError: (message: string | null) => void; size?: "large" | "small" }) {
  const { t } = useI18n();
  const shop = useShop();
  const [busy, setBusy] = useState(false);
  const pay = (paidWith: PaidWith) => {
    setBusy(true);
    onError(null);
    shop
      .markOrderPaid(order.id, paidWith)
      .then((paid) => onPaid?.(paid))
      .catch((error: unknown) => onError(isDanError(error) ? error.message : t("errGeneric")))
      .finally(() => setBusy(false));
  };
  return (
    <div className="grid gap-2 sm:grid-cols-2" data-testid="pay-buttons">
      {PAID_WITH.map((paidWith) => (
        <Button key={paidWith} variant={paidWith === "cash" ? "ink" : "line"} className={size === "large" ? "min-h-14 text-xl" : "min-h-12"} disabled={busy} onClick={() => pay(paidWith)} data-testid={`pay-${paidWith}`}>
          {t(paidWithLabel(paidWith))}
        </Button>
      ))}
    </div>
  );
}
