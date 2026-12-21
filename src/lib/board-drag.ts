import { columnOf, nextAfter, waitsToPay, type Board, type BoardColumn } from "./board";
import type { Order } from "./types";

/**
 * Carrying a ticket to another column (RK, 21 Dec 2026, DAN-186): the rules,
 * apart from the page. A mouse carries a ticket as soon as it is pulled; a
 * finger must press and hold first, so a swipe still scrolls the board. Let
 * go over another column, the board asks before anything moves.
 */

/** How far a mouse pulls a ticket before the press is a drag, not a click. */
export const DRAG_SLOP = 6;
/** How long a finger rests on a ticket before it is carried. */
export const HOLD_MS = 350;
/** A finger that has gone this far before the hold is up is scrolling. */
export const HOLD_SLOP = 10;

export type PressInput = "mouse" | "pen" | "touch";

/** What a press on a ticket has become, `moved` pixels from where it began and `heldMs` after. */
export function pressBecomes(input: PressInput, moved: number, heldMs: number): "wait" | "drag" | "scroll" {
  if (input !== "touch") return moved >= DRAG_SLOP ? "drag" : "wait";
  if (heldMs >= HOLD_MS) return "drag";
  return moved >= HOLD_SLOP ? "scroll" : "wait";
}

/**
 * The column under the pointer: by where it is across the board only, so an
 * empty column takes a ticket as well as a full one. In the gap between two
 * columns it is the nearer; off either end of the board, none.
 */
export function columnAt(columns: readonly { id: string; left: number; right: number }[], x: number): string | null {
  if (columns.length === 0) return null;
  const first = Math.min(...columns.map((column) => column.left));
  const last = Math.max(...columns.map((column) => column.right));
  if (x < first || x > last) return null;
  let nearest: { id: string; away: number } | null = null;
  for (const column of columns) {
    const away = x < column.left ? column.left - x : x > column.right ? x - column.right : 0;
    if (!nearest || away < nearest.away) nearest = { id: column.id, away };
  }
  return nearest?.id ?? null;
}

export type DropPlan =
  /** Its own column, or nowhere: nothing to ask. */
  | { kind: "none" }
  /** The cloud would refuse it, for this reason: say so, ask nothing. */
  | { kind: "refused"; code: "payment_due" | "forbidden" }
  /** Ask, then move: the owner's move to any column, or a demo visitor's one step on. */
  | { kind: "move"; column: BoardColumn; by: "owner" | "step" };

/**
 * What letting a ticket go over column `to` means. The cloud decides; this
 * says the same first, so the board asks only about a move that can happen:
 * an order still to pay stays in New (DAN-118), and a demo's visitor moves an
 * order one step on, never back (DAN-105).
 */
export function dropPlan(board: Board, order: Order, to: string | null, owner: boolean): DropPlan {
  const here = columnOf(board, order);
  const column = to ? board.columns.find((entry) => entry.id === to) : undefined;
  if (!here || !column || column.id === here.id) return { kind: "none" };
  if (waitsToPay(board, order) && column.role !== "incoming") return { kind: "refused", code: "payment_due" };
  if (owner) return { kind: "move", column, by: "owner" };
  return nextAfter(board, here.id)?.id === column.id ? { kind: "move", column, by: "step" } : { kind: "refused", code: "forbidden" };
}
