/**
 * The Menu page's tabs (RK, 21 Dec 2026, DAN-185): one tab for each category
 * over the items, and All first, which lists the whole menu under each
 * category's name.
 */
export const ALL_CATEGORIES = "all";

type Category = { id: string };
type Item = { number: number; categoryId: string };

/** The tab that is open: the chosen category while the menu still has it, else All. */
export function activeTab(categories: readonly Category[], chosen: string): string {
  return categories.some((category) => category.id === chosen) ? chosen : ALL_CATEGORIES;
}

/**
 * What the open tab lists. All: every category that has items, in the menu's
 * order. A category's own tab: that category, even with nothing in it yet,
 * so the page can say so. Items are in number order.
 */
export function menuSections<C extends Category, I extends Item>(categories: readonly C[], items: readonly I[], tab: string): { category: C; items: I[] }[] {
  const of = (category: C) => items.filter((item) => item.categoryId === category.id).sort((a, b) => a.number - b.number);
  if (tab === ALL_CATEGORIES) return categories.map((category) => ({ category, items: of(category) })).filter((section) => section.items.length > 0);
  return categories.filter((category) => category.id === tab).map((category) => ({ category, items: of(category) }));
}
