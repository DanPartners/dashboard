/**
 * Two devices of one shop (DAN-211, text 35): a page sends only what was
 * changed on it, on top of the shop as the cloud has it now, so the last one
 * to save does not undo what another device has just changed.
 */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether two values of plain data (as JSON carries it) are the same. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((entry, index) => same(entry, b[index]));
  if (isRecord(a) && isRecord(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((key) => same(a[key], b[key]));
  }
  return false;
}

/** The fields of `now` that differ from `was`: what was changed on this page. */
export function changedFields<T extends object>(was: T, now: T): Partial<T> {
  const changed: Partial<T> = {};
  for (const key of Object.keys(now) as (keyof T)[]) {
    if (!same(was[key], now[key])) changed[key] = now[key];
  }
  return changed;
}

/**
 * `live` with this page's changes on top: a field keeps the live value unless
 * it differs between `was` (the page as it was opened) and `now` (as it is
 * saved). A set of fields inside another (the ways to pay of each way to
 * order) goes field by field; a list is one value.
 */
export function onTop<T extends object>(live: T, was: T, now: T): T {
  const result: Record<string, unknown> = { ...(live as Record<string, unknown>) };
  for (const key of Object.keys(now)) {
    const [before, after, current] = [(was as Record<string, unknown>)[key], (now as Record<string, unknown>)[key], (live as Record<string, unknown>)[key]];
    if (same(before, after)) continue;
    result[key] = isRecord(before) && isRecord(after) && isRecord(current) ? onTop(current, before, after) : after;
  }
  return result as T;
}

/**
 * A list of plain values (closed dates, allergens) by its entries: the live
 * list, with what this page added put in and what it took away left out, in
 * the live order with the new ones last.
 */
export function entriesOnTop<T>(live: readonly T[], was: readonly T[], now: readonly T[]): T[] {
  const has = (list: readonly T[], entry: T) => list.some((other) => same(other, entry));
  const added = now.filter((entry) => !has(was, entry));
  const removed = was.filter((entry) => !has(now, entry));
  return [...live.filter((entry) => !has(removed, entry)), ...added.filter((entry) => !has(live, entry))];
}

/**
 * A list of rows with an id (charges and discounts) by its rows: begins with
 * the live list and puts on top only the rows that were added, changed or
 * removed here. The order is this page's when it moved a row, the live one
 * otherwise, with rows another device added kept at the end.
 */
export function rowsOnTop<T extends { id: string }>(live: readonly T[], was: readonly T[], now: readonly T[]): T[] {
  const wasBy = new Map(was.map((row) => [row.id, row]));
  const nowBy = new Map(now.map((row) => [row.id, row]));
  const liveBy = new Map(live.map((row) => [row.id, row]));
  const removed = new Set(was.filter((row) => !nowBy.has(row.id)).map((row) => row.id));
  // A row as it stands after this page: its own change, else the live row.
  const row = (id: string): T | null => {
    const mine = nowBy.get(id);
    const before = wasBy.get(id);
    const current = liveBy.get(id);
    if (!mine) return removed.has(id) ? null : (current ?? null);
    if (!before) return mine;
    // Taken away on another device and not touched here: it stays away.
    if (!current) return same(before, mine) ? null : mine;
    return same(before, mine) ? current : onTop(current, before, mine);
  };
  const order = (list: readonly T[]) => list.map((entry) => entry.id);
  const stayed = (list: readonly T[]) => order(list).filter((id) => wasBy.has(id) && nowBy.has(id));
  const moved = !same(stayed(was), stayed(now));
  const ids = moved ? [...order(now), ...order(live).filter((id) => !nowBy.has(id))] : [...order(live), ...order(now).filter((id) => !liveBy.has(id))];
  return ids.map(row).filter((entry): entry is T => entry !== null);
}
