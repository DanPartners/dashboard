import { DEFAULT_BOARD, waitsToPay, type Board } from "./board";
import { dayKey, inLondonRange, weekStartKey, zonedParts } from "./format";
import { lineTotal } from "./pricing";
import { isSample } from "./samples";
import type { Order, SalesLastWeek, SalesRange, SalesSummary, SalesTopItem } from "./types";

/**
 * The Sales page (DAN-94 onwards), live: everything here is worked out from
 * the orders the live channel keeps current, by the cloud's own rules
 * (`rules::summarize`), so a new order, a move and a payment show at once.
 */

/** How many of the newest orders the cloud's `orders` sends (its `ORDER_BOARD_LIMIT`). */
export const ORDER_BOARD_LIMIT = 200;

/** Takings include every order placed in the window, finished or not. A cancelled order was never sold. */
export function summarizeSales(orders: Order[], range: SalesRange, now: Date): SalesSummary {
  const picked = orders.filter((order) => order.status !== "cancelled" && inLondonRange(order.createdAt, range, now));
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
      // What the customer paid for it: the options chosen and the add-ons on the item included.
      current.totalPence += lineTotal(line);
      top.set(line.number, current);
    }
  }

  const inPerson = (status: "due" | "paid") =>
    picked.filter((order) => order.payment?.method === "at_shop" && order.payment.status === status).reduce((sum, order) => sum + order.totalPence, 0);

  const topItems = [...top.values()].sort((a, b) => b.qty - a.qty || b.totalPence - a.totalPence || a.number - b.number).slice(0, 5);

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
    // Paid in person, and still to pay (DAN-75; Paid only, DAN-91).
    paidInPersonPence: inPerson("paid"),
    toPayPence: inPerson("due"),
  };
}

/** The orders placed in the range, cancelled ones included. */
export function ordersInRange(orders: Order[], range: SalesRange, now: Date): Order[] {
  return orders.filter((order) => inLondonRange(order.createdAt, range, now));
}

/** The London days a range covers so far, first to today, as YYYY-MM-DD. */
export function rangeDays(range: SalesRange, now: Date): string[] {
  const today = dayKey(now);
  if (range === "today") return [today];
  return weekDays(now).filter((day) => day <= today);
}

/**
 * What the Sales page can show (DAN-211, text 58): today and this week, and
 * the day and the week that have just ended, for an owner who cashes up after
 * midnight. The page's own: the cloud is asked with `SalesRange` only.
 */
export const SALES_PERIODS = ["today", "yesterday", "week", "last_week"] as const;
export type SalesPeriod = (typeof SALES_PERIODS)[number];

/** The London day before this one, as YYYY-MM-DD. By the calendar, so a day of 23 or 25 hours is one day. */
function dayBefore(day: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() - 1);
  return at.toISOString().slice(0, 10);
}

/** The last second of a London day, whichever way the clocks stand that night. */
function endOfDay(day: string): Date {
  const late = new Date(`${day}T22:59:59Z`);
  return zonedParts(late).hour === 23 ? late : new Date(late.getTime() + 60 * 60_000);
}

/**
 * A period as a range and the moment it is seen from: today and this week
 * from now, yesterday and last week from their last second, where the same
 * rules give the whole day and the whole week, Monday to Sunday.
 */
export function periodWindow(period: SalesPeriod, now: Date): { range: SalesRange; at: Date; past: boolean } {
  if (period === "today") return { range: "today", at: now, past: false };
  if (period === "week") return { range: "week", at: now, past: false };
  if (period === "yesterday") return { range: "today", at: endOfDay(dayBefore(dayKey(now))), past: true };
  return { range: "week", at: endOfDay(dayBefore(weekStartKey(now))), past: true };
}

/**
 * The choice once the clock has moved on, so an open page stays on what it
 * showed: after midnight Today is Yesterday, and in the night to Monday This
 * week is Last week. `since` is when the choice was last right.
 */
export function periodAfter(period: SalesPeriod, since: Date, now: Date): SalesPeriod {
  if (period === "today" && dayKey(since) === dayBefore(dayKey(now))) return "yesterday";
  if (period === "week" && weekStartKey(since) === weekStartKey(endOfDay(dayBefore(weekStartKey(now))))) return "last_week";
  return period;
}

