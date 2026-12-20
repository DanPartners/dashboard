import { isToPay } from "./paying";
import { CONTRAST, ensureContrast } from "./theme";
import type { Order, OrderSource, OrderStatus } from "./types";

/**
 * The orders board: the same four columns for every shop, left to right
 * (RK, 3 Dec 2026, DAN-118): New, Preparing, Ready, Served. There are no
 * presets and no column editor; the cloud's `board` says the same.
 *
 * New is split in two on screen: To pay (an order to pay at the counter,
 * not yet marked Paid) and Paid. An order to pay leaves New only once it is
 * Paid: paid first, the cloud's rule (`payment_due`).
 *
 * An order's status is the role of the furthest column it has reached; its
 * `column` is where it sits. One without a column sits in the first column
 * for its status.
 */
export type ColumnRole = "incoming" | "in_progress" | "ready" | "completed";

export type BoardColumn = {
  /** Stable: tickets point at it. */
  id: string;
  nameEn: string;
  nameZh: string;
  role: ColumnRole;
  /** The ticket's border on screen. */
  colour: string;
};

export type Board = { columns: BoardColumn[] };

/** Every shop's board, as the cloud has it. */
export const DEFAULT_BOARD: Board = {
  columns: [
    { id: "new", nameEn: "New", nameZh: "新單", role: "incoming", colour: "#1f9d55" },
    { id: "preparing", nameEn: "Preparing", nameZh: "製作中", role: "in_progress", colour: "#2f6fdb" },
    { id: "ready", nameEn: "Ready", nameZh: "可取", role: "ready", colour: "#c8402f" },
    { id: "completed", nameEn: "Served", nameZh: "已出餐", role: "completed", colour: "#8a8a8a" },
  ],
};

const RANK: Record<ColumnRole, number> = { incoming: 0, in_progress: 1, ready: 2, completed: 3 };

export function roleOf(status: OrderStatus): ColumnRole | null {
  switch (status) {
    case "new":
      return "incoming";
    case "preparing":
      return "in_progress";
    case "ready":
      return "ready";
    case "completed":
      return "completed";
    default:
      return null;
  }
}

export function statusOf(role: ColumnRole): OrderStatus {
  return role === "incoming" ? "new" : role === "in_progress" ? "preparing" : role;
}

/** The furthest of two statuses along the board. */
function furthest(a: OrderStatus, b: OrderStatus): OrderStatus {
  const ra = roleOf(a);
  const rb = roleOf(b);
  if (!ra || !rb) return a === "cancelled" ? a : b;
  return RANK[ra] >= RANK[rb] ? a : b;
}

/** Where an order sits (the server's rule): its own column unless it has gone further, else the first for its status. */
export function columnOf(board: Board, order: Pick<Order, "status" | "column">): BoardColumn | null {
  const role = roleOf(order.status);
  if (!role) return null;
  const own = order.column ? board.columns.find((column) => column.id === order.column) : undefined;
  if (own && RANK[own.role] >= RANK[role]) return own;
  return board.columns.find((column) => column.role === role) ?? [...board.columns].reverse().find((column) => RANK[column.role] < RANK[role]) ?? null;
}

export function startFor(board: Board, source: OrderSource): BoardColumn {
  const incoming = board.columns.find((column) => column.role === "incoming") ?? board.columns[0];
  if (source === "online") return incoming;
  return board.columns.find((column) => column.role === "in_progress") ?? incoming;
}

export function nextAfter(board: Board, id: string): BoardColumn | null {
  const at = board.columns.findIndex((column) => column.id === id);
  return at >= 0 ? (board.columns[at + 1] ?? null) : null;
}

/** The status an order has after moving into `column`. */
export function statusAfter(order: Pick<Order, "status">, column: BoardColumn): OrderStatus {
  return furthest(statusOf(column.role), order.status);
}

/** A column's heading: one language filled in is the heading in both. */
export function columnName(column: BoardColumn, locale: string): string {
  const en = column.nameEn.trim();
  const zh = column.nameZh.trim();
  return locale === "zh-Hant" ? zh || en : en || zh;
}

/** The other language's name, for the small gloss, when both are set. */
export function columnGloss(column: BoardColumn, locale: string): string {
  const en = column.nameEn.trim();
  const zh = column.nameZh.trim();
  if (!en || !zh) return "";
  return locale === "zh-Hant" ? en : zh;
}

/**
 * The next step for a ticket: the column it moves to and what the button
 * says. Accept from incoming; Mark ready into a ready column; Collected,
 * Delivered or Served into completed; otherwise Move to the column's name.
 */
export type NextStep = { column: BoardColumn; kind: "accept" | "ready" | "done" | "move" };

