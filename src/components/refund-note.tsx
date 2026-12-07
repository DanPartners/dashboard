"use client";

import { formatPence } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { refundState } from "@/lib/order-edit";
import type { Order } from "@/lib/types";

/**
 * For a cancelled order that was paid online: the card refunded, the refund
 * on its way, held at Stripe (DAN-131: often a Stripe balance too low; Dan
 * follows it until Stripe makes it or it fails), the refund failed (the
 * owner does it in Stripe), or a bank transfer the owner sends back themselves.
 */
export function RefundNote({ order, className = "" }: { order: Pick<Order, "status" | "payment" | "paidPence" | "totalPence" | "refund">; className?: string }) {
  const { t } = useI18n();
  const refund = refundState(order);
  if (!refund) return null;
  const amount = formatPence(refund.pence);
  const urgent = refund.state === "failed" || refund.state === "bank";
  return (
    <p
      className={`${urgent ? "notice-strong" : "notice border-rule"} px-2 py-1 text-sm leading-snug ${className}`}
      role={refund.state === "failed" ? "alert" : undefined}
      data-testid="refund-note"
      data-refund={refund.state}
    >
      {refund.state === "refunded" ? (
        <>
          <strong className="font-display">{amount}</strong> {t("refundDone")}
        </>
      ) : refund.state === "pending" || refund.state === "held" ? (
        <>
          <strong className="font-display">{amount}</strong> {t(refund.state === "held" ? "refundHeld" : "refundPending")}
        </>
      ) : (
        <>
          {t(refund.state === "failed" ? "refundFailedOne" : "refundBank")} <strong className="font-display">{amount}</strong>.
        </>
      )}
    </p>
  );
}

/** Cancelled card orders whose refund Stripe would not make: the owner refunds them in Stripe. */
export function RefundFailures({ orders }: { orders: Order[] }) {
  const { t } = useI18n();
  const failed = orders.filter((order) => order.status === "cancelled" && order.refund === "failed");
  if (failed.length === 0) return null;
  return (
    <p className="mb-4 notice text-sm" role="alert" data-testid="refund-failed">
      {t("refundFailedFor")} {failed.map((order) => (order.number > 0 ? `#${order.number}` : order.customerName)).join(", ")}
    </p>
  );
}
