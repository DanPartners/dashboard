"use client";

import { useI18n } from "@/lib/i18n";
import type { Order } from "@/lib/types";

/**
 * For an order paid on the shop's Square whose items changed in Dan after:
 * Square's own screens still show the items as they were paid for (DAN-253).
 * Not for a cancelled one, which leaves those screens.
 */
export function SquareFirstNote({ order, className = "" }: { order: Pick<Order, "status" | "squareShowsFirst">; className?: string }) {
  const { t } = useI18n();
  if (!order.squareShowsFirst || order.status === "cancelled") return null;
  return (
    <p className={`notice px-3 py-2 text-sm leading-snug ${className}`} data-testid="square-first-note">
      {t("squareShowsFirst")}
    </p>
  );
}