/** The figures of a period. A day or a week that has ended has no bar of now. */
export function periodSales(orders: Order[], period: SalesPeriod, now: Date, board: Board = DEFAULT_BOARD, tablesPayAtEnd = false): LiveSales {
  const { range, at, past } = periodWindow(period, now);
  const sales = liveSales(orders, range, at, board, tablesPayAtEnd);
  return past ? { ...sales, bars: sales.bars.map((bar) => ({ ...bar, current: false })) } : sales;
}

/** This Monday-start week in London, Monday to Sunday, as YYYY-MM-DD. */
export function weekDays(now: Date): string[] {
  const monday = new Date(`${weekStartKey(now)}T00:00:00Z`);
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(monday);
    day.setUTCDate(monday.getUTCDate() + index);
    return day.toISOString().slice(0, 10);
  });
}

/** A London day's place in its week: 0 Monday to 6 Sunday. */
export function dayIndex(day: string): number {
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/**
 * Whether the board's orders hold every order of the range: the cloud sends
 * its newest 200, so fewer than that is all of them, and an older one than
 * the range's first day among them means none of the range is missing. The
 * board also holds every older order that is still open, and an old one
 * that was finished while the page was open (DAN-211, text 67): those prove
 * nothing, so only the newest 200 by when they were placed are looked at. A
 * demo's sample orders are this tab's own and do not count.
 */
export function coversRange(boardOrders: Order[], range: SalesRange, now: Date): boolean {
  const real = boardOrders.filter((order) => !isSample(order.id));
  if (real.length < ORDER_BOARD_LIMIT) return true;
  const first = rangeDays(range, now)[0];
  const newest = [...real].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, ORDER_BOARD_LIMIT);
  return newest.some((order) => dayKey(new Date(order.createdAt)) < first);
}

/** A page of the order list, as `loadOrderHistory` answers it. */
type HistoryLoader = (filter: { day: string }, before?: string | null) => Promise<{ orders: Order[]; next: string | null }>;

/** Every order of the range from the order list, a day at a time, for a shop busier than the board's 200. */
export async function fetchRangeOrders(days: string[], load: HistoryLoader): Promise<Order[]> {
  const perDay = await Promise.all(
    days.map(async (day) => {
      const found: Order[] = [];
      let before: string | null = null;
      do {
        const page = await load({ day }, before);
        found.push(...page.orders);
        before = page.next;
      } while (before);
      return found;
    }),
  );
  return perDay.flat();
}

/** Orders fetched from the history, with the live copy of each winning: it is never older. */
export function mergeOrders(fetched: Order[], live: Order[]): Order[] {
  const byId = new Map<string, Order>();
  for (const order of fetched) byId.set(order.id, order);
  for (const order of live) byId.set(order.id, order);
  return [...byId.values()];
}

/**
 * Where an order stands, as the board shows it (DAN-118): New split into the
 * ones that wait to be paid and the rest, then Preparing, Ready and Completed,
 * and Cancelled, off the board. Where tables pay at the end, a table's order
 * does not wait in New (DAN-239).
 */
export const STATUS_SHARES = ["to_pay", "new", "preparing", "ready", "completed", "cancelled"] as const;
export type StatusShare = (typeof STATUS_SHARES)[number];

export function statusShareOf(order: Order, board: Board = DEFAULT_BOARD, tablesPayAtEnd = false): StatusShare {
  if (order.status === "cancelled") return "cancelled";
  if (waitsToPay(board, order, tablesPayAtEnd)) return "to_pay";
  return order.status;
}

/** How many orders stand at each share. */
export function statusCounts(orders: Order[], board: Board = DEFAULT_BOARD, tablesPayAtEnd = false): Record<StatusShare, number> {
  const counts = Object.fromEntries(STATUS_SHARES.map((share) => [share, 0])) as Record<StatusShare, number>;
  for (const order of orders) counts[statusShareOf(order, board, tablesPayAtEnd)] += 1;
  return counts;
}

