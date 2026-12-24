import { isDanError } from "./errors";
import { messageForError, type CopyKey } from "./i18n";
import type { MenuItem, MenuItemPatch, Order } from "./types";

/*
 * "Sold out" that comes undone by itself (DAN-211, text 39). An order that is
 * rejected or cancelled gives its portions back, and the cloud puts a dish
 * whose count leaves 0 on sale again. An order is often rejected because that
 * dish has run out, so the owner is told, with one button to undo it. The
 * cloud says nothing of it: the dish before the reject and after it does.
 */

/** A dish that was sold out before an order of it was turned down. `known`: the menu here is from after that, so sold out now means it stayed, or is again. */
export type GaveBack = { id: string; known: boolean };

/** The dishes on an order, a set's own included, that are sold out: each once. */
export function soldOutOn(order: Pick<Order, "lines">, items: MenuItem[]): string[] {
  const ids = order.lines.flatMap((line) => [line.itemId, ...line.components.map((part) => items.find((item) => item.number === part.number)?.id ?? "")]);
  return [...new Set(ids)].filter((id) => items.some((item) => item.id === id && item.soldOut));
}

const onSaleAgain = (item: MenuItem) => !item.soldOut && !item.draft && (item.remaining ?? 0) > 0;

/** What to tell the owner of now: the dishes given back that are on sale, by number. */
export function backOnSale(gaveBack: GaveBack[], items: MenuItem[]): MenuItem[] {
  return items.filter((item) => onSaleAgain(item) && gaveBack.some((entry) => entry.id === item.id)).sort((a, b) => a.number - b.number);
}

/** The list after the menu has changed: a dish that is sold out again, or gone, is off it for good. The same list when nothing changed. */
export function settle(gaveBack: GaveBack[], items: MenuItem[]): GaveBack[] {
  const next = gaveBack.flatMap((entry) => {
    const item = items.find((dish) => dish.id === entry.id);
    if (item && onSaleAgain(item)) return entry.known ? [entry] : [{ ...entry, known: true }];
    return item && !entry.known ? [entry] : [];
  });
  return next.length === gaveBack.length && next.every((entry, at) => entry === gaveBack[at]) ? gaveBack : next;
}

/** Why a dish was not changed. Marked as sold out with no internet, it goes on selling: said so, with when to tap again. */
export function whyNotMarked(error: unknown, patch: MenuItemPatch, t: (key: CopyKey) => string): string {
  const code = isDanError(error) ? error.code : undefined;
  if (patch.soldOut && (code === "unreachable" || code === "timeout")) return t("menuNotMarked");
  return messageForError(code, t, error instanceof Error ? error.message : undefined);
}
