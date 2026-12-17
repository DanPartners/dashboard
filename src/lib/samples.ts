import { columnOf, nextAfter, statusAfter, waitsToPay, type Board, type ColumnRole } from "./board";
import { optionsFor } from "./pricing";
import type { MenuItem, Order, OrderLine } from "./types";

/**
 * Sample orders on a demo shop's board (RK, 3 Dec 2026, DAN-111): four, two
 * in New (one To pay, one Paid, DAN-118) and one in each of Preparing and
 * Ready, made from the shop's own menu, so a
 * visitor has something to move along before a real order arrives. They
 * live in this browser tab only and are gone when it closes: the cloud never
 * sees them, and nobody else does. Each says Sample on its ticket.
 */
export const SAMPLE_PREFIX = "sample-";
const KEY = "dan.samples";

export type Samples = { address: string; orders: Order[] };

export function isSample(id: string): boolean {
  return id.startsWith(SAMPLE_PREFIX);
}

/** The columns the samples sit in, newest first: two in New, to pay at the counter and paid by card. */
const ROLES: ColumnRole[] = ["incoming", "incoming", "in_progress", "ready"];
/** How long ago each was placed, in minutes. */
const AGES = [1, 3, 6, 12];
/** The newest is to pay at the counter (DAN-118): it waits under To pay until the visitor marks it Paid. */
const TO_PAY = 0;

/**
 * Four sample orders for a shop's menu and board: one or two of its items
 * each, taken as they come (an item's first choice in each of its options),
 * collection, online. The newest is to pay at the counter, so the visitor
 * marks it Paid before accepting it (paid first, DAN-118); the others were
 * paid by card. Fewer when the board has no column for a step, none when
 * nothing on the menu can be taken.
 */
export function makeSamples(items: MenuItem[], board: Board, now: Date): Order[] {
  const menu = items
    .filter((item) => !item.draft && !item.soldOut && item.kind === "item" && item.pricePence > 0)
    .sort((a, b) => a.number - b.number);
  if (menu.length === 0) return [];
  return ROLES.flatMap((role, index) => {
    const column = board.columns.find((entry) => entry.role === role);
    if (!column) return [];
    const picks = [menu[(index * 2) % menu.length], menu[(index * 2 + 1) % menu.length]].filter((item, at, all) => all.findIndex((other) => other.id === item.id) === at);
    const lines: OrderLine[] = picks.map((item, at) => {
      const options = optionsFor(item, []);
      return {
        itemId: item.id,
        number: item.number,
        nameEn: item.nameEn,
        nameZh: item.nameZh,
        qty: at === 0 ? 1 : 2,
        unitPricePence: item.pricePence + options.reduce((sum, option) => sum + option.pricePence, 0),
        kind: "item",
        components: [],
        ...(options.length > 0 ? { options } : {}),
      };
    });
    const placed = new Date(now.getTime() - AGES[index] * 60_000).toISOString();
    const order: Order = {
      id: `${SAMPLE_PREFIX}${index + 1}`,
      number: 901 + index,
      createdAt: placed,
      source: "online",
      fulfilment: "collection",
      status: role === "incoming" ? "new" : role === "in_progress" ? "preparing" : "ready",
      customerName: "",
      phone: "",
      address: "",
      notes: "",
      lines,
      totalPence: lines.reduce((sum, line) => sum + line.qty * line.unitPricePence, 0),
      payment: index === TO_PAY ? { method: "at_shop", status: "due" } : { method: "card", status: "paid" },
      column: column.id,
      columnAt: placed,
    };
    return [order];
  });
}

/**
 * A sample moved into a column, as the cloud moves a visitor's real order: on
 * one column, never back (moving back is the owner's), and out of New only
 * once paid (DAN-118).
 */
export function moveSample(order: Order, board: Board, to: string, now: Date): Order {
  if (waitsToPay(board, order)) return order;
  const here = columnOf(board, order);
  const column = here ? nextAfter(board, here.id) : null;
  if (!column || column.id !== to) return order;
  return { ...order, column: column.id, columnAt: now.toISOString(), status: statusAfter(order, column) };
}

/** A sample to pay at the shop, paid. */
export function paySample(order: Order): Order {
  return order.payment?.status === "due" ? { ...order, payment: { ...order.payment, status: "paid" } } : order;
}

const listeners = new Set<() => void>();
/** undefined: not read from the tab yet. */
let cache: Samples | null | undefined;

function read(): Samples | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const found = JSON.parse(raw) as Partial<Samples> | null;
    if (!found || typeof found.address !== "string" || !Array.isArray(found.orders)) return null;
    return { address: found.address, orders: found.orders.filter((order) => typeof order?.id === "string" && isSample(order.id)) };
  } catch {
    return null;
  }
}

/** This tab's samples, and the demo they are for. */
export function getSamples(): Samples | null {
  if (cache === undefined) cache = read();
  return cache;
}

export function getServerSamples(): Samples | null {
  return null;
}

export function subscribeSamples(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Keeps this tab's samples (null: none). Without tab storage they last until the page is reloaded. */
export function writeSamples(next: Samples | null) {
  cache = next;
  if (typeof window !== "undefined") {
    try {
      if (next) window.sessionStorage.setItem(KEY, JSON.stringify(next));
      else window.sessionStorage.removeItem(KEY);
    } catch {
      // Kept in memory only.
    }
  }
  for (const listener of listeners) listener();
}

/** Puts samples on a demo's board in this tab, unless it already has them. */
export function ensureSamples(address: string, items: MenuItem[], board: Board, now = new Date()) {
  if (getSamples()?.address === address) return;
  writeSamples({ address, orders: makeSamples(items, board, now) });
}

/** One sample changed. */
export function updateSample(order: Order) {
  const current = getSamples();
  if (!current) return;
  writeSamples({ ...current, orders: current.orders.map((entry) => (entry.id === order.id ? order : entry)) });
}
