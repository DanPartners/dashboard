const LONDON = "Europe/London";

const gbp = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
});

/**
 * An order's number as the shop sees it, always at least four digits:
 * #0001, #0023, #9999, then #10000 (DAN-149). The cloud keeps the plain
 * number; only the screen pads it. 0 means not numbered yet: an order kept
 * from before DAN-94, when a shop server numbered it. The Dan cloud now
 * numbers every order as it is placed.
 */
export function orderLabel(number: number, waiting = "…"): string {
  return number > 0 ? `#${String(number).padStart(4, "0")}` : waiting;
}

type FulfilmentKey = "fulfilCollection" | "fulfilDelivery" | "fulfilEatIn" | "table" | "deliveryShop" | "deliveryUber";

/** "Collection", "Delivery · Uber Direct", or "Eat in · Table 3" for an order brought to a table. */
export function fulfilmentLabel(
  order: { fulfilment: string; table?: string | null; deliveryBy?: string | null },
  t: (key: FulfilmentKey) => string,
): string {
  if (order.fulfilment === "eat_in") return order.table ? `${t("fulfilEatIn")} · ${t("table")} ${order.table}` : t("fulfilEatIn");
  if (order.fulfilment === "delivery") {
    if (order.deliveryBy === "uber_direct") return `${t("fulfilDelivery")} · ${t("deliveryUber")}`;
    if (order.deliveryBy === "shop") return `${t("fulfilDelivery")} · ${t("deliveryShop")}`;
    return t("fulfilDelivery");
  }
  return t("fulfilCollection");
}

type PaymentKey = "paymentPaidCard" | "paymentPaidBankApp" | "paymentPaidOnline" | "paymentPaidBank" | "paymentDueShop" | "paymentCashOnDelivery" | "paidShort" | "paymentFree";

type PaidOrder = { payment?: { method: string; status: string; paidWith?: string | null; free?: boolean; onlineWay?: string | null } | null; fulfilment: string };

/**
 * Which way an order was paid online (DAN-244): by card, in the customer's
 * bank app, or another way, said only as online. An order from before the way
 * was kept was by card. Null for one not paid online.
 */
export function paidOnlineBy(payment: { method: string; onlineWay?: string | null } | null | undefined): "card" | "bank_app" | "online" | null {
  if (payment?.method !== "card") return null;
  if (!payment.onlineWay || payment.onlineWay === "card") return "card";
  return payment.onlineWay === "pay_by_bank" ? "bank_app" : "online";
}

const PAID_ONLINE_WORDS = { card: "paymentPaidCard", bank_app: "paymentPaidBankApp", online: "paymentPaidOnline" } as const;

/**
 * How an order is paid, in words alone: paid online, by which way, or by bank transfer, or
 * still to take at the shop or on delivery. For the order list, whose total
 * stands in the same row (DAN-190). A promo code that took the bill to £0
 * makes a free order (DAN-67).
 */
export function paymentWords(order: PaidOrder, t: (key: PaymentKey) => string): { text: string; paid: boolean } | null {
  if (!order.payment) return null;
  if (order.payment.free) return { text: t("paymentFree"), paid: true };
  if (order.payment.status === "paid") {
    // Paid in person is Paid, however it was paid; old orders marked cash or card machine too (DAN-91).
    const online = paidOnlineBy(order.payment);
    const key = online ? PAID_ONLINE_WORDS[online] : order.payment.method === "bank_transfer" ? "paymentPaidBank" : "paidShort";
    return { text: t(key), paid: true };
  }
  return { text: order.fulfilment === "delivery" ? t("paymentCashOnDelivery") : t("paymentDueShop"), paid: false };
}

/** The same with the amount still to take, as the printed ticket and the order's own page say it. */
export function paymentLabel(order: PaidOrder & { totalPence: number }, t: (key: PaymentKey) => string): { text: string; paid: boolean } | null {
  const words = paymentWords(order, t);
  return words && !words.paid ? { ...words, text: `${words.text} · ${formatPence(order.totalPence)}` } : words;
}

