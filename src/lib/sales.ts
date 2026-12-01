import { inLondonRange } from "./format";
import { lineTotal } from "./pricing";
import type { Order, SalesRange, SalesSummary, SalesTopItem } from "./types";

export function summarizeSales(orders: Order[], range: SalesRange, now: Date): SalesSummary {
  const picked = orders.filter((order) => inLondonRange(order.createdAt, range, now));
  const totalPence = picked.reduce((sum, order) => sum + order.totalPence, 0);
  const top = new Map<number, SalesTopItem>();

  for (const order of picked) {
    for (const line of order.lines) {
      const current = top.get(line.number) ?? {
        number: line.number,
        nameEn: line.nameEn,
        nameZh: line.nameZh,
        qty: 0,
        totalPence: 0,
      };
      current.qty += line.qty;
      // What the customer paid for it: the options chosen and the add-ons on the dish included.
      current.totalPence += lineTotal(line);
      top.set(line.number, current);
    }
  }

  const inPerson = (status: "due" | "paid", paidWith: "cash" | "card_machine" | null) =>
    picked
      .filter((order) => order.payment?.method === "at_shop" && order.payment.status === status && (order.payment.paidWith ?? null) === paidWith)
      .reduce((sum, order) => sum + order.totalPence, 0);

  const topItems = [...top.values()].sort((a, b) => b.qty - a.qty || b.totalPence - a.totalPence).slice(0, 5);

  return {
    range,
    orderCount: picked.length,
    totalPence,
    averagePence: picked.length ? Math.round(totalPence / picked.length) : 0,
    collectionCount: picked.filter((order) => order.fulfilment === "collection").length,
    deliveryCount: picked.filter((order) => order.fulfilment === "delivery").length,
    eatInCount: picked.filter((order) => order.fulfilment === "eat_in").length,
    openCount: picked.filter((order) => order.status !== "completed").length,
    topItems,
    // Paid in person, by how staff said, and still to pay (DAN-75).
    cashPence: inPerson("paid", "cash"),
    cardMachinePence: inPerson("paid", "card_machine"),
    toPayPence: inPerson("due", null),
  };
}
