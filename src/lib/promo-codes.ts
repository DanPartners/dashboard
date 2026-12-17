import { percentText } from "./addons";
import { DanError } from "./errors";
import { formatPence, parsePoundsToPence } from "./format";
import { graphql } from "./graphql-client";
import type { CopyKey } from "./i18n";
import { FULFILMENTS, type AmountKind, type Fulfilment } from "./types";

/**
 * Promo codes (RK, 10 Dec 2026, DAN-67), on Dan Pro. The owner makes them on
 * the Menu page, beside the charges and discounts; customers type one at
 * checkout on the ordering site. Codes live in Dan, not in Stripe.
 *
 * - % or £ off the food, after the shop's add-ons. Never off the delivery
 *   fee, never below £0. One code per order.
 * - An optional minimum spend, checked before the code and any delivery fee.
 * - Optional first and last days (London), a limit in all, and a limit for
 *   each customer, counted by phone number.
 * - Collection, delivery, eat in, or any of them. Checkout only: a manual New
 *   order takes no code.
 * - A code is paused, never deleted. Orders keep the code as it was sold.
 *
 * Not part of DanClient: the codes are the cloud's, like the kitchen.
 */

export const MIN_CODE = 3;
export const MAX_CODE = 20;
/** The cloud's largest amount off, minimum and order: £500. */
export const MAX_PROMO_PENCE = 50_000;
/** 100%, in hundredths of a percent. */
export const MAX_PROMO_PERCENT = 10_000;
/** The cloud's largest limit on uses. */
export const MAX_PROMO_LIMIT = 1_000_000;

/** Where a code is today, in London: live, or why not. */
export type PromoState = "live" | "scheduled" | "ended" | "paused" | "used_up";

export type PromoCode = {
  id: string;
  /** In capitals: A to Z and 0 to 9. */
  code: string;
  kind: AmountKind;
  /** Pence for a fixed amount, hundredths of a percent for a percentage (1000 is 10%). Always above 0. */
  value: number;
  /** The bill must come to at least this, before the code and any delivery fee. */
  minPence: number | null;
  /** `YYYY-MM-DD` in London. */
  startsOn: string | null;
  endsOn: string | null;
  maxUses: number | null;
  maxUsesPerCustomer: number | null;
  ways: Fulfilment[];
  paused: boolean;
  /** Orders that used it: on the board, or placed and waiting for their payment. */
  used: number;
  /** Uses left of the total limit; null for no limit. */
  usesLeft: number | null;
  state: PromoState;
  created: string;
};

export type PromoCodeInput = {
  id: string | null;
  code: string;
  kind: AmountKind;
  value: number;
  minPence: number | null;
  startsOn: string | null;
  endsOn: string | null;
  maxUses: number | null;
  maxUsesPerCustomer: number | null;
  ways: Fulfilment[];
};

/** One order that used a code, for the owner's list. */
export type PromoCodeUse = {
  orderId: string;
  number: number;
  at: string;
  /** What the code took off, in pence: 0 or below. */
  amountPence: number;
  /** What the customer paid, or is to pay. */
  totalPence: number;
  customerName: string;
  fulfilment: Fulfilment;
  cancelled: boolean;
};

type Cloud = { url: string; token: string };

const FIELDS = "id code kind value minPence startsOn endsOn maxUses maxUsesPerCustomer ways paused used usesLeft state created";

/** The shop's codes, newest first. Anyone signed in; kept on Basic, where checkout takes none. */
export async function getPromoCodes(cloud: Cloud): Promise<PromoCode[]> {
  return (await graphql<{ promoCodes: PromoCode[] }>(cloud.url, `query { promoCodes { ${FIELDS} } }`, {}, { token: cloud.token })).promoCodes;
}

/** Owner only, on Dan Pro. A new code, or a change to one (with `id`). */
export async function savePromoCode(cloud: Cloud, input: PromoCodeInput): Promise<PromoCode> {
  return (await graphql<{ savePromoCode: PromoCode }>(cloud.url, `mutation($i: PromoCodeInput!) { savePromoCode(input: $i) { ${FIELDS} } }`, { i: input }, { token: cloud.token })).savePromoCode;
}

