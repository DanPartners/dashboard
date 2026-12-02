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
      <div className="flex items-baseline gap-3 border-b border-rule pb-2" data-testid="where-strip">
        <span className="type-tag text-ink-soft">{t("table")}</span>
        <span className="font-display text-4xl leading-none" data-testid="where-table">
          {order.table}
        </span>
      </div>
    );
  }
  return (
    <div className="border-b border-rule pb-2" data-testid="where-strip">
      <p className="font-display text-2xl leading-none tracking-[0.06em] uppercase">{fulfilmentLabel(order, t)}</p>
      {order.customerName ? <p className="mt-1 text-lg">{order.customerName}</p> : null}
    </div>
  );
}
