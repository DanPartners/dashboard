import type { MenuItem } from "./types";

/**
 * Stock counts (DAN-138, Dan Pro). The cloud keeps the count and decides:
 * these only say what is left, so New order does not offer more than that.
 */

/**
 * How many of an item are left to sell, or null when it is not counted. A
 * shop on Basic counts nothing (`counting` false): a count set earlier is
 * kept but not used. Below 0 (a late payment) is shown as 0.
 */
export function leftOf(item: Pick<MenuItem, "remaining">, counting: boolean): number | null {
  if (!counting || item.remaining === null || item.remaining === undefined) return null;
  return Math.max(0, item.remaining);
}

/** How many of each item the lines take, by item number: a set meal's dishes too, as the cloud counts them. */
export function takenBy(lines: { number: number; qty: number }[], items: MenuItem[]): Map<number, number> {
  const taken = new Map<number, number>();
  const add = (number: number, qty: number) => taken.set(number, (taken.get(number) ?? 0) + qty);
  for (const line of lines) {
    add(line.number, line.qty);
    const item = items.find((entry) => entry.number === line.number);
    for (const part of item?.includes ?? []) add(part.number, part.qty * line.qty);
  }
  return taken;
}

/**
 * The first counted item the lines would take more of than is left, and how
 * many are left of it. Null when every count covers them.
 */
export function shortOf(
  lines: { number: number; qty: number }[],
  items: MenuItem[],
  counting: boolean,
): { item: MenuItem; left: number } | null {
  if (!counting) return null;
  for (const [number, qty] of takenBy(lines, items)) {
    const item = items.find((entry) => entry.number === number);
    const left = item ? leftOf(item, counting) : null;
    if (item && left !== null && qty > left) return { item, left };
  }
  return null;
}

/** What the owner typed as how many are left: a whole number from 0 to 9999, null for empty, or undefined when it is neither. */
export function readRemaining(typed: string): number | null | undefined {
  const text = typed.trim();
  if (text === "") return null;
  if (!/^\d{1,4}$/.test(text)) return undefined;
  return Number(text);
}
