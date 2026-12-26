import { DanError } from "./errors";
import { parsePoundsToPence } from "./format";

/**
 * How a shop takes orders and payment, set by the owner. The Dan cloud
 * holds it and refuses what is off; this mirrors its checks for the demo and
 * so the screen can say what is wrong before saving.
 */
/** What one way of ordering takes as payment (DAN-63). */
export type WayPayments = {
  /** Paid in person after the order is sent: at the counter or table, on collection, or cash to the shop's driver. */
  inPerson: boolean;
  /** Paid by card online before the shop sees the order. */
  card: boolean;
  /** Paid by bank transfer: held until the shop sees it arrive. */
  bankTransfer: boolean;
};

/** The ways a customer orders, each with its own payments. Delivery covers the shop's driver and Uber Direct. */
export const WAYS = ["table", "collection", "delivery"] as const;
export type Way = (typeof WAYS)[number];
export type PaymentsByWay = Record<Way, WayPayments>;
export const PAY_KINDS = ["inPerson", "card", "bankTransfer"] as const;
export type PayKind = (typeof PAY_KINDS)[number];

export type OrderingSettings = {
  till: boolean;
  table: boolean;
  collection: boolean;
  delivery: boolean;
  uberDirect: boolean;
  payInPerson: boolean;
  stripe: boolean;
  bankTransfer: boolean;
  /** The shop's own delivery fee and minimum order, in pence. */
  deliveryFeePence: number | null;
  deliveryMinimumPence: number | null;
  /** How far the shop delivers, in its own words, one for each language (DAN-211, text 33). Left out: the cloud keeps what is saved. Empty: none. */
  deliveryAreaEn?: string | null;
  deliveryAreaZh?: string | null;
  /**
   * The payments of each way of ordering (DAN-63). The three switches above
   * follow it: each says whether any way that is on takes that payment. A
   * shop server from before sends none: every way takes what the switches say.
   */
  payments?: PaymentsByWay | null;
};

export type BankDetails = {
  accountName: string;
  /** Six digits, without dashes. */
  sortCode: string;
  accountNumber: string;
  referencePrefix: string;
};

/**
 * Whether the shop is open: taking online and table orders (DAN-88). The
 * owner opens and closes it; the cloud closes it by itself when no dashboard
 * has been open for five minutes (`no_dashboard`).
 */
export type Opening = {
  open: boolean;
  reason: "owner" | "no_dashboard";
  /** When it last opened or closed (ISO); null when nothing was ever saved. */
  since: string | null;
  /** The limits reached now (DAN-265): customers are being turned away by each. None from a cloud from before them. */
  full?: Full[] | null;
};

/**
 * A limit of orders that wait (DAN-265): paid orders in New, orders to pay at
 * the counter in New, orders from tables in New, card payments not finished,
 * and bank transfers not ticked off. The number is the cloud's.
 */
export const FULL_KINDS = ["PAID", "COUNTER", "TABLE", "CARD", "TRANSFER"] as const;
export type FullKind = (typeof FULL_KINDS)[number];
export type Full = { kind: FullKind; limit: number };

/** The limits reached now, each once, in the order they are said. A kind this dashboard does not know is left out. */
export function fullNow(opening: Opening | null | undefined): Full[] {
  const sent = Array.isArray(opening?.full) ? opening.full : [];
  return FULL_KINDS.flatMap((kind) => {
    const found = sent.find((entry) => entry?.kind === kind && Number.isFinite(entry.limit));
    return found ? [{ kind, limit: found.limit }] : [];
  });
}

/**
 * The kinds of shop (RK, 6 Dec 2026, DAN-143; the stall, RK, 16 and 17 Dec
 * 2026; e-commerce as `retail`, 19 Dec 2026), as the Dan cloud names them. What each means
 * is in `flows`.
 */
export const SHOP_TYPES = ["stall", "retail", "takeaway", "cafe", "restaurant"] as const;
export type ShopType = (typeof SHOP_TYPES)[number];

export function isShopType(value: unknown): value is ShopType {
  return typeof value === "string" && (SHOP_TYPES as readonly string[]).includes(value);
}

/**
 * The ways a customer can order by while the shop is open (DAN-220): switched
 * on, and with a payment that works now. The cloud says it, by the rule the
 * ordering site goes by, so the owner is never told that customers can order
 * when they cannot.
 */
