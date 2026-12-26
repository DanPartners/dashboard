import type { MenuItem, MenuItemPatch } from "./types";

/** How many items are drafts: on the owner's menu, but not for sale. */
export function countDrafts(items: Pick<MenuItem, "draft">[]): number {
  return items.filter((item) => item.draft).length;
}

/**
 * The items that can be sold: drafts left out. The server refuses a draft
 * (`unknown_item`) for every order, the till's included, so New order never
 * offers one.
 */
export function sellable<T extends Pick<MenuItem, "draft">>(items: T[]): T[] {
  return items.some((item) => item.draft) ? items.filter((item) => !item.draft) : items;
}

/** The change that publishes a draft, or turns a published item back into a draft. */
export function publishPatch(item: Pick<MenuItem, "draft">): MenuItemPatch {
  return { draft: !item.draft };
}

/** The longest names and description the cloud takes for an item, and the words of its label (DAN-311), in letters. */
export const NAME_MAX = 120;
export const NAME_ZH_MAX = 60;
export const DESCRIPTION_MAX = 400;
export const LABEL_MAX = 2000;

const letters = (text: string) => Array.from(text.trim()).length;

/**
 * Whether an item's names are too long for the cloud (DAN-211, text 36). One
 * name alone is used for both languages and may be as long as an English
 * one; a Chinese name of its own has the shorter limit.
 */
export function nameTooLong(nameEn: string, nameZh: string): "en" | "zh" | null {
  const en = nameEn.trim();
  const zh = nameZh.trim();
  if (letters(en) > NAME_MAX) return "en";
  if (zh && letters(zh) > (en && en !== zh ? NAME_ZH_MAX : NAME_MAX)) return "zh";
  return null;
}

export const descriptionTooLong = (text: string) => letters(text) > DESCRIPTION_MAX;
export const labelTooLong = (text: string) => letters(text) > LABEL_MAX;

/** An item's number as typed: a whole number from 1 to 999, or null. */
export function itemNumber(text: string): number | null {
  const typed = text.normalize("NFKC").trim();
  if (!/^\d{1,3}$/.test(typed)) return null;
  const number = Number(typed);
  return number >= 1 ? number : null;
}

/** The notice's text from the copy with a `{count}` in it. */
export function withCount(copy: string, count: number): string {
  return copy.replace("{count}", String(count));
}