/** Owner only, on Dan Pro. Orders already placed keep the code. */
export async function setPromoCodePaused(cloud: Cloud, id: string, paused: boolean): Promise<PromoCode> {
  return (
    await graphql<{ setPromoCodePaused: PromoCode }>(cloud.url, `mutation($id: String!, $p: Boolean!) { setPromoCodePaused(id: $id, paused: $p) { ${FIELDS} } }`, { id, p: paused }, { token: cloud.token })
  ).setPromoCodePaused;
}

/** Owner only. The orders that used a code, newest first, at most 200. One still waiting for its payment is not listed yet. */
export async function getPromoCodeOrders(cloud: Cloud, id: string): Promise<PromoCodeUse[]> {
  return (
    await graphql<{ promoCodeOrders: PromoCodeUse[] }>(
      cloud.url,
      "query($id: String!) { promoCodeOrders(id: $id) { orderId number at amountPence totalPence customerName fulfilment cancelled } }",
      { id },
      { token: cloud.token },
    )
  ).promoCodeOrders;
}

// ------------------------------------------------------------------ the owner's form

/** A code as the owner types it: amounts in pounds or percent, limits and days as text, empty for none. */
export type PromoForm = {
  id: string | null;
  code: string;
  kind: AmountKind;
  amount: string;
  minimum: string;
  startsOn: string;
  endsOn: string;
  maxUses: string;
  maxUsesPerCustomer: string;
  ways: Fulfilment[];
};

/** A code as the cloud keeps it: capitals, no spaces, 3 to 20 letters and numbers. Null when it is not one. */
export function canonicalCode(typed: string): string | null {
  const code = typed.replace(/\s+/g, "").toUpperCase();
  return new RegExp(`^[A-Z0-9]{${MIN_CODE},${MAX_CODE}}$`).test(code) ? code : null;
}

const pounds = (pence: number) => (pence / 100).toFixed(2);
const percent = (value: number) => String(Number((value / 100).toFixed(2)));

/** The form for a new code (the ways the shop takes orders), or for changing one. */
export function toForm(code: PromoCode | null, ways: Fulfilment[]): PromoForm {
  if (!code) return { id: null, code: "", kind: "percent", amount: "", minimum: "", startsOn: "", endsOn: "", maxUses: "", maxUsesPerCustomer: "", ways: ways.length ? ways : [...FULFILMENTS] };
  return {
    id: code.id,
    code: code.code,
    kind: code.kind,
    amount: code.kind === "fixed" ? pounds(code.value) : percent(code.value),
    minimum: code.minPence == null ? "" : pounds(code.minPence),
    startsOn: code.startsOn ?? "",
    endsOn: code.endsOn ?? "",
    maxUses: code.maxUses == null ? "" : String(code.maxUses),
    maxUsesPerCustomer: code.maxUsesPerCustomer == null ? "" : String(code.maxUsesPerCustomer),
    ways: code.ways,
  };
}

/** What the form's amount is in the cloud's units: pence, or hundredths of a percent. Null when it cannot be read. */
export function formValue(form: Pick<PromoForm, "kind" | "amount">): number | null {
  const typed = form.amount.trim().replace(/[£%]/g, "");
  if (form.kind === "fixed") return parsePoundsToPence(typed);
  return /^\d{1,3}(\.\d{1,2})?$/.test(typed) ? Math.round(Number(typed) * 100) : null;
}