/**
 * A ticket's payment badge (RK, 21 Dec 2026, DAN-183): only To pay or Paid,
 * however it is paid. A free order has nothing to collect, so it is Paid.
 * The full words (by card, at the shop, the amount) are `paymentLabel`'s
 * and, without the amount, `paymentWords`'.
 */
export function paymentBadge(
  order: { payment?: { status: string; method?: string; paidWith?: string | null; free?: boolean } | null },
  t: (key: "toPay" | "paidShort") => string,
): { text: string; paid: boolean } | null {
  if (!order.payment) return null;
  const paid = order.payment.status === "paid";
  return { text: t(paid ? "paidShort" : "toPay"), paid };
}

export function formatPence(pence: number): string {
  return gbp.format(pence / 100);
}

/**
 * One format for each kind of figure (DAN-304). Each is made once and kept:
 * the pages write a figure through these and never by hand, so a count, a
 * share, a change, a day and an hour read the same wherever they stand.
 * They only write what they are given: no sum is worked out again here.
 */
const counts = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const shares = new Intl.NumberFormat("en-GB", { style: "percent", maximumFractionDigits: 0 });
const gbpChange = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", signDisplay: "exceptZero" });
const shareChange = new Intl.NumberFormat("en-GB", { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" });

/** The mark for a value that is not there, as the menu import's changes already have it. Nothing is never written as 0. */
export const NO_VALUE = "–";

/** A fall has a true minus, as wide as the plus of a rise; a hyphen is a third narrower. */
const trueMinus = (text: string) => text.replace(/-/g, "\u2212");

/** A count, its digits grouped: 1,234. */
export function formatCount(count: number): string {
  return counts.format(count);
}

/** A whole percentage as it was worked out (the rings' shares add up to 100): 57%. */
export function formatPercent(percent: number): string {
  return shares.format(percent / 100);
}

/** A change of money with its sign: +£1.50, \u2212£1.50, and £0.00 for none. */
export function formatChange(pence: number): string {
  return trueMinus(gbpChange.format(pence / 100));
}

/** A change as a share of what was before (0.08 is 8%): +8%, \u22123%, and 0% for one too small to show, never "-0%". */
export function formatPercentChange(ratio: number): string {
  return trueMinus(shareChange.format(Math.round(ratio * 100) / 100));
}

/** An hour of the shop's day, as its clock writes it: 09:00. */
export function formatHour(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

/**
 * A price as a person types it, in pence, or null where it cannot be read.
 * Full-width figures from a Chinese keyboard are ordinary ones, spaces and
 * the pound sign do not count, and a comma before the last one or two
 * figures is a point: 2,50 is £2.50, and 1,000 stays unreadable, never £1
 * (DAN-211, text 36). Up to £1,000.
 */
export function parsePoundsToPence(input: string): number | null {
  const cleaned = input
    .normalize("NFKC")
    .replace(/[\s£]/g, "")
    .replace(/^(\d+),(\d{1,2})$/, "$1.$2");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  const pence = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(pence) || pence > 100_000) return null;
  return pence;
}

export function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, "");
}

type Zoned = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: string;
};

/** The formatter of each time zone, kept: making one costs several times what using it does, and Sales reads the hour of every order. */
const zonedFormats = new Map<string, Intl.DateTimeFormat>();

function zonedFormat(timeZone: string): Intl.DateTimeFormat {
  const kept = zonedFormats.get(timeZone);
  if (kept) return kept;
  const made = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  });
  zonedFormats.set(timeZone, made);
  return made;
}

