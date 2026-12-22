"use client";

import { fulfilmentLabel } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Order } from "@/lib/types";

/**
 * The top of a ticket on the board: where the order goes, big. An eat-in
 * order with a table repeats the table number in large type.
 */
export function WhereStrip({ order }: { order: Order }) {
  const { t } = useI18n();
  if (order.fulfilment === "eat_in" && order.table) {
    return (
      <div className="flex items-baseline gap-2 pb-1" data-testid="where-strip">
        <span className="type-sub">{t("table")}</span>
        <span className="font-display text-4xl leading-none" data-testid="where-table">
          {order.table}
        </span>
      </div>
    );
  }
  return (
    <div className="pb-1" data-testid="where-strip">
      <p className="font-display text-2xl leading-tight">{fulfilmentLabel(order, t)}</p>
      {order.customerName ? <p className="mt-1 text-lg">{order.customerName}</p> : null}
    </div>
  );
}
