import { columnOf, type Board } from "./board";
import type { CopyKey } from "./i18n";
import type { Locale } from "./storage";
import type { Order } from "./types";

/*
 * The shop is closed and something is left to do (DAN-264): the Orders board
 * stays clear while an order is in New, Preparing or Ready, or a bank
 * transfer waits, and one line above it says how many.
 */

/** The orders still to finish: in any column before the completed one. */
export function ordersToFinish(board: Board, orders: Pick<Order, "status" | "column">[]): number {
  return orders.filter((order) => {
    const column = columnOf(board, order);
    return column !== null && column.role !== "completed";
  }).length;
}

/** "Closed to new orders. 2 orders still to finish. 1 bank transfer still to check.": only what there is. */
export function closedWords(t: (key: CopyKey) => string, locale: Locale, orders: number, transfers: number): string {
  const said = [t("closedLine")];
  if (orders > 0) said.push(t(orders === 1 ? "closedOrderLeft" : "closedOrdersLeft").replace("{count}", String(orders)));
  if (transfers > 0) said.push(t(transfers === 1 ? "closedTransferLeft" : "closedTransfersLeft").replace("{count}", String(transfers)));
  return said.join(locale === "zh-Hant" ? "" : " ");
}
