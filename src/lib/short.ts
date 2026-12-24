import type { Short } from "./errors";
import { primaryName } from "./format";
import { messageForError, type CopyKey } from "./i18n";
import type { Locale } from "./storage";
import type { MenuItem, ShortSet } from "./types";

/*
 * What an order is short of, and the sets that cannot be made for it
 * (DAN-261). The cloud decides, and says it in numbers: the item on the
 * order, the dish that is short and how many are left. The names and the
 * words are the page's, in the owner's language.
 */

/** Whether an item cannot be ordered now: sold out itself, or a set one of whose dishes is sold out or off the menu. `soldOut` alone stays the owner's own switch. */
export function offSale(item: Pick<MenuItem, "number" | "soldOut">, shortSets: ShortSet[] | undefined): boolean {
  return item.soldOut || (shortSets ?? []).some((set) => set.number === item.number);
}

/** What an item says in place of its price while it is off sale, where the shop makes an order; null while it can be ordered. */
export function soldOutWord(item: Pick<MenuItem, "number" | "soldOut">, shortSets: ShortSet[] | undefined): CopyKey | null {
  if (item.soldOut) return "menuSoldOut";
  return offSale(item, shortSets) ? "tillSetSoldOut" : null;
}

/** The sets on the menu that a dish is part of: none of them can be ordered while it is off the menu. */
export function setsWith(item: Pick<MenuItem, "number">, items: MenuItem[]): MenuItem[] {
  return items.filter((set) => set.kind === "set" && !set.draft && set.includes.some((part) => part.number === item.number));
}

/**
 * Why an order was refused, for the shop to put it right: which dish, and how
 * many are left. A refusal without numbers (a cloud from before them, or any
 * other reason) reads as it did. `items`: the whole menu, drafts too, since
 * the dish that is short may be one.
 */
export function refusalWords(error: unknown, items: MenuItem[], t: (key: CopyKey) => string, locale: Locale): string {
  const { code, message, short: numbers } = (error ?? {}) as { code?: string; message?: string; short?: Short };
  const named = (number: number) => {
    const item = items.find((entry) => entry.number === number);
    return item ? `${item.number} ${primaryName(item.nameEn, item.nameZh, locale)}` : null;
  };
  const wanted = numbers ? named(numbers.item) : null;
  const short = numbers ? named(numbers.short) : null;
  if (numbers && code === "sold_out" && numbers.left > 0 && short) return t("tillTooFew").replace("{count}", String(numbers.left)).replace("{name}", () => short);
  if (numbers && code === "sold_out" && numbers.left <= 0 && wanted) {
    if (numbers.item === numbers.short) return `${wanted} · ${t("tillSoldOut")}`;
    return short ? t("tillSetShort").replace("{set}", () => wanted).replace("{name}", () => short) : t("tillCannotMake").replace("{name}", () => wanted);
  }
  if (numbers && (code === "bad_item" || code === "unknown_item") && wanted) return t("tillCannotMake").replace("{name}", () => wanted);
  return messageForError(code, t, message);
}
