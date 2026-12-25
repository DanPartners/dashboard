import { describe, expect, it } from "vitest";
import { backOnSale, settle, soldOutOn, whyNotMarked, type GaveBack } from "./back-on-sale";
import { DanError } from "./errors";
import { copyFor, type CopyKey } from "./i18n";
import type { MenuItem, Order } from "./types";

const dish = (number: number, more: Partial<MenuItem> = {}): MenuItem => ({
  id: `item-${number}`,
  number,
  categoryId: "mains",
  nameEn: `Dish ${number}`,
  nameZh: `菜 ${number}`,
  descriptionEn: "",
  pricePence: 500,
  allergens: [],
  soldOut: false,
  draft: false,
  kind: "item",
  includes: [],
  remaining: null,
  ...more,
});
const out = (number: number, remaining = 0) => dish(number, { soldOut: true, remaining });
const back = (number: number, remaining = 1) => dish(number, { remaining });
const line = (number: number, components: number[] = []) => ({ itemId: `item-${number}`, number, components: components.map((part) => ({ number: part, qty: 1 })) });
const order = (...lines: ReturnType<typeof line>[]) => ({ lines }) as unknown as Pick<Order, "lines">;
const numbers = (items: MenuItem[]) => items.map((item) => item.number);

describe("sold out dishes an order gives back when it is rejected or cancelled (DAN-211, text 39)", () => {
  it("are the ones that were sold out before it: each once, a set's dishes too", () => {
    expect(soldOutOn(order(line(53), line(53), line(100, [25, 81]), line(1)), [out(53), out(25), back(81), dish(1), out(100)])).toEqual(["item-53", "item-100", "item-25"]);
    expect(soldOutOn(order(line(1)), [dish(1), out(53)])).toEqual([]);
  });

  it("are told of once they are on sale again with some left, in the menu's order of numbers", () => {
    const gave: GaveBack[] = [{ id: "item-53", known: false }, { id: "item-25", known: false }, { id: "item-1", known: false }];
    expect(numbers(backOnSale(gave, [back(53), back(25, 2), out(1), back(9)]))).toEqual([25, 53]);
    // Marked by hand with some left, off the menu, or not counted any more: nothing went back on sale by itself.
    expect(backOnSale(gave, [out(53, 3), dish(25, { remaining: 1, draft: true }), dish(1)])).toEqual([]);
  });

  it("wait for the menu that says so, and are forgotten once sold out again", () => {
    const asked = [{ id: "item-53", known: false }];
    // The menu here is from before the order was rejected: still to come.
    expect(settle(asked, [out(53)])).toBe(asked);
    const known = settle(asked, [back(53)]);
    expect(known).toEqual([{ id: "item-53", known: true }]);
    expect(settle(known, [back(53, 3)])).toBe(known);
    // Marked as sold out, here or on another device, or the last one sold: put back later, it is not this order's doing.
    expect(settle(known, [out(53)])).toEqual([]);
    expect(settle(known, [])).toEqual([]);
  });
});

describe("why a dish was not marked (DAN-211, text 39)", () => {
  const words = (error: unknown, patch: { soldOut?: boolean; draft?: boolean }) =>
    (["en", "zh-Hant"] as const).map((locale) => whyNotMarked(error, patch, (key: CopyKey) => copyFor(locale, key)));
  const offline = new DanError("unreachable", "The Dan cloud could not be reached. Check the internet connection.");

  it("says that it is not marked, and when to press again, while the internet is away", () => {
    const said = ["Not marked as sold out. Press again when the internet is back.", "未能標示為售罄。網絡恢復後請再按一次。"];
    expect(words(offline, { soldOut: true })).toEqual(said);
    expect(words(new DanError("timeout", "x"), { soldOut: true })).toEqual(said);
  });

  it("gives the reason in the owner's language for any other tap, or any other reason", () => {
    expect(words(offline, { draft: true })).toEqual([copyFor("en", "errUnreachable"), copyFor("zh-Hant", "errUnreachable")]);
    expect(words(offline, { soldOut: false })[1]).toBe(copyFor("zh-Hant", "errUnreachable"));
    expect(words(new DanError("forbidden", "x"), { soldOut: true })).toEqual([copyFor("en", "errForbidden"), copyFor("zh-Hant", "errForbidden")]);
  });
});

it("the words of the ticket, in both languages", () => {
  const say = (locale: "en" | "zh-Hant", name: string) => copyFor(locale, "menuBackOnSale").replace("{name}", name).replace("{count}", "1");
  expect(say("en", "53 Roast duck")).toBe("53 Roast duck is on sale again: 1 left.");
  expect(say("zh-Hant", "53 燒鴨")).toBe("53 燒鴨重新供應：剩 1 份。");
  expect([copyFor("en", "menuMarkSoldOut"), copyFor("zh-Hant", "menuMarkSoldOut")]).toEqual(["Mark as sold out", "標示為售罄"]);
  expect([copyFor("en", "actSoldOutOff"), copyFor("zh-Hant", "actSoldOutOff")]).toEqual(["Back on the menu", "重新供應"]);
  expect([copyFor("en", "actAvailableAgain"), copyFor("zh-Hant", "actAvailableAgain")]).toEqual(["Available again", "重新供應"]);
});
