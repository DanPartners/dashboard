import { CONTRAST, ensureContrast } from "./theme";
import type { Order, OrderSource, OrderStatus } from "./types";

/**
 * The orders board: the shop's columns, left to right, from one of two
 * presets (RK, 1 Dec 2026, DAN-90): New, Preparing, Ready, Served; or, for a
 * shop working alongside its own till, New, Imported, Ready, Collected.
 * There is no column editor. The shop's rules hold the preset; this mirrors
 * them for the demo.
 *
 * An order's status is the role of the furthest column it has reached; its
 * `column` is where it sits. One without a column sits in the first column
 * for its status.
 */
export type ColumnRole = "incoming" | "in_progress" | "ready" | "completed";

export type BoardColumn = {
  /** Stable: triggers and tickets point at it, so renaming changes nothing. */
  id: string;
  nameEn: string;
  nameZh: string;
  role: ColumnRole;
  /** The ticket's border on screen. */
  colour: string;
};

/** `standard`: New, Preparing, Ready, Served. `own_till`: New, Imported, Ready, Collected. */
export type BoardPreset = "standard" | "own_till";

/** `preset` is left out by a Dan cloud from before presets. */
export type Board = { columns: BoardColumn[]; preset?: BoardPreset };

export const ROLES: ColumnRole[] = ["incoming", "in_progress", "ready", "completed"];
export const PRESETS: BoardPreset[] = ["standard", "own_till"];

/** A preset's columns, as the shop's rules have them. Only the second column's id differs, so tickets keep their place. */
export function boardFor(preset: BoardPreset): Board {
  const ownTill = preset === "own_till";
  return {
    preset,
    columns: [
      { id: "new", nameEn: "New", nameZh: "新單", role: "incoming", colour: "#1f9d55" },
      ownTill
        ? { id: "imported", nameEn: "Imported", nameZh: "已入單", role: "in_progress", colour: "#2f6fdb" }
        : { id: "preparing", nameEn: "Preparing", nameZh: "製作中", role: "in_progress", colour: "#2f6fdb" },
      { id: "ready", nameEn: "Ready", nameZh: "可取", role: "ready", colour: "#d7372a" },
      ownTill
        ? { id: "completed", nameEn: "Collected", nameZh: "已取", role: "completed", colour: "#8a8a8a" }
        : { id: "completed", nameEn: "Served", nameZh: "已出餐", role: "completed", colour: "#8a8a8a" },
    ],
  };
}

/** Which preset a board is: the second only with its Imported column. */
export function presetOf(board: Board): BoardPreset {
  return board.preset ?? (board.columns.some((column) => column.id === "imported") ? "own_till" : "standard");
}

/** The first preset: every shop starts with it. */
export const DEFAULT_BOARD: Board = boardFor("standard");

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

/** Reads a saved board as the shop's rules do: always one of the presets, an owner's own board from before being the first. */
export function normalizeBoard(value: unknown): Board {
  const board = value as Board | null;
  if (!board || !Array.isArray(board.columns)) return DEFAULT_BOARD;
  return boardFor(presetOf(board));
}

export type PlannedMove = { orderId: string; from: string; to: string };

/**
 * For each open ticket in a removed column: the nearest remaining column to
 * its left with the same role (never back a step), else the first of its
 * role. Those with nowhere to go are counted as stuck. The server's rule.
 */
export function planMoves(old: Board, next: Board, orders: Order[]): { moves: PlannedMove[]; stuck: number } {
  const moves: PlannedMove[] = [];
  let stuck = 0;
  for (const order of orders) {
    if (!["new", "preparing", "ready"].includes(order.status) || order.number <= 0) continue;
    const at = columnOf(old, order);
    const role = roleOf(order.status);
    if (!at || !role || next.columns.some((column) => column.id === at.id)) continue;
    const position = old.columns.findIndex((column) => column.id === at.id);
    const left = old.columns
      .slice(0, position)
      .reverse()
      .filter((column) => column.role === role)
      .map((column) => next.columns.find((kept) => kept.id === column.id))
      .find(Boolean);
    const target = left ?? next.columns.find((column) => column.role === role);
    if (target) moves.push({ orderId: order.id, from: at.id, to: target.id });
    else stuck++;
  }
  return { moves, stuck };
}

/**
 * The next step for a ticket: the column it moves to and what the button
 * says. Accept from incoming; Mark ready into a ready column (from the
 * kitchen side); Collected, Delivered or Served into completed; otherwise
 * Move to the column's name.
 */
export type NextStep = { column: BoardColumn; kind: "accept" | "ready" | "done" | "move" };

export function nextStep(board: Board, order: Order): NextStep | null {
  const here = columnOf(board, order);
  if (!here || order.status === "completed" || order.status === "cancelled") return null;
  const next = nextAfter(board, here.id);
  if (!next) return null;
  if (here.role === "incoming") return { column: next, kind: "accept" };
  if (next.role === "completed") return { column: next, kind: "done" };
  if (next.role === "ready" && here.role !== "ready") return { column: next, kind: "ready" };
  return { column: next, kind: "move" };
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
 * its own accent). Printed tickets never use it.
 */
export function shownColour(colour: string, paper: string): { colour: string; strengthened: boolean } {
  const shown = ensureContrast(colour, paper, CONTRAST.fill);
  return { colour: shown, strengthened: shown.toLowerCase() !== colour.toLowerCase() };
}
