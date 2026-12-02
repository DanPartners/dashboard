import { percentText, signedPence } from "./addons";
import type { Order, OrderLine } from "./types";

/** What was chosen for an item: an option, or an add-on on the item. */
export type TicketDetail = { nameEn: string; nameZh: string; addon: boolean };

/** What was chosen for a line: each option, then each add-on on the item. */
export function lineDetails(line: Pick<OrderLine, "options" | "addons">): TicketDetail[] {
  return [
    ...(line.options ?? []).map((option) => ({ nameEn: option.nameEn, nameZh: option.nameZh, addon: false })),
    ...(line.addons ?? []).map((addon) => ({ nameEn: addon.nameEn, nameZh: addon.nameZh, addon: true })),
  ];
}

/**
 * The bill's charges and discounts as the order's own page shows them above
 * the total: the name, its percentage when it is one, and what it came to.
 */
export function billLines(order: Pick<Order, "addons">): { id: string; nameEn: string; nameZh: string; rate: string; amount: string }[] {
  return (order.addons ?? []).map((addon) => ({
    id: addon.id,
    nameEn: addon.nameEn,
    nameZh: addon.nameZh,
    rate: addon.kind === "percent" ? percentText(addon.value) : "",
    amount: signedPence(addon.amountPence),
  }));
}
