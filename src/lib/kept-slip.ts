import type { Draft } from "./create-order";

/**
 * The order being made at the counter, kept on this device until it is
 * placed or emptied (DAN-211, text 25): a look at a new online order, or
 * "Back to orders", no longer loses it. What it was sent with (DAN-257) is
 * kept beside it, so an order whose answer was lost is not placed twice.
 *
 * Each table has a kept order of its own, and so has Create order without a
 * table. A kept order belongs to one shop: it never shows in another shop
 * that signs in on the same tablet. It is dropped after a day, as it holds a
 * customer's name and number.
 */
export type KeptSlip = {
  lines: Draft[];
  /** The bill add-ons ticked; null while nobody has touched them. */
  billTicked: string[] | null;
  kind: "collection" | "eat_in" | null;
  phone: string;
  name: string;
  table: string;
  notes: string;
  /** What each state of the slip was sent with: its mark and its key. */
  sent: [string, string][];
  at: number;
};

type Kept = Record<string, Record<string, KeptSlip>>;
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const KEPT_SLIPS_KEY = "dan.kept-slips.v1";
const A_DAY = 24 * 60 * 60 * 1000;

const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
const ids = (value: unknown) => (Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []);

/** A kept slip as it was written, or null when it is not one. */
function sound(value: unknown): KeptSlip | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.lines) || typeof raw.at !== "number") return null;
  const lines = raw.lines.flatMap((entry): Draft[] => {
    const line = entry as Partial<Draft> | null;
    if (!line || !Number.isInteger(line.number) || !Number.isInteger(line.qty) || (line.qty as number) < 1) return [];
    return [{ number: line.number as number, qty: Math.min(99, line.qty as number), options: ids(line.options), addons: ids(line.addons) }];
  });
  return {
    lines,
    billTicked: Array.isArray(raw.billTicked) ? ids(raw.billTicked) : null,
    kind: raw.kind === "collection" || raw.kind === "eat_in" ? raw.kind : null,
    phone: text(raw.phone, 40),
    name: text(raw.name, 120),
    table: text(raw.table, 10),
    notes: text(raw.notes, 400),
    sent: Array.isArray(raw.sent) ? raw.sent.filter((pair): pair is [string, string] => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === "string" && typeof pair[1] === "string") : [],
    at: raw.at,
  };
}

function readAll(store: Store): Kept {
  try {
    const parsed: unknown = JSON.parse(store.getItem(KEPT_SLIPS_KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Kept) : {};
  } catch {
    return {};
  }
}

/** Nothing on it worth keeping: no dish, no note, no name and no number. */
export function emptySlip(slip: Pick<KeptSlip, "lines" | "phone" | "name" | "notes">): boolean {
  return slip.lines.length === 0 && !slip.phone.trim() && !slip.name.trim() && !slip.notes.trim();
}

/** The order kept for this shop and this table ("" for Create order without one), if there is one from the last day. */
export function keptSlip(store: Store, shopId: string, table: string, now: number = Date.now()): KeptSlip | null {
  const slip = sound(readAll(store)[shopId]?.[table]);
  return slip && now - slip.at < A_DAY && !emptySlip(slip) ? slip : null;
}

/** Keeps the order as it stands; an emptied one is forgotten, and so is every shop's order older than a day. */
export function keepSlip(store: Store, shopId: string, table: string, slip: Omit<KeptSlip, "at">, now: number = Date.now()) {
  const all = readAll(store);
  const next: Kept = {};
  for (const [shop, tables] of Object.entries(all)) {
    for (const [name, kept] of Object.entries(tables ?? {})) {
      if (shop === shopId && name === table) continue;
      if (typeof kept?.at === "number" && now - kept.at < A_DAY) (next[shop] ??= {})[name] = kept;
    }
  }
  if (!emptySlip(slip)) (next[shopId] ??= {})[table] = { ...slip, at: now };
  try {
    if (Object.keys(next).length === 0) store.removeItem(KEPT_SLIPS_KEY);
    else store.setItem(KEPT_SLIPS_KEY, JSON.stringify(next));
  } catch {
    // A device that keeps nothing: the order lives in the page, as before.
  }
}