/**
 * How the takings were paid: online (by card or any other way, DAN-244), by bank transfer, in person
 * (cash or the shop's own card machine, DAN-91), still to pay in person, or
 * with no payment recorded (a counter order from before DAN-75).
 */
export const PAYMENT_SHARES = ["card", "bank_transfer", "in_person", "to_pay", "none"] as const;
export type PaymentShare = (typeof PAYMENT_SHARES)[number];

export function paymentShareOf(order: Pick<Order, "payment">): PaymentShare {
  const payment = order.payment;
  if (!payment) return "none";
  if (payment.status === "due") return payment.method === "at_shop" ? "to_pay" : "none";
  if (payment.method === "card") return "card";
  if (payment.method === "bank_transfer") return "bank_transfer";
  return "in_person";
}

/** The takings in pence for each way of paying. Cancelled orders are not takings. */
export function paymentTotals(orders: Order[]): Record<PaymentShare, number> {
  const totals = Object.fromEntries(PAYMENT_SHARES.map((share) => [share, 0])) as Record<PaymentShare, number>;
  for (const order of orders) {
    if (order.status === "cancelled") continue;
    totals[paymentShareOf(order)] += order.totalPence;
  }
  return totals;
}

/**
 * Whole percentages that add up to 100 (largest remainder), so a legend
 * never reads 99% or 101%. All zero when there is nothing.
 */
export function percentages(values: number[]): number[] {
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0);
  if (total <= 0) return values.map(() => 0);
  const exact = values.map((value) => (Math.max(0, value) / total) * 100);
  const whole = exact.map(Math.floor);
  let left = 100 - whole.reduce((sum, value) => sum + value, 0);
  const byRemainder = exact.map((value, index) => ({ index, rest: value - whole[index] })).sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of byRemainder) {
    if (left <= 0) break;
    whole[index] += 1;
    left -= 1;
  }
  return whole;
}

/**
 * Where each slice of a ring chart starts and how long it is, along a ring
 * `round` long, with `gap` of paper between slices when there are two or
 * more. An empty slice has no length, at the place it would grow from.
 */
export function ringArcs(values: number[], round: number, gap: number): { start: number; length: number }[] {
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0);
  const between = values.filter((value) => value > 0).length > 1 ? gap : 0;
  const arcs: { start: number; length: number }[] = [];
  let at = 0;
  for (const value of values) {
    const share = total > 0 ? (Math.max(0, value) / total) * round : 0;
    arcs.push({ start: at + between / 2, length: Math.max(0, share - between) });
    at += share;
  }
  return arcs;
}

/** One bar of the takings chart: an hour of today, or a day of this week. */
export type TakingsBar = {
  /** The hour (0 to 23) for today, or the day as YYYY-MM-DD for the week. */
  key: string;
  pence: number;
  orders: number;
  /** This hour, or today. */
  current: boolean;
  /** A day of the week still to come. */
  ahead: boolean;
};

/** The fewest hours the chart shows, so a quiet morning is not one fat bar. */
export const MIN_HOURS = 8;

/**
 * Today's takings hour by hour, in London time: from the first order's hour
 * (or earlier, to show at least {@link MIN_HOURS}) to this hour.
 */
export function takingsByHour(orders: Order[], now: Date): TakingsBar[] {
  const today = dayKey(now);
  const hourNow = zonedParts(now).hour;
  const byHour = new Map<number, { pence: number; orders: number }>();
  for (const order of orders) {
    if (order.status === "cancelled") continue;
    const at = new Date(order.createdAt);
    if (dayKey(at) !== today) continue;
    const hour = zonedParts(at).hour;
    const entry = byHour.get(hour) ?? { pence: 0, orders: 0 };
    entry.pence += order.totalPence;
    entry.orders += 1;
    byHour.set(hour, entry);
  }
  const firstOrder = byHour.size ? Math.min(...byHour.keys()) : hourNow;
  const first = Math.max(0, Math.min(firstOrder, hourNow - (MIN_HOURS - 1)));
  // Just after midnight there are fewer hours behind than the chart shows: the ones to come fill it.
  const last = Math.min(23, Math.max(hourNow, first + MIN_HOURS - 1));
  const bars: TakingsBar[] = [];
  for (let hour = first; hour <= last; hour += 1) {
    const entry = byHour.get(hour);
    bars.push({ key: String(hour), pence: entry?.pence ?? 0, orders: entry?.orders ?? 0, current: hour === hourNow, ahead: hour > hourNow });
  }
  return bars;
}