export function nextStep(board: Board, order: Order): NextStep | null {
  const here = columnOf(board, order);
  if (!here || order.status === "completed" || order.status === "cancelled") return null;
  // To pay: Paid first, then it moves on (DAN-118).
  if (waitsToPay(board, order)) return null;
  const next = nextAfter(board, here.id);
  if (!next) return null;
  if (here.role === "incoming") return { column: next, kind: "accept" };
  if (next.role === "completed") return { column: next, kind: "done" };
  if (next.role === "ready" && here.role !== "ready") return { column: next, kind: "ready" };
  return { column: next, kind: "move" };
}

/**
 * Paid first (RK, 3 Dec 2026, DAN-118): an order to pay at the counter waits
 * in New, under To pay, until the shop marks it Paid. The cloud refuses to
 * move it on before then (`payment_due`). An order the shop took itself
 * starts in Preparing and is not held.
 */
export function waitsToPay(board: Board, order: Pick<Order, "status" | "column" | "payment">): boolean {
  return isToPay(order) && columnOf(board, order)?.role === "incoming";
}

/** The columns a board on this device shows: every one, or all but the completed one (Served) when this device hides it. */
export function shownColumns(board: Board, hideCompleted: boolean): BoardColumn[] {
  if (!hideCompleted) return board.columns;
  const shown = board.columns.filter((column) => column.role !== "completed");
  return shown.length > 0 ? shown : board.columns;
}

/** How many orders sit in the completed column: the count on the button that shows or hides it. */
export function completedCount(board: Board, orders: Pick<Order, "status" | "column">[]): number {
  return orders.filter((order) => columnOf(board, order)?.role === "completed").length;
}

const TRACK = "minmax(8rem,1fr)";
const NO_TRACK = "minmax(0rem,0fr)";
/** A column put away behind its own title: as wide as one control (RK, 20 Dec 2026, DAN-175). */
const STRIP = "minmax(2.75rem,0fr)";
const GAP = "var(--board-gap)";
const NO_GAP = "0rem";

/**
 * The board's grid from a tablet up: a track per column and one per gap
 * between them, so a hidden column and its gap close to nothing and the
 * columns on show share the room. Every board has the same tracks whatever
 * is hidden, so the browser can ease from one to the other. `wide` is from
 * 1536px, where the first column (New, split in two) takes two tracks.
 * Each column's place is a `grid-column` value for each.
 *
 * `strips` are the columns not on show that keep a slim strip on the board,
 * with the gap before it, in place of closing to nothing.
 */
export function boardTracks(board: Board, shown: BoardColumn[], strips: BoardColumn[] = []): { tracks: string; wide: string; places: Map<string, { at: string; wide: string }> } {
  const on = new Set(shown.map((column) => column.id));
  const thin = new Set(strips.map((column) => column.id));
  const tracks: string[] = [];
  const wide: string[] = [];
  const places = new Map<string, { at: string; wide: string }>();
  let seenOne = false;
  for (const column of board.columns) {
    const strip = thin.has(column.id) && !on.has(column.id);
    const visible = on.has(column.id) || strip;
    // A gap only between two columns on show.
    if (tracks.length > 0) {
      const gap = visible && seenOne ? GAP : NO_GAP;
      tracks.push(gap);
      wide.push(gap);
    }
    const size = strip ? STRIP : visible ? TRACK : NO_TRACK;
    const split = column.role === "incoming";
    places.set(column.id, { at: `${tracks.length + 1} / span 1`, wide: `${wide.length + 1} / span ${split ? 3 : 1}` });
    tracks.push(size);
    wide.push(...(split ? [size, visible ? GAP : NO_GAP, size] : [size]));
    seenOne ||= visible;
  }
  return { tracks: tracks.join(" "), wide: wide.join(" "), places };
}

/** The column a ticket may be sent back to: the one before, when it is the same stage. */
export function backStep(board: Board, order: Order): BoardColumn | null {
  const here = columnOf(board, order);
  if (!here || order.status === "completed" || order.status === "cancelled") return null;
  const at = board.columns.findIndex((column) => column.id === here.id);
  const before = at > 0 ? board.columns[at - 1] : null;
  return before && before.role === here.role ? before : null;
}

/**
 * A column's colour as it shows on screen: the owner's choice, strengthened
 * when it would be hard to see on the shop's theme (as the theme does with
 * its own accent).
 */
export function shownColour(colour: string, paper: string): { colour: string; strengthened: boolean } {
  const shown = ensureContrast(colour, paper, CONTRAST.fill);
  return { colour: shown, strengthened: shown.toLowerCase() !== colour.toLowerCase() };
}