export type WaysReady = Record<Way, boolean> & {
  /** Customers can pay by card. */
  cards: boolean;
  /** The shop sells food and has no phone number: closed, it cannot be opened until it has one (DAN-273). Missing from an older cloud. */
  phoneNeeded?: boolean;
  /** The owner has not said yet who runs the shop (DAN-312). Missing from an older cloud. */
  businessNeeded?: boolean;
  /**
   * Where the shop's card payments stand with Stripe (DAN-271): never connected, not finished yet, ready, or stopped after
   * they had worked. Null or missing (an older cloud, Square, a moment the cloud does not know): nothing is said.
   */
  cardsState?: "never" | "unfinished" | "ready" | "stopped" | null;
  /** Cards work and Stripe holds the payouts (DAN-271). Null or missing: nothing is said. */
  payoutsHeld?: boolean | null;
};

export type OrderingSetup = {
  settings: OrderingSettings;
  bank: BankDetails | null;
  /** Uber Direct can be switched on (its account is connected). */
  uberReady: boolean;
  /** Open or closed. Null: a cloud from before open and closed, which is always open. */
  opening?: Opening | null;
  /**
   * Customers see the estimated wait on their order's page (DAN-58). Off
   * until the owner turns it on. Undefined: a cloud from before, which has no
   * such switch.
   */
  showWait?: boolean;
  /**
   * A table that pays at the counter pays at the end, so the board offers to
   * accept its order first (DAN-239). False: it pays before the shop starts.
   * On until the owner changes it. Undefined: a cloud from before the choice,
   * where every order to pay at the counter was paid first.
   */
  tablePaysAtEnd?: boolean;
  /**
   * The kind of shop (DAN-143). Null: the owner has not picked yet.
   * Undefined: a cloud from before the kind. Either way `kindOf` counts it
   * by what the shop offers.
   */
  shopType?: ShopType | null;
  /** Undefined: a cloud from before it, so nothing is said about whether customers can order. */
  waysReady?: WaysReady;
};

/** A new shop and the Golden Dragon demo: what v0.1 has always offered. */
/** A new shop: collection (DAN-89). A shop offers table service or collection, never both. */
export const DEFAULT_ORDERING: OrderingSettings = {
  till: true,
  table: false,
  collection: true,
  delivery: false,
  uberDirect: false,
  payInPerson: true,
  stripe: true,
  bankTransfer: false,
  deliveryFeePence: null,
  deliveryMinimumPence: null,
};

export const DEFAULT_SETUP: OrderingSetup = { settings: DEFAULT_ORDERING, bank: null, uberReady: false };

export const MAX_DELIVERY_PENCE = 10_000;

export const ORDER_METHODS = ["till", "table", "collection", "delivery", "uberDirect"] as const;
export const PAYMENT_METHODS = ["payInPerson", "stripe", "bankTransfer"] as const;

export function online(settings: OrderingSettings): boolean {
  return settings.table || settings.collection || settings.delivery || settings.uberDirect;
}

/** Whether a way of ordering is switched on. Delivery is the shop's driver or Uber Direct. */
export function wayOn(settings: OrderingSettings, way: Way): boolean {
  return way === "delivery" ? settings.delivery || settings.uberDirect : settings[way];
}

export function takesAny(way: WayPayments): boolean {
  return way.inPerson || way.card || way.bankTransfer;
}

/** The payments of each way: as saved, or what the shop-wide switches say for every way (settings from before DAN-63). */
export function byWay(settings: OrderingSettings): PaymentsByWay {
  const all: WayPayments = { inPerson: settings.payInPerson, card: settings.stripe, bankTransfer: settings.bankTransfer };
  const ways = settings.payments ?? { table: { ...all }, collection: { ...all }, delivery: { ...all } };
  // A delivery is paid online: cash on delivery is off (RK, 3 Dec 2026, DAN-118), as the cloud reads it.
  return { ...ways, delivery: { ...ways.delivery, inPerson: false } };
}

/**
 * The settings with their two halves agreeing, as the cloud keeps them:
 * `payments` always there, and the shop-wide switches saying whether any way
 * that is on takes each payment. With no online way on, the switches stay.
 */
export function normalised(settings: OrderingSettings): OrderingSettings {
  const payments = byWay(settings);
  const on = WAYS.filter((way) => wayOn(settings, way)).map((way) => payments[way]);
  if (on.length === 0) return { ...settings, payments };
  return {
    ...settings,
    payments,
    payInPerson: on.some((way) => way.inPerson),
    stripe: on.some((way) => way.card),
    bankTransfer: on.some((way) => way.bankTransfer),
  };
}

