"use client";

import { formatPence, orderLabel, paidOnlineBy } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { refundState } from "@/lib/order-edit";
import type { Order } from "@/lib/types";
import { WithReference } from "./with-reference";

/**
 * What the owner reads of a bank transfer they must send back themselves: the
 * reference it came with and the sum (DAN-272), since the bank may show two
 * payments of the same sum. An order from before the reference was kept says
 * `without`.
 */
export function BankReturn({ order, pence, without }: { order: Pick<Order, "bankReference">; pence: number; without: "cancelBank" | "refundBank" }) {
  const { t, locale } = useI18n();
  const amount = <strong className="font-display">{formatPence(pence)}</strong>;
  if (!order.bankReference) {
    return (
      <>
        {t(without)} {amount}.
      </>
    );
  }
  const [before, after] = t("bankReturn").split("{amount}");
  return (
    <>
      <WithReference words={t("bankPaidRef")} reference={order.bankReference} />
      {locale === "zh-Hant" ? "" : " "}
      {before}
      {amount}
      {after}
    </>
  );
}

/**
 * For a cancelled order that was paid online: the payment refunded, the refund
 * on its way, held at Stripe (DAN-131: often a Stripe balance too low; Dan
 * follows it until Stripe makes it or it fails), the refund failed (the
 * owner does it in Stripe), or a bank transfer the owner sends back themselves.
 * An order paid on the shop's Square account says Square (DAN-243), and only
 * one paid by card says the money goes to a card (DAN-244).
 */
export function RefundNote({ order, className = "" }: { order: Pick<Order, "status" | "payment" | "paidPence" | "totalPence" | "refund" | "paidOnSquare" | "bankReference">; className?: string }) {
  const { t } = useI18n();
  const refund = refundState(order);
  if (!refund) return null;
  const amount = formatPence(refund.pence);
  const byCard = paidOnlineBy(order.payment) === "card";
  const urgent = refund.state === "failed" || refund.state === "bank";
  return (
    <p
      className={`${urgent ? "notice-bad" : "notice"} px-3 py-2 text-sm leading-snug ${className}`}
      role={refund.state === "failed" ? "alert" : undefined}
      data-testid="refund-note"
      data-refund={refund.state}
    >
      {refund.state === "refunded" ? (
        <>
          <strong className="font-display">{amount}</strong> {t(byCard ? "refundDone" : "refundDoneOnline")}
        </>
      ) : refund.state === "pending" || refund.state === "held" ? (
        <>
          <strong className="font-display">{amount}</strong> {t(refund.state !== "held" ? (byCard ? "refundPending" : "refundPendingOnline") : order.paidOnSquare ? "refundHeldSquare" : byCard ? "refundHeld" : "refundHeldOnline")}
        </>
      ) : refund.state === "bank" ? (
        <BankReturn order={order} pence={refund.pence} without="refundBank" />
      ) : (
        <>
          {t(order.paidOnSquare ? "refundFailedOneSquare" : "refundFailedOne")} <strong className="font-display">{amount}</strong>.
        </>
      )}
    </p>
  );
}

/** Cancelled orders paid online whose refund Stripe or Square would not make: the owner refunds them there. */
export function RefundFailures({ orders }: { orders: Order[] }) {
  const { t } = useI18n();
  const failed = orders.filter((order) => order.status === "cancelled" && order.refund === "failed");
  const groups = [
    { say: "refundFailedFor" as const, orders: failed.filter((order) => !order.paidOnSquare) },
    { say: "refundFailedForSquare" as const, orders: failed.filter((order) => order.paidOnSquare) },
  ].filter((group) => group.orders.length > 0);
  return groups.map((group) => (
    <p key={group.say} className="mb-4 notice-bad text-sm" role="alert" data-testid="refund-failed">
      {t(group.say)} {group.orders.map((order) => orderLabel(order.number, order.customerName)).join(", ")}
    </p>
  ));
}
