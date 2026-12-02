import { columnOf, type Board } from "./board";
import { lineTotal } from "./pricing";
import { billLines, lineDetails, type TicketDetail } from "./ticket";
import type { Order } from "./types";

/**
 * Printing an order (RK, 2 Dec 2026, DAN-107). There is no machine in the
 * shop to drive a printer, so the dashboard prints through the browser: the
 * device's own print dialog, to whatever printer that phone, tablet or
 * computer already uses. Every order has a Print button, and each device can
 * be set to print the orders accepted on it (`printOnAccept`).
 *
 * The ticket is the order with prices, for the kitchen and the counter alike.
 * A phone number goes on paper only for a delivery, where the driver needs it.
 */

export type TicketLine = {
  key: string;
  number: number;
  nameEn: string;
  nameZh: string;
  qty: number;
  /** A set meal's dishes. */
  parts: { nameEn: string; nameZh: string; qty: number }[];
  /** The options chosen, then the extras on the item. */
  details: TicketDetail[];
  /** What the line came to, its extras included. */
  totalPence: number;
};

export type PrintedOrder = {
  lines: TicketLine[];
  /** The bill's charges and discounts, above the total. */
  charges: ReturnType<typeof billLines>;
  deliveryFeePence: number | null;
  totalPence: number;
  /** Where a delivery goes and who to ring. Empty unless it is a delivery. */
  address: string;
  phone: string;
  /** Paid, not paid yet, or nothing to say (an old order kept without a payment). */
  paid: boolean | null;
  /** Not paid yet, on a delivery: the driver takes cash. */
  cashOnDelivery: boolean;
};

/** What goes on an order's printed ticket. */
export function printedOrder(order: Order): PrintedOrder {
  const delivery = order.fulfilment === "delivery";
  const paid = order.payment ? order.payment.status === "paid" : null;
  return {
    lines: order.lines.map((line, index) => ({
      key: `${index}:${line.number}`,
      number: line.number,
      nameEn: line.nameEn,
      nameZh: line.nameZh,
      qty: line.qty,
      parts: line.components.map((part) => ({ nameEn: part.nameEn, nameZh: part.nameZh, qty: part.qty })),
      details: lineDetails(line),
      totalPence: lineTotal(line),
    })),
    charges: billLines(order),
    deliveryFeePence: delivery && order.deliveryFeePence ? order.deliveryFeePence : null,
    totalPence: order.totalPence,
    address: delivery ? order.address.trim() : "",
    phone: delivery ? order.phone.trim() : "",
    paid,
    cashOnDelivery: delivery && paid === false,
  };
}

/**
 * Whether moving `order` to the column `to` accepts it: it is in the first
 * column (New), and goes on to any later one. Sending it back is not.
 */
export function isAccepting(board: Board, order: Order, to: string): boolean {
  const here = columnOf(board, order);
  if (!here || here.role !== "incoming") return false;
  const from = board.columns.findIndex((column) => column.id === here.id);
  const target = board.columns.findIndex((column) => column.id === to);
  return target > from;
}

/**
 * The order being printed, if any. One at a time: printing another replaces
 * it. The page that asks to print sets it; the ticket host shows it.
 */
let printing: Order | null = null;
const listeners = new Set<() => void>();

export function printingOrder(): Order | null {
  return printing;
}

export function setPrintingOrder(order: Order | null) {
  printing = order;
  for (const listener of listeners) listener();
}

export function onPrintingChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