export function zonedParts(date: Date, timeZone = LONDON): Zoned {
  const fmt = zonedFormat(timeZone);
  const parts = Object.fromEntries(
    fmt.formatToParts(date).map((part) => [part.type, part.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    weekday: parts.weekday ?? "",
  };
}

export function dayKey(date: Date): string {
  const parts = zonedParts(date);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

/** Monday-start calendar week in Europe/London, as YYYY-MM-DD. */
export function weekStartKey(date: Date): string {
  const parts = zonedParts(date);
  const index = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday);
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  utc.setUTCDate(utc.getUTCDate() - Math.max(0, index));
  return utc.toISOString().slice(0, 10);
}

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: LONDON,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatClock(date: Date): string {
  return clock.format(date);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A day by London's calendar, the month as a word and the year only when it
 * is not this year (DAN-304): "22 Dec", "22 Dec 2025", "12月22日",
 * "2025年12月22日". The number and its month never part at a line's end.
 */
export function formatDay(date: Date, locale: string, now: Date): string {
  const { year, month, day } = zonedParts(date);
  const other = year !== zonedParts(now).year;
  if (locale === "zh-Hant") return `${other ? `${year}年` : ""}${month}月${day}日`;
  return `${day}\u00a0${MONTHS[month - 1]}${other ? `\u00a0${year}` : ""}`;
}

/**
 * Two days as one range, what they share said once (DAN-304): "21–27 Dec",
 * "12月21日至27日". Days of two months or two years are two dates joined in
 * words, since a dash stands only between two numbers.
 */
export function formatDayRange(from: Date, to: Date, locale: string, now: Date): string {
  const a = zonedParts(from);
  const b = zonedParts(to);
  const zh = locale === "zh-Hant";
  if (a.year !== b.year || a.month !== b.month) return `${formatDay(from, locale, now)}${zh ? "至" : " to "}${formatDay(to, locale, now)}`;
  if (a.day === b.day) return formatDay(to, locale, now);
  return zh ? `${formatDay(from, locale, now)}至${b.day}日` : `${a.day}–${formatDay(to, locale, now)}`;
}

export function formatStamp(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: LONDON,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

export function primaryName(nameEn: string, nameZh: string, locale: string) {
  return (locale === "zh-Hant" ? nameZh : nameEn) || nameEn || nameZh;
}

/** The name in the other language. Empty when there is only one name. */
export function secondaryName(nameEn: string, nameZh: string, locale: string) {
  if (nameEn === nameZh) return "";
  return locale === "zh-Hant" ? nameEn : nameZh;
}

export function inLondonRange(iso: string, range: "today" | "week", now: Date): boolean {
  const key = dayKey(new Date(iso));
  if (range === "today") return key === dayKey(now);
  return key >= weekStartKey(now) && key <= dayKey(now);
}

/** The day and the time, by London's day and clock: "22 Dec 14:16", "12月22日 14:16". */
export function dayAndClock(iso: string, locale: string): string {
  const at = new Date(iso);
  const parts = zonedParts(at);
  // Written out for Chinese: a browser's own short date there is 12/18.
  const day = locale === "zh-Hant" ? `${parts.month}月${parts.day}日` : new Intl.DateTimeFormat("en-GB", { timeZone: LONDON, day: "numeric", month: "short" }).format(at);
  return `${day} ${formatClock(at)}`;
}

/**
 * When an order was placed, on its ticket (RK, 20 Dec 2026, DAN-172): the time
 * alone for one placed today, and the day before it for an older one
 * ("18 Dec 20:14"), by London's day and clock.
 */
export function placedAt(iso: string, now: number, locale: string): string {
  const placed = new Date(iso);
  return dayKey(placed) === dayKey(new Date(now)) ? formatClock(placed) : dayAndClock(iso, locale);
}

/**
 * Why and when Dan closed the shop by itself (DAN-211, text 48): the time
 * alone for today, and the day before it otherwise, so an owner who comes
 * back on Saturday reads that the shop has been shut since Thursday.
 */
export function closedByDanWords(since: string | null, now: number, t: (key: "closedByDan" | "closedByDanOn") => string, locale: string): string {
  if (!since) return t("closedByDan").replace("{time}", "");
  const at = new Date(since);
  if (dayKey(at) === dayKey(new Date(now))) return t("closedByDan").replace("{time}", formatClock(at));
  return t("closedByDanOn").replace("{day}", formatDay(at, locale, new Date(now))).replace("{time}", formatClock(at));
}

/** How long ago, short: "just now", "4m", "2h", "1d" (or 分 / 小時 / 日). */
export function ago(iso: string, now: number, locale: string, justNow: string) {
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return justNow;
  if (mins < 60) return locale === "zh-Hant" ? `${mins} 分` : `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return locale === "zh-Hant" ? `${hours} 小時` : `${hours}h`;
  const days = Math.round(hours / 24);
  return locale === "zh-Hant" ? `${days} 日` : `${days}d`;
}