/**
 * What of a way's payments customers can use now: card needs card payments
 * connected, bank transfer the shop's bank details. A way with none of its
 * payments usable is not offered to customers until one is.
 */
export function usableNow(way: WayPayments, cardReady: boolean, bankReady: boolean): WayPayments {
  return { inPerson: way.inPerson, card: way.card && cardReady, bankTransfer: way.bankTransfer && bankReady };
}

/** Tidies and checks bank details, or says what is wrong (the server's codes). */
export function checkedBank(bank: BankDetails): BankDetails {
  const digits = (value: string) => value.replace(/[\s-]/g, "");
  const accountName = bank.accountName.trim().split(/\s+/).join(" ");
  if (!accountName || [...accountName].length > 70) throw new DanError("bank_name", "Enter the name on the bank account, up to 70 characters.");
  const sortCode = digits(bank.sortCode);
  if (!/^\d{6}$/.test(sortCode)) throw new DanError("bank_sort_code", "A sort code is six digits, such as 12-34-56.");
  const accountNumber = digits(bank.accountNumber);
  if (!/^\d{8}$/.test(accountNumber)) throw new DanError("bank_account_number", "A UK account number is eight digits.");
  const referencePrefix = bank.referencePrefix.trim().toUpperCase();
  if (!/^[A-Z0-9]{0,6}$/.test(referencePrefix)) {
    throw new DanError("bank_reference_prefix", "The reference prefix is up to six letters or numbers, such as GD.");
  }
  return { accountName, sortCode, accountNumber, referencePrefix };
}

export function bankIsEmpty(bank: BankDetails | null): boolean {
  return !bank || (!bank.accountName.trim() && !bank.sortCode.trim() && !bank.accountNumber.trim());
}

/** Bank details with nothing in them: what a shop without a bank account saves. */
export const EMPTY_BANK: BankDetails = { accountName: "", sortCode: "", accountNumber: "", referencePrefix: "" };

/**
 * The bank details a save goes by (DAN-211, text 46): what is typed counts
 * only while the boxes are on the page. When they are not, a half-filled box
 * is not checked, and the details the shop had saved stand as they were.
 */
export function bankOnPage(shown: boolean, typed: BankDetails, saved: BankDetails | null): BankDetails {
  return shown ? typed : (saved ?? EMPTY_BANK);
}

/** Pence as pounds for a field ("2.50"); empty when not set. */
export function poundsText(pence: number | null): string {
  return pence === null ? "" : (pence / 100).toFixed(2);
}

/**
 * What the Ordering screen and the guided setup both save: the switches with
 * the delivery fee and minimum typed as pounds, and the bank details tidied,
 * all checked as the server checks them (throws the server's codes). The
 * bank is null while empty.
 */
export function composeOrdering(
  settings: OrderingSettings,
  feeText: string,
  minimumText: string,
  bank: BankDetails,
  uberReady: boolean,
): { settings: OrderingSettings; bank: BankDetails | null } {
  // A box that is filled in but cannot be read, or is above £100, is said so: it is not an empty box (DAN-211, text 36).
  const money = (text: string) => {
    if (text.trim() === "") return null;
    const pence = parsePoundsToPence(text);
    if (pence === null || pence > MAX_DELIVERY_PENCE) throw new DanError("delivery_unreadable", "Write the delivery fee and the minimum order like 2.50, from £0 to £100.");
    return pence;
  };
  // Uber Direct is parked (DAN-89): never switched on from here.
  const next: OrderingSettings = normalised({ ...settings, uberDirect: false, deliveryFeePence: money(feeText), deliveryMinimumPence: money(minimumText) });
  const checked = bankIsEmpty(bank) ? null : checkedBank(bank);
  checkOrdering(next, checked, uberReady);
  return { settings: next, bank: checked };
}

/** How long the shop's words on how far it delivers may be. */
export const MAX_DELIVERY_AREA = 60;

