"use client";

import { useState } from "react";
import { isDanError } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import type { Order } from "@/lib/types";
import { Button } from "./ui";

/**
 * "Paid", for one order that is to pay in person (RK, 1 Dec 2026, DAN-91):
 * one tap marks it as paid. Nothing asks cash or card machine.
 */
export function PayButtons({ order, onPaid, onError }: { order: Order; onPaid?: (order: Order) => void; onError: (message: string | null) => void }) {
  const { t } = useI18n();
  const shop = useShop();
  const [busy, setBusy] = useState(false);
  const pay = () => {
    setBusy(true);
    onError(null);
    shop
      .markOrderPaid(order.id)
      .then((paid) => onPaid?.(paid))
      .catch((error: unknown) => onError(isDanError(error) ? error.message : t("errGeneric")))
      .finally(() => setBusy(false));
  };
  return (
    <div className="grid gap-2" data-testid="pay-buttons">
      <Button variant="ink" className="min-h-control" disabled={busy} onClick={pay} data-testid="pay-paid">
        {t("markPaid")}
      </Button>
    </div>
  );
}
