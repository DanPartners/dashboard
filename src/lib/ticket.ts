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

/** The id of a bill line for a promo code: an add-on's id never has a colon. */
export const PROMO_LINE = "code:";

/**
 * The bill's charges and discounts as the order's own page shows them above
 * the total: the name, its percentage when it is one, and what it came to.
 * Then the promo code typed at checkout (DAN-67), after the add-ons as the
 * cloud works it out: "Code LUNCH10", with the id `code:LUNCH10`.
 */
/**
 * The discounts on a bill that are not a promo code, each with what it took
 * off: "Student discount -£1.20" (DAN-211, text 88). A ticket and a row of
 * the list name them above the total, so staff see that one was claimed.
 */
export function discountLines(order: Pick<Order, "addons">) {
  return billLines({ addons: (order.addons ?? []).filter((addon) => addon.amountPence < 0) });
}

export function billLines(order: Pick<Order, "addons" | "promo">): { id: string; nameEn: string; nameZh: string; rate: string; amount: string }[] {
  const lines = (order.addons ?? []).map((addon) => ({
    id: addon.id,
    nameEn: addon.nameEn,
    nameZh: addon.nameZh,
    rate: addon.kind === "percent" ? percentText(addon.value) : "",
    amount: signedPence(addon.amountPence),
  }));
  const promo = order.promo;
  if (!promo) return lines;
  return [
    ...lines,
    {
      id: `${PROMO_LINE}${promo.code}`,
      nameEn: `Code ${promo.code}`,
      nameZh: `優惠碼 ${promo.code}`,
      rate: promo.kind === "percent" ? percentText(promo.value) : "",
      amount: signedPence(promo.amountPence),
    },
  ];
}