/** This week's takings day by day, Monday to Sunday; the days to come are empty. */
export function takingsByDay(orders: Order[], now: Date): TakingsBar[] {
  const today = dayKey(now);
  const days = weekDays(now);
  const byDay = new Map<string, { pence: number; orders: number }>();
  for (const order of orders) {
    if (order.status === "cancelled") continue;
    const day = dayKey(new Date(order.createdAt));
    const entry = byDay.get(day) ?? { pence: 0, orders: 0 };
    entry.pence += order.totalPence;
    entry.orders += 1;
    byDay.set(day, entry);
  }
  return days.map((day) => ({
    key: day,
    pence: byDay.get(day)?.pence ?? 0,
    orders: byDay.get(day)?.orders ?? 0,
    current: day === today,
    ahead: day > today,
  }));
}

/** An hour of the shop's time: the London day (YYYY-MM-DD) and its hour (0 to 23), with what it took. */
export type BusiestHour = { day: string; hour: number; orders: number; pence: number };

/**
 * The hour with the most orders (DAN-224): the kitchen's busiest, whatever
 * they came to. With as many in two hours, the one that took more, then the
 * earlier. Cancelled orders are not counted. Null with none.
 */
export function busiestHour(orders: Order[]): BusiestHour | null {
  const hours = new Map<string, BusiestHour>();
  for (const order of orders) {
    if (order.status === "cancelled") continue;
    const at = new Date(order.createdAt);
    const day = dayKey(at);
    const { hour } = zonedParts(at);
    const key = `${day} ${String(hour).padStart(2, "0")}`;
    const entry = hours.get(key) ?? { day, hour, orders: 0, pence: 0 };
    entry.orders += 1;
    entry.pence += order.totalPence;
    hours.set(key, entry);
  }
  const [busiest] = [...hours].sort(([aKey, a], [bKey, b]) => b.orders - a.orders || b.pence - a.pence || aKey.localeCompare(bKey));
  return busiest?.[1] ?? null;
}

/** How the takings stand against last week's by this time of the day (DAN-224). */
export type AgainstLastWeek =
  | { kind: "up" | "down"; byPence: number; thenPence: number }
  | { kind: "same"; thenPence: number }
  /** Last week had no order by this time: a rise from nothing says nothing. */
  | { kind: "none_then" }
  /** The shop had taken no order at all by then: its first week. */
  | { kind: "first_week" };

export function againstLastWeek(totalPence: number, then: SalesLastWeek | null): AgainstLastWeek {
  if (then === null) return { kind: "first_week" };
  if (then.orderCount === 0) return { kind: "none_then" };
  const byPence = totalPence - then.totalPence;
  if (byPence === 0) return { kind: "same", thenPence: then.totalPence };
  return { kind: byPence > 0 ? "up" : "down", byPence: Math.abs(byPence), thenPence: then.totalPence };
}

/** What the Sales page shows for a range, from the orders in hand. */
export type LiveSales = {
  summary: SalesSummary;
  /** Today in London, 1 Monday to 7 Sunday: which day of last week to compare with. */
  weekday: number;
  busiest: BusiestHour | null;
  /** Every order placed in the range, cancelled ones included. */
  placed: number;
  status: Record<StatusShare, number>;
  payment: Record<PaymentShare, number>;
  bars: TakingsBar[];
};

export function liveSales(orders: Order[], range: SalesRange, now: Date, board: Board = DEFAULT_BOARD, tablesPayAtEnd = false): LiveSales {
  const placed = ordersInRange(orders, range, now);
  return {
    summary: summarizeSales(placed, range, now),
    weekday: dayIndex(dayKey(now)) + 1,
    busiest: busiestHour(placed),
    placed: placed.length,
    status: statusCounts(placed, board, tablesPayAtEnd),
    payment: paymentTotals(placed),
    bars: range === "today" ? takingsByHour(placed, now) : takingsByDay(placed, now),
  };
}
