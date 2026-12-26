import { DanError, type Short } from "./errors";
import { asApplied, bill, lineFromMenu, offered, withAddons } from "./pricing";
import type { Addon, AppliedAddon, Category, CreateOrderInput, MenuItem, OrderLine } from "./types";

/** The sections of a new order on a phone, one a page (RK, 30 Nov 2026, DAN-77): the items, then the bill. */
export type OrderStep = "items" | "pay";

/**
 * The kinds of order a manual order can be, first the one it starts on. They
 * follow the kind of shop (RK, 6 Dec 2026, DAN-143; `eatsIn` in flows): Eat
 * in or Takeaway where customers eat in (DAN-78), Collection otherwise. No
 * delivery and no phone order from the dashboard.
 */
export function orderKinds(eatIn: boolean): ("collection" | "eat_in")[] {
  return eatIn ? ["eat_in", "collection"] : ["collection"];
}

/**
 * The items the menu picker shows. A search (part of a name in either
 * language, or an item number) looks through the whole menu; otherwise the
 * chosen category, or everything. In the menu's own order: by category,
 * then by number.
 */
export function dishesFor(items: MenuItem[], categories: Category[], categoryId: string | null, search: string): MenuItem[] {
  const order = new Map(categories.map((category, index) => [category.id, index]));
  const sorted = [...items].sort((a, b) => (order.get(a.categoryId) ?? 999) - (order.get(b.categoryId) ?? 999) || a.number - b.number);
  const text = search.trim().toLowerCase();
  if (text) {
    if (/^\d+$/.test(text)) {
      // The item with that number first, then numbers that start with it.
      return sorted.filter((item) => String(item.number).startsWith(text)).sort((a, b) => Number(String(b.number) === text) - Number(String(a.number) === text));
    }
    return sorted.filter((item) => item.nameEn.toLowerCase().includes(text) || item.nameZh.toLowerCase().includes(text));
  }
  return categoryId ? sorted.filter((item) => item.categoryId === categoryId) : sorted;
}

/** A line on the slip before it is sent: the item, how many, and the ids of the choices and add-ons taken for it. */
/** `itemId`: the dish's own id as it was when it was put on the slip (DAN-211, text 81). A number can be given to another dish meanwhile: the cloud then refuses the order with `menu_changed`, and nothing else is sold in its place. */
export type Draft = { number: number; qty: number; options: string[]; addons: string[]; itemId?: string };

/** What tells one line of the slip from another: the item, and how it is taken. */
export function draftKey(draft: Pick<Draft, "number" | "options" | "addons">): string {
  return `${draft.number}|${[...draft.options].sort().join(",")}|${[...draft.addons].sort().join(",")}`;
}

/** Puts a line on the slip: more of a line already there taken the same way, or a new line. */
export function mergeDraft(lines: Draft[], next: Draft): Draft[] {
  const key = draftKey(next);
  if (lines.some((line) => draftKey(line) === key)) {
    return lines.map((line) => (draftKey(line) === key ? { ...line, qty: Math.min(99, line.qty + next.qty) } : line));
  }
  return [...lines, next];
}

export type SlipRow = {
  key: string;
  draft: Draft;
  item: MenuItem | undefined;
  /** The line priced; null when it cannot be (the item has gone, or sold out since). */
  line: OrderLine | null;
  problem: { code: string | undefined; message: string; short?: Short } | null;
};

export type Slip = {
  rows: SlipRow[];
  /** The bill add-ons that apply, with what each comes to. */
  addons: AppliedAddon[];
  /** The ids of the bill add-ons ticked, required ones included. */
  billIds: string[];
  totalPence: number;
  /** The items and add-ons as `createOrder` takes them. */
  input: Pick<CreateOrderInput, "lines" | "addons">;
};

/**
 * The slip priced for the shop, by the cloud's own rule (./pricing.ts). Each
 * line is priced by itself, so one item that has sold out since does not
 * blank the bill. `billTicked` null: the bill add-ons ticked by default.
 *
 * A shop with no options and no add-ons sends plain lines (an item and how
 * many), as the cloud has always understood. Otherwise each line says exactly
 * what was chosen, so the cloud never has to guess.
 */
export function priceSlip(drafts: Draft[], billTicked: string[] | null, menu: MenuItem[], all: Addon[]): Slip {
  const billAddons = offered(all, "bill", "local");
  const rows: SlipRow[] = drafts.map((draft) => {
    const item = menu.find((entry) => entry.number === draft.number);
    try {
      const fresh = lineFromMenu(draft.number, draft.qty, draft.options, menu);
      // The extras this item has: its own, and its category's.
      const onDish = (item ? offered(all, item, "local") : []).filter((addon) => addon.required || draft.addons.includes(addon.id));
      return { key: draftKey(draft), draft, item, line: withAddons(fresh, onDish.map(asApplied)), problem: null };
    } catch (error) {
      return { key: draftKey(draft), draft, item, line: null, problem: { code: error instanceof DanError ? error.code : undefined, message: error instanceof Error ? error.message : "", short: error instanceof DanError ? error.short : undefined } };
    }
  });
  const onBill = billAddons.filter((addon) => addon.required || (billTicked ? billTicked.includes(addon.id) : addon.auto));
  const priced = bill(
    rows.flatMap((row) => (row.line ? [row.line] : [])),
    onBill.map(asApplied),
  );
  const explicit = all.length > 0 || menu.some((item) => (item.options?.length ?? 0) > 0);
  return {
    rows,
    addons: priced.addons,
    billIds: onBill.map((addon) => addon.id),
    totalPence: priced.totalPence,
    input: explicit
      ? {
          lines: rows.map(({ draft, line }) => ({
            number: draft.number,
            ...(draft.itemId ? { itemId: draft.itemId } : {}),
            qty: draft.qty,
            options: line?.options?.map((option) => option.choiceId) ?? draft.options,
            addons: line?.addons?.map((addon) => addon.id) ?? draft.addons,
          })),
          addons: onBill.map((addon) => addon.id),
        }
      : { lines: drafts.map((draft) => ({ number: draft.number, ...(draft.itemId ? { itemId: draft.itemId } : {}), qty: draft.qty })) },
  };
}
