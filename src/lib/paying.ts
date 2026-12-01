import { DanError } from "./errors";
import { byWay, takesAny, type OrderingSettings, type Way } from "./ordering";
import type { Fulfilment, Order, OrderPayment } from "./types";

/**
 * Paying in person (RK, 30 Nov 2026, DAN-75). An order staff create follows
 * the shop's rule for its way of ordering: where the way can be paid in
 * person afterwards it may go to the board to pay, and where it is pay first
 * only, staff say how it was paid before it is placed. Staff mark an order
 * as paid by cash or on the shop's own card machine. The shop server holds
 * the rule; this mirrors it for the demo and so the screen can ask the right
 * question before the order is sent.
 */

/** How an order was paid in person. The card machine is the shop's own, not a card payment through Dan. */
export const PAID_WITH = ["cash", "card_machine"] as const;
export type PaidWith = (typeof PAID_WITH)[number];

/** How staff say a new order is paid: in person afterwards, or already. */
export type StaffPay = "later" | PaidWith;

/** The way of ordering an order staff create belongs to. */
export function wayOf(fulfilment: Fulfilment): Way {
  return fulfilment === "eat_in" ? "table" : fulfilment === "delivery" ? "delivery" : "collection";
}

/**
 * Whether an order received this way may be placed to pay afterwards: where
 * the way takes payment in person, and where the shop has set no payment for
 * it at all (a way it does not offer online). Not where it is pay first only.
 */
export function mayPayLater(settings: OrderingSettings, fulfilment: Fulfilment): boolean {
  const way = byWay(settings)[wayOf(fulfilment)];
  return way.inPerson || !takesAny(way);
}

/** The payment a new staff order starts with. Refused for "later" on a way that is pay first only. */
export function staffPayment(settings: OrderingSettings, fulfilment: Fulfilment, pay: StaffPay): OrderPayment {
  if (pay !== "later") return { method: "at_shop", status: "paid", paidWith: pay };
  if (!mayPayLater(settings, fulfilment)) {
    throw new DanError("payment_required", "This kind of order is paid before it is placed. Mark it as paid by cash or by card machine.");
  }
  return { method: "at_shop", status: "due", paidWith: null };
}

/** Still to pay in person: not cancelled, and its payment in person is due. */
export function isToPay(order: Pick<Order, "status" | "payment">): boolean {
  return order.status !== "cancelled" && order.payment?.method === "at_shop" && order.payment.status === "due";
}

/** A bill the Checkout view lists: completed, and still to pay in person. */
export function isOpenBill(order: Pick<Order, "status" | "payment">): boolean {
  return order.status === "completed" && isToPay(order);
}

/** Paid in person, so the owner can say it was not paid after all. */
export function isPaidInPerson(order: Pick<Order, "status" | "payment">): boolean {
  return order.payment?.method === "at_shop" && order.payment.status === "paid";
}

/** The open bills, the oldest first, as the shop server lists them. */
export function openBills<T extends Pick<Order, "status" | "payment" | "createdAt">>(orders: T[]): T[] {
  return orders.filter(isOpenBill).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