/** The server's checks on a whole set of settings, with its codes. */
export function checkOrdering(settings: OrderingSettings, bank: BankDetails | null, uberReady: boolean) {
  // Collection, table service and delivery are switches of their own, on alone or together (RK, 6 Dec 2026, DAN-143,
  // in place of one of table service or collection, DAN-89). One of them stays on: the till alone is not enough.
  if (!online(settings)) throw new DanError("no_order_method", "Keep at least one way to order switched on: collection, delivery or table service.");
  // Each way a customer orders takes at least one payment (DAN-63).
  const payments = byWay(settings);
  const names: Record<Way, string> = { table: "table orders", collection: "collection", delivery: "delivery" };
  for (const way of WAYS) {
    if (wayOn(settings, way) && !takesAny(payments[way])) throw new DanError("no_payment_method", `Choose at least one way to pay for ${names[way]}.`);
  }
  // The cloud's limit, by letters (DAN-211, text 33).
  for (const area of [settings.deliveryAreaEn, settings.deliveryAreaZh]) {
    if (area && [...area.trim()].length > MAX_DELIVERY_AREA) throw new DanError("delivery_area_too_long", "How far you deliver is 60 letters at most.");
  }
  for (const pence of [settings.deliveryFeePence, settings.deliveryMinimumPence]) {
    if (pence !== null && (pence < 0 || pence > MAX_DELIVERY_PENCE || !Number.isInteger(pence))) {
      throw new DanError("invalid", "The delivery fee and minimum order are from £0 to £100.");
    }
  }
  if (settings.delivery && (settings.deliveryFeePence === null || settings.deliveryMinimumPence === null)) {
    throw new DanError("delivery_needs_fee", "Set the delivery fee and the minimum order (either may be £0) before switching delivery on.");
  }
  if (settings.uberDirect && !uberReady) {
    throw new DanError("uber_not_set_up", "Connect the shop's Uber Direct account before switching Uber Direct on.");
  }
  if (settings.bankTransfer && bankIsEmpty(bank)) {
    throw new DanError("bank_details_needed", "Enter the shop's bank details before switching bank transfer on.");
  }
}

/** Reads a saved setup leniently: anything missing is the default. */
export function normalizeSetup(value: unknown): OrderingSetup {
  if (!value || typeof value !== "object") return DEFAULT_SETUP;
  const record = value as Partial<OrderingSetup>;
  const raw = (record.settings ?? {}) as Partial<OrderingSettings>;
  const flag = (key: keyof OrderingSettings) => (typeof raw[key] === "boolean" ? (raw[key] as boolean) : (DEFAULT_ORDERING[key] as boolean));
  const pence = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_DELIVERY_PENCE ? v : null);
  const pay = (way: unknown): WayPayments | null => {
    if (!way || typeof way !== "object") return null;
    const found = way as Partial<WayPayments>;
    return { inPerson: found.inPerson === true, card: found.card === true, bankTransfer: found.bankTransfer === true };
  };
  const saved = raw.payments && typeof raw.payments === "object" ? raw.payments : null;
  const [table, collection, delivery] = [pay(saved?.table), pay(saved?.collection), pay(saved?.delivery)];
  const settings: OrderingSettings = normalised({
    // Kept only when whole; otherwise every way takes what the switches say.
    payments: table && collection && delivery ? { table, collection, delivery } : null,
    // New order is always there (DAN-91): a till switched off before reads as on.
    till: true,
    // Saved before a shop offered one way of service (DAN-89): both on reads as collection, as the cloud reads it.
    table: flag("table") && !flag("collection"),
    collection: flag("collection"),
    delivery: flag("delivery"),
    uberDirect: false,
    payInPerson: flag("payInPerson"),
    stripe: flag("stripe"),
    bankTransfer: flag("bankTransfer"),
    deliveryFeePence: pence(raw.deliveryFeePence),
    deliveryMinimumPence: pence(raw.deliveryMinimumPence),
    ...(typeof raw.deliveryAreaEn === "string" ? { deliveryAreaEn: raw.deliveryAreaEn } : {}),
    ...(typeof raw.deliveryAreaZh === "string" ? { deliveryAreaZh: raw.deliveryAreaZh } : {}),
  });
  let bank: BankDetails | null = null;
  try {
    bank = record.bank ? checkedBank(record.bank as BankDetails) : null;
  } catch {
    bank = null;
  }
  // A saved set that no longer passes falls back to the defaults, never to nothing.
  try {
    checkOrdering(settings, bank, false);
    return { settings, bank, uberReady: false };
  } catch {
    return { ...DEFAULT_SETUP, bank };
  }
}

export function sortCodeDisplay(sortCode: string): string {
  return /^\d{6}$/.test(sortCode) ? `${sortCode.slice(0, 2)}-${sortCode.slice(2, 4)}-${sortCode.slice(4)}` : sortCode;
}
