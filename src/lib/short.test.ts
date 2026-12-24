import { afterEach, describe, expect, it, vi } from "vitest";
import { priceSlip } from "./create-order";
import { DanError } from "./errors";
import { GraphQLDanClient } from "./graphql-client";
import { copyFor, type CopyKey } from "./i18n";
import { offSale, refusalWords, setsWith } from "./short";
import type { MenuItem } from "./types";

const dish = (number: number, nameEn: string, nameZh: string, more: Partial<MenuItem> = {}): MenuItem => ({
  id: `item-${number}`,
  number,
  categoryId: "mains",
  nameEn,
  nameZh,
  descriptionEn: "",
  pricePence: 500,
  allergens: [],
  soldOut: false,
  draft: false,
  kind: "item",
  includes: [],
  ...more,
});
const pork = dish(25, "Sweet & sour pork", "咕嚕肉");
const rice = dish(81, "Egg fried rice", "蛋炒飯");
const forOne = dish(100, "Set meal for one", "一人套餐", { kind: "set", includes: [{ number: 25, qty: 1 }, { number: 81, qty: 1 }] });
const menu = [pork, rice, forOne];

const en = (key: CopyKey) => copyFor("en", key);
const zh = (key: CopyKey) => copyFor("zh-Hant", key);
const both = (error: unknown, items = menu) => [refusalWords(error, items, en, "en"), refusalWords(error, items, zh, "zh-Hant")];

const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
afterEach(() => vi.unstubAllGlobals());

/** What the client throws when the cloud refuses an order this way. */
async function refused(extensions: Record<string, unknown>, message = "In the cloud's English."): Promise<unknown> {
  vi.stubGlobal("fetch", vi.fn(async () => reply({ data: null, errors: [{ message, extensions }] })));
  return new GraphQLDanClient("http://shop.test", "token").createOrder({ source: "counter", fulfilment: "collection", phone: "", customerName: "", lines: [{ number: 81, qty: 3 }] }).catch((error: unknown) => error);
}

describe("why the cloud refused an order, in the owner's language (DAN-261)", () => {
  it("names the dish there is too little of, and says how many are left", async () => {
    expect(both(await refused({ code: "sold_out", item: 81, short: 81, left: 2 }))).toEqual([
      "Only 2 left of 81 Egg fried rice. Take one off to go on.",
      "81 蛋炒飯只剩 2 份，請減少數量再試。",
    ]);
    // Three sets, two of the dish left: the dish is what is short.
    expect(both(await refused({ code: "sold_out", item: 100, short: 81, left: 2 }))).toEqual([
      "Only 2 left of 81 Egg fried rice. Take one off to go on.",
      "81 蛋炒飯只剩 2 份，請減少數量再試。",
    ]);
  });

  it("names the set that cannot be made, and the dish that is sold out", async () => {
    expect(both(await refused({ code: "sold_out", item: 100, short: 25, left: 0 }))).toEqual([
      "100 Set meal for one cannot be made now: 25 Sweet & sour pork is sold out. Take it off to go on.",
      "100 一人套餐暫時未能供應：25 咕嚕肉已售罄。請移除後再試。",
    ]);
  });

  it("names the set whose dish is off the menu", async () => {
    expect(both(await refused({ code: "bad_item", item: 100, short: 25, left: 0 }))).toEqual([
      "100 Set meal for one cannot be made now. Take it off to go on.",
      "100 一人套餐暫時未能供應，請移除後再試。",
    ]);
  });

  it("names a dish that is sold out itself, or off the menu since", async () => {
    expect(both(await refused({ code: "sold_out", item: 81, short: 81, left: 0 }))).toEqual(["81 Egg fried rice · That item is sold out.", "81 蛋炒飯 · 這個項目售罄。"]);
    expect(both(await refused({ code: "unknown_item", item: 81, short: 81, left: 0 }))).toEqual([
      "81 Egg fried rice cannot be made now. Take it off to go on.",
      "81 蛋炒飯暫時未能供應，請移除後再試。",
    ]);
  });

  it("reads a name with a dollar sign in it as it is written", async () => {
    const odd = [dish(81, "Rice $& more", "飯")];
    expect(refusalWords(await refused({ code: "sold_out", item: 81, short: 81, left: 1 }), odd, en, "en")).toBe("Only 1 left of 81 Rice $& more. Take one off to go on.");
  });

  it("says what it said before when a refusal has no numbers, or one that is on no menu here", async () => {
    expect(both(await refused({ code: "sold_out" }, "Only 2 left of 81 Egg fried rice."))).toEqual(["Only 2 left of 81 Egg fried rice.", "81 Egg fried rice 只剩 2 個。"]);
    expect(both(await refused({ code: "sold_out" }))[0]).toBe("That item is sold out.");
    expect(both(await refused({ code: "sold_out", item: "81", short: null, left: 0 }))[0]).toBe("That item is sold out.");
    expect(both(await refused({ code: "unknown_item", item: 999, short: 999, left: 0 }))[0]).toBe("No item with that number.");
    expect(both(await refused({ code: "bad_item" }, "Item 25 has no price."))[0]).toBe("Item 25 has no price.");
    expect(both(new Error("Sign in first."))[0]).toBe("Sign in first.");
  });
});