/** The form as the cloud takes it, by the cloud's own rules; refused with the code the cloud would give. */
export function fromForm(form: PromoForm): PromoCodeInput {
  const code = canonicalCode(form.code);
  if (!code) throw new DanError("promo_code_format", `A code is ${MIN_CODE} to ${MAX_CODE} letters and numbers.`);
  const value = formValue(form);
  if (form.kind === "percent" && (value === null || value < 1 || value > MAX_PROMO_PERCENT)) throw new DanError("promo_percent", "A percentage off is above 0% and at most 100%.");
  if (form.kind === "fixed" && (value === null || value < 1 || value > MAX_PROMO_PENCE)) throw new DanError("promo_fixed", "An amount off is above £0 and at most £500.");
  let minPence: number | null = null;
  if (form.minimum.trim()) {
    minPence = parsePoundsToPence(form.minimum);
    if (minPence === null || minPence < 1 || minPence > MAX_PROMO_PENCE) throw new DanError("promo_minimum", "A minimum is above £0 and at most £500.");
  }
  const day = (text: string) => {
    const typed = text.trim();
    if (!typed) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(typed) || Number.isNaN(Date.parse(`${typed}T00:00:00Z`))) throw new DanError("invalid", "Give a day as YYYY-MM-DD.");
    return typed;
  };
  const startsOn = day(form.startsOn);
  const endsOn = day(form.endsOn);
  if (startsOn && endsOn && endsOn < startsOn) throw new DanError("promo_dates", "The last day is before the first.");
  const limit = (text: string) => {
    const typed = text.trim();
    if (!typed) return null;
    const count = /^\d+$/.test(typed) ? Number(typed) : NaN;
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_PROMO_LIMIT) throw new DanError("promo_limit", "A limit is 1 or more.");
    return count;
  };
  const ways = FULFILMENTS.filter((way) => form.ways.includes(way));
  if (ways.length === 0) throw new DanError("promo_ways", "Choose at least one way it can be used.");
  return {
    id: form.id,
    code,
    kind: form.kind,
    value: value as number,
    minPence,
    startsOn,
    endsOn,
    maxUses: limit(form.maxUses),
    maxUsesPerCustomer: limit(form.maxUsesPerCustomer),
    ways: [...ways],
  };
}

// ------------------------------------------------------------------ how a code is shown

/** "10%" or "£2.00": what the code takes off. */
export function offText(code: Pick<PromoCode, "kind" | "value">): string {
  return code.kind === "percent" ? percentText(code.value) : formatPence(code.value);
}

/** A day the cloud keeps (`YYYY-MM-DD`), as the owner reads it: "12 Dec 2026". */
export function dayText(day: string, locale: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale === "zh-Hant" ? "zh-HK" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

export const STATE_WORDS: Record<PromoState, CopyKey> = {
  live: "promoStateLive",
  scheduled: "promoStateScheduled",
  ended: "promoStateEnded",
  paused: "promoStatePaused",
  used_up: "promoStateUsedUp",
};

export const PROMO_WAY_WORDS: Record<Fulfilment, CopyKey> = { collection: "fulfilCollection", delivery: "fulfilDelivery", eat_in: "fulfilEatIn" };

/**
 * What a code asks of an order, in short phrases: its minimum, its days, its ways and its limits.
 * Its ways are named only when it leaves out a way the shop takes orders (all three when the shop takes none yet).
 */
export function codeTerms(code: PromoCode, t: (key: CopyKey) => string, locale: string, shopWays: Fulfilment[] = []): string[] {
  const offered = shopWays.length ? shopWays : FULFILMENTS;
  const terms: string[] = [];
  if (code.minPence != null) terms.push(t("promoTermMinimum").replace("{amount}", formatPence(code.minPence)));
  if (code.startsOn) terms.push(t("promoTermFrom").replace("{date}", dayText(code.startsOn, locale)));
  if (code.endsOn) terms.push(t("promoTermUntil").replace("{date}", dayText(code.endsOn, locale)));
  if (offered.some((way) => !code.ways.includes(way))) terms.push(code.ways.map((way) => t(PROMO_WAY_WORDS[way])).join(", "));
  if (code.maxUses != null) terms.push(t("promoTermMaxUses").replace("{n}", String(code.maxUses)));
  if (code.maxUsesPerCustomer != null) terms.push(t("promoTermPerCustomer").replace("{n}", String(code.maxUsesPerCustomer)));
  return terms;
}

/** How a code stands today: live, starting on a day, ended, paused or used up. */
export function stateText(code: Pick<PromoCode, "state" | "startsOn">, t: (key: CopyKey) => string, locale: string): string {
  if (code.state === "scheduled" && code.startsOn) return t("promoStateStarts").replace("{date}", dayText(code.startsOn, locale));
  return t(STATE_WORDS[code.state]);
}
