import type { CreateOrderInput } from "./types";

/**
 * One press, one order (DAN-257). Create order sends each slip with a key.
 * When the answer is lost on its way, nobody can tell whether the shop has
 * the order. Pressed again, the same slip goes with the same key, and the
 * cloud answers with the order that key has already placed, or places it now.
 *
 * A slip that has been changed is another order, with a key of its own; put
 * back as it was, it has its first key again. The keys last as long as the
 * slip: the page forgets them once it is placed or emptied, so that the next
 * customer with the same dishes is a new order.
 *
 * A key is as private as the order it opens: never in a log or an error.
 */
export type SentKeys = Map<string, string>;

/** A random key: 128 bits, as 32 hex digits. */
export function newSendKey(random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): string {
  return [...random(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** What makes a slip this order: everything it is sent with, whatever order its dishes and extras were tapped in. */
function slipMark(slip: CreateOrderInput): string {
  const sorted = (ids?: string[]) => (ids ? [...ids].sort() : null);
  const lines = slip.lines.map((line) => JSON.stringify([line.number, line.qty, sorted(line.options), sorted(line.addons)]));
  return JSON.stringify([
    slip.source,
    slip.fulfilment,
    slip.table ?? "",
    slip.customerName ?? "",
    slip.phone ?? "",
    slip.address ?? "",
    slip.notes ?? "",
    slip.pay ?? "",
    sorted(slip.addons),
    lines.sort(),
  ]);
}

/** The key to send this slip with: the one it was sent with before, or a new one, kept in `sent`. */
export function sendKeyFor(slip: CreateOrderInput, sent: SentKeys, make: () => string = newSendKey): string {
  const mark = slipMark(slip);
  const key = sent.get(mark) ?? make();
  sent.set(mark, key);
  return key;
}

/**
 * The key for anything else that is sent once, by what makes it this wish
 * (DAN-211, text 57: a table booking, a walk-in). The same details have the
 * same key, a changed detail another. The form keeps `sent` for as long as it
 * is open, and forgets it when the booking is made or the form closes.
 */
export function sendKeyForMark(mark: string, sent: SentKeys, make: () => string = newSendKey): string {
  const key = sent.get(mark) ?? make();
  sent.set(mark, key);
  return key;
}
