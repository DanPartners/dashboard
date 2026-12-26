import { columnOf, type Board, type BoardColumn } from "./board";
import type { Order } from "./types";

/*
 * Orders entering a column, as this tablet sees them live: what the
 * new-order sound is made of (DAN-26, DAN-93).
 *
 * What the tablet loads (opening the page, a refresh) is only noted, never
 * told, so nothing is replayed. Two exceptions: a sign-in that ended without
 * the staff knowing (DAN-256), where what came until someone signed in again
 * is told then, and a break in the line (DAN-267), after which the orders in
 * New that this tablet has never shown are told together. A ticket the cloud remapped to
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

/** How long what came meanwhile is still news once someone has signed in again. */
const STILL_NEWS_MS = 60_000;
/** The orders this tablet knew as its sign-in was made good again, and when that was. Null: nothing was missed. */
let away: { knew: Set<string>; until: number } | null = null;

/**
 * Someone signs in again on a tablet that had been signed out without its
 * staff knowing (DAN-256). Said before the board is loaded, so that the
 * orders which came meanwhile are told once it is (`missedOrders`).
 */
export function signedInAgain() {
  away = { knew: new Set(known.keys()), until: Date.now() + STILL_NEWS_MS };
}

/**
 * The orders that came while this tablet was signed out, as arrivals, once.
 * Asked by the Orders page with the board it shows: any other load is only
 * noted.
 */
export function missedOrders(orders: Order[], board: Board): Arrival[] {
  const before = away;
  away = null;
  if (!before || before.until < Date.now()) return [];
  return orders.flatMap((order) => {
    const column = columnOf(board, order);
    if (!column || order.status === "cancelled" || before.knew.has(order.id)) return [];
    return [{ key: keyOf(order, column), order, column, fresh: true }];
  });
}

/**
 * The orders in New that this tablet has never shown (DAN-267): asked of a
 * load that follows a break in the line, before it is noted. The first load
 * of a page is never asked: it tells nothing.
 */
export function unseenNew(orders: Order[], board: Board): Order[] {
  return orders.filter((order) => order.status !== "cancelled" && !order.columnRemap && !known.has(order.id) && columnOf(board, order)?.role === "incoming");
}

const missedListeners = new Set<(orders: Order[]) => void>();

/** Orders that came while the line was down, told together: one sound for all of them, not one for each. */
export function tellMissed(orders: Order[]) {
  for (const listener of missedListeners) listener(orders);
}

export function onMissed(listener: (orders: Order[]) => void): () => void {
  missedListeners.add(listener);
  return () => missedListeners.delete(listener);
}

/** The one sound's key for orders told together: the same on every tab of the device, so that one of them plays it. */
export function missedKey(orders: Order[]): string {
  return `missed|${orders.map((order) => order.id).sort().join(",")}`;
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
  away = null;
}
