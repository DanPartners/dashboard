import { columnOf, type Board, type BoardColumn } from "./board";
import type { Order } from "./types";

/*
 * Orders entering a column, as this tablet sees them live: what the
 * new-order sound is made of (DAN-26, DAN-93).
 *
 * What the tablet loads (opening the page, a refresh, a reconnect) is only
 * noted, never told, so nothing is replayed. A ticket the cloud remapped to
 * another column (`columnRemap`, kept from the column presets, which DAN-118
 * removed) is noted, not told. A move this tablet
 * made itself is not news to it. An unpaid order is not on the board, so it
 * first appears, and is told, when it is paid.
 */

export type Arrival = {
  key: string;
  order: Order;
  column: BoardColumn;
  /** The tablet had not seen this order on the board before: it has just reached it. */
  fresh: boolean;
};

const known = new Map<string, string>();
const listeners = new Set<(arrival: Arrival) => void>();
/** Moves this tablet asked for: order id → column id, until then. */
const mine = new Map<string, { column: string; until: number }>();

function keyOf(order: Order, column: BoardColumn): string {
  return `${order.id}|${column.id}|${order.columnAt ?? order.createdAt}`;
}

/** Notes what is on the board now, silently (a load, refresh or reconnect). */
export function noteBoard(orders: Order[], board: Board) {
  for (const order of orders) {
    const column = columnOf(board, order);
    if (column) known.set(order.id, keyOf(order, column));
  }
}

/** This tablet is about to move a ticket: it does not need telling. */
export function expectMine(orderId: string, columnId: string) {
  mine.set(orderId, { column: columnId, until: Date.now() + 15_000 });
}

/** An order as it changed live. Tells listeners if it entered a column. */
export function seeOrder(order: Order, board: Board) {
  const column = columnOf(board, order);
  if (!column || order.status === "cancelled") {
    known.delete(order.id);
    return;
  }
  const key = keyOf(order, column);
  const before = known.get(order.id);
  if (before === key) return;
  known.set(order.id, key);
  if (order.columnRemap) return;
  const expected = mine.get(order.id);
  if (expected && expected.column === column.id && expected.until > Date.now()) {
    mine.delete(order.id);
    return;
  }
  for (const listener of listeners) listener({ key, order, column, fresh: before === undefined });
}

/**
 * The new-order sound's rule (RK, 1 Dec 2026, DAN-93): an order seen for the
 * first time, in the New column (the board's incoming one, whatever it is
 * called). An online order arrives there; a card order once it is paid; a
 * bank transfer once it is marked Paid. A manual order starts in the second
 * column, and a ticket sent back into New is not new, so neither sounds.
 */
export function isNewOrder(arrival: Arrival): boolean {
  return arrival.fresh && arrival.column.role === "incoming";
}

export function onArrival(listener: (arrival: Arrival) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** For tests. */
export function forgetArrivals() {
  known.clear();
  mine.clear();
}
