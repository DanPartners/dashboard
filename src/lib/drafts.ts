import type { MenuItem, MenuItemPatch } from "./types";

/** How many dishes are drafts: on the owner's menu, but not for sale. */
export function countDrafts(items: Pick<MenuItem, "draft">[]): number {
  return items.filter((item) => item.draft).length;
}

/**
 * The dishes that can be sold: drafts left out. The server refuses a draft
 * (`unknown_item`) for every order, the till's included, so staff are never
 * offered one.
 */
export function sellable<T extends Pick<MenuItem, "draft">>(items: T[]): T[] {
  return items.some((item) => item.draft) ? items.filter((item) => !item.draft) : items;
}

/** The change that publishes a draft, or turns a published dish back into a draft. */
export function publishPatch(item: Pick<MenuItem, "draft">): MenuItemPatch {
  return { draft: !item.draft };
}

/** The notice's text from the copy with a `{count}` in it. */
export function withCount(copy: string, count: number): string {
  return copy.replace("{count}", String(count));
}
