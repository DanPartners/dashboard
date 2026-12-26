import { describe, expect, it } from "vitest";
import { dishesFor, mergeDraft, priceSlip } from "./create-order";
import type { Category, MenuItem } from "./types";

const categories: Category[] = [
  { id: "starters", nameEn: "Starters", nameZh: "小食", sort: 0 },
  { id: "rice", nameEn: "Rice", nameZh: "飯", sort: 1 },
];
const dish = (number: number, categoryId: string, nameEn: string, nameZh = nameEn): MenuItem => ({
  id: `item-${number}`,
  number,
  categoryId,
  nameEn,
  nameZh,
  descriptionEn: "",
  pricePence: 100,
  allergens: [],
  soldOut: false,
  draft: false,
  kind: "item",
  includes: [],
});
const items = [dish(81, "rice", "Egg fried rice", "蛋炒飯"), dish(8, "starters", "Prawn toast", "蝦多士"), dish(1, "starters", "Spring rolls", "春卷"), dish(80, "rice", "Boiled rice", "白飯")];
const numbers = (list: MenuItem[]) => list.map((item) => item.number);

describe("the menu picker", () => {
  it("shows the menu in its own order: by category, then by number", () => {
    expect(numbers(dishesFor(items, categories, null, ""))).toEqual([1, 8, 80, 81]);
    expect(numbers(dishesFor(items, categories, "rice", ""))).toEqual([80, 81]);
  });

  it("searches the whole menu by name in either language, or by number", () => {
    expect(numbers(dishesFor(items, categories, "starters", "RICE"))).toEqual([80, 81]);
    expect(numbers(dishesFor(items, categories, null, "春"))).toEqual([1]);
    // The dish with exactly that number first, then numbers that start with it.
    expect(numbers(dishesFor(items, categories, null, "8"))).toEqual([8, 80, 81]);
    expect(numbers(dishesFor(items, categories, null, "81"))).toEqual([81]);
    expect(dishesFor(items, categories, null, "pizza")).toEqual([]);
  });
});

describe("a line of the slip carries the dish's own id (DAN-211, text 81)", () => {
  it("sends the id that was on the slip beside the number, also after the number went to another dish", () => {
    const slip = mergeDraft([], { number: 81, itemId: "item-81", qty: 1, options: [], addons: [] });
    const swapped = items.map((item) => (item.number === 81 ? { ...item, id: "prawns", nameEn: "King prawns" } : item));
    expect(priceSlip(slip, null, swapped, []).input.lines).toEqual([{ number: 81, itemId: "item-81", qty: 1 }]);
    // More of the same line keeps the id it was put on with.
    expect(mergeDraft(slip, { number: 81, itemId: "prawns", qty: 1, options: [], addons: [] })).toEqual([{ number: 81, itemId: "item-81", qty: 2, options: [], addons: [] }]);
  });

  it("sends a line from before by its number alone", () => {
    expect(priceSlip([{ number: 80, qty: 2, options: [], addons: [] }], null, items, []).input.lines).toEqual([{ number: 80, qty: 2 }]);
  });
});