describe("a set on the slip that cannot be made, before it is sent (DAN-261)", () => {
  const problem = (items: MenuItem[], names = items) => {
    const wrong = priceSlip([{ number: 100, qty: 1, options: [], addons: [] }], null, items, []).rows[0].problem;
    return refusalWords(wrong, names, en, "en");
  };

  it("reads as the cloud's refusal does: the page's own rule never says less", () => {
    expect(problem([{ ...pork, soldOut: true }, rice, forOne])).toBe("100 Set meal for one cannot be made now: 25 Sweet & sour pork is sold out. Take it off to go on.");
    // Create order leaves drafts out of what it sells; the order's own page does not.
    expect(problem([rice, forOne], menu)).toBe("100 Set meal for one cannot be made now. Take it off to go on.");
    expect(problem([{ ...pork, draft: true }, rice, forOne])).toBe("100 Set meal for one cannot be made now. Take it off to go on.");
  });

  it("a dish on a line of its own still says only that it is sold out: its name stands beside it", () => {
    const wrong = priceSlip([{ number: 81, qty: 1, options: [], addons: [] }], null, [{ ...rice, soldOut: true }], []).rows[0].problem;
    expect(refusalWords(wrong, menu, en, "en")).toBe("That item is sold out.");
  });
});

describe("sets that cannot be made now (DAN-261)", () => {
  const catalog = { categories: [], items: [{ id: "item-100", number: 100, soldOut: false }], shortSets: [{ number: 100, short: 25, reason: "SOLD_OUT" }] };

  it("come with the menu, and are not on sale; the set's own switch stays the owner's", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      asked.push((JSON.parse(String(init.body)) as { query: string }).query);
      return reply({ data: { catalog } });
    }));
    const got = await new GraphQLDanClient("http://shop.test", "token").getMenu();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("shortSets { number short reason }");
    expect(got.shortSets).toEqual(catalog.shortSets);
    expect(got.items[0].soldOut).toBe(false);
    expect(offSale(got.items[0], got.shortSets)).toBe(true);
  });

  it("an item is off sale when it is sold out itself, and on sale otherwise", () => {
    expect(offSale(forOne, [])).toBe(false);
    expect(offSale(forOne, undefined)).toBe(false);
    expect(offSale({ ...forOne, soldOut: true }, [])).toBe(true);
    expect(offSale(pork, [{ number: 100, short: 25, reason: "SOLD_OUT" }])).toBe(false);
  });

  it("a cloud from before them still gives the menu, with none", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) =>
      String(init.body).includes("shortSets") ? reply({ data: null, errors: [{ message: 'Unknown field "shortSets" on type "Catalog".' }] }) : reply({ data: { catalog: { categories: [], items: catalog.items } } }),
    ));
    const got = await new GraphQLDanClient("http://shop.test", "token").getMenu();
    expect(got.items).toHaveLength(1);
    expect(got.shortSets).toEqual([]);
  });
});

describe("a dish taken off the menu that is part of a set (DAN-261)", () => {
  it("finds the sets customers could order until then", () => {
    const forTwo = { ...forOne, id: "item-101", number: 101 };
    expect(setsWith(pork, [...menu, forTwo]).map((set) => set.number)).toEqual([100, 101]);
    // A set that is a draft itself is not on the menu anyway.
    expect(setsWith(pork, [pork, { ...forOne, draft: true }])).toEqual([]);
    expect(setsWith(forOne, menu)).toEqual([]);
  });

  it("says so in both languages, in the ticket's words", () => {
    expect(en("menuSetUsesDish").replace("{name}", "100 Set meal for one")).toBe("100 Set meal for one uses this dish. It cannot be ordered until you publish the dish again.");
    expect(zh("menuSetUsesDish").replace("{name}", "100 一人套餐")).toBe("100 一人套餐包含此項目。重新發布此項目之前，客人不能點這個套餐。");
  });
});

it("an error made here keeps its numbers", () => {
  expect(new DanError("sold_out", "x", { item: 100, short: 25, left: 0 }).short).toEqual({ item: 100, short: 25, left: 0 });
});
