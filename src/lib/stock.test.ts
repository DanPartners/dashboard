import { describe, expect, it } from "vitest";
import { copyFor, messageForError } from "./i18n";
import { leftOf, readRemaining, shortOf, takenBy } from "./stock";
import type { MenuItem } from "./types";

const dish = (number: number, remaining?: number | null, includes: { number: number; qty: number }[] = []): MenuItem => ({
  id: `item-${number}`,
  number,
  categoryId: "rice",
  nameEn: `Dish ${number}`,
  nameZh: `菜 ${number}`,
  descriptionEn: "",
  pricePence: 100,
  allergens: [],
  soldOut: false,
  draft: false,
  kind: includes.length > 0 ? "set" : "item",
  includes,
  remaining,
});

describe("stock counts (DAN-138)", () => {
  it("says how many are left only for a counted item on Pro, never below 0", () => {
    expect(leftOf(dish(81, 3), true)).toBe(3);
    expect(leftOf(dish(81, -1), true)).toBe(0);
    expect(leftOf(dish(81, null), true)).toBeNull();
    expect(leftOf(dish(81), true)).toBeNull();
    expect(leftOf(dish(81, 3), false), "Basic counts nothing").toBeNull();
  });

  it("counts a set meal's items as the cloud does", () => {
    const items = [dish(81, 5), dish(25, 1), dish(201, null, [{ number: 25, qty: 1 }, { number: 81, qty: 1 }])];
    const taken = takenBy([{ number: 201, qty: 2 }, { number: 81, qty: 1 }], items);
    expect(taken.get(81)).toBe(3);
    expect(taken.get(25)).toBe(2);
    expect(shortOf([{ number: 201, qty: 2 }], items, true)).toEqual({ item: items[1], left: 1 });
    expect(shortOf([{ number: 201, qty: 1 }, { number: 81, qty: 4 }], items, true)).toBeNull();
    expect(shortOf([{ number: 81, qty: 6 }], items, true)?.left).toBe(5);
    expect(shortOf([{ number: 81, qty: 6 }], items, false), "Basic limits nothing").toBeNull();
  });

  it("reads what the owner typed: empty takes the count off", () => {
    expect(readRemaining(" 12 ")).toBe(12);
    expect(readRemaining("0")).toBe(0);
    expect(readRemaining("")).toBeNull();
    expect(readRemaining("-1")).toBeUndefined();
    expect(readRemaining("2.5")).toBeUndefined();
    expect(readRemaining("10000")).toBeUndefined();
  });

  it("says how many are left in the owner's language when the cloud refuses", () => {
    const en = (key: Parameters<typeof copyFor>[1]) => copyFor("en", key);
    const zh = (key: Parameters<typeof copyFor>[1]) => copyFor("zh-Hant", key);
    expect(messageForError("sold_out", en, "Only 2 left of 81 Egg fried rice.")).toBe("Only 2 left of 81 Egg fried rice.");
    expect(messageForError("sold_out", zh, "Only 2 left of 81 Egg fried rice.")).toBe("81 Egg fried rice 只剩 2 個。");
    expect(messageForError("sold_out", en, "81 Egg fried rice is sold out.")).toBe("That item is sold out.");
  });
});
