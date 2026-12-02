import { afterEach, describe, expect, it, vi } from "vitest";
import { GraphQLDanClient } from "./graphql-client";
import { english } from "./i18n";
import { MockDanServer } from "./mock-server";
import {
  fillWords,
  getWords,
  normalizeWords,
  ONLINE_SHOP_WORDS,
  RESTAURANT_WORDS,
  setWordsInUse,
  startingBoxes,
  WORD_FIELDS,
  wordsChange,
  wordsForTemplate,
  wordsIn,
} from "./words";

const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const unknownField = (name: string) => reply({ data: null, errors: [{ message: `Cannot query field "${name}" on type "Query".` }] });

afterEach(() => {
  vi.unstubAllGlobals();
  setWordsInUse(null);
});

describe("filling the shop's words into copy", () => {
  it("uses the restaurant's words in English, lower-cased in the middle of a sentence", () => {
    expect(fillWords("Add {item} to the {catalog}. {Items} are {items}.", RESTAURANT_WORDS, "en")).toBe("Add dish to the menu. Dishes are dishes.");
  });

  it("uses the online shop's words", () => {
    expect(fillWords("Add {item} to the {catalog}", ONLINE_SHOP_WORDS, "en")).toBe("Add product to the shop");
    expect(fillWords("{Items}", ONLINE_SHOP_WORDS, "en")).toBe("Products");
  });

  it("uses the Chinese words in Chinese and leaves them exactly as typed", () => {
    expect(fillWords("加入{items}到「{Catalog}」", RESTAURANT_WORDS, "zh-Hant")).toBe("加入菜式到「餐牌」");
    expect(fillWords("新{item}", ONLINE_SHOP_WORDS, "zh-Hant")).toBe("新產品");
    const mixed = { ...RESTAURANT_WORDS, itemZh: "Pizza 款" };
    expect(fillWords("{item}", mixed, "zh-Hant")).toBe("Pizza 款");
  });

  it("capitalises only the first letter of the owner's word, and lower-cases the whole word otherwise", () => {
    const words = { ...RESTAURANT_WORDS, catalogEn: "BBQ Bar", itemEn: "plate" };
    expect(fillWords("{Catalog} / {catalog}", words, "en")).toBe("BBQ Bar / bbq bar");
    expect(fillWords("{Item}", words, "en")).toBe("Plate");
  });

  it("fills the other language for a gloss", () => {
    expect(fillWords("{Catalog:zh}", ONLINE_SHOP_WORDS, "en")).toBe("商店");
    expect(fillWords("{Catalog:en}", ONLINE_SHOP_WORDS, "zh-Hant")).toBe("Shop");
    expect(fillWords("{item:en}", RESTAURANT_WORDS, "zh-Hant")).toBe("dish");
  });

  it("falls back to the restaurant's word for a word that is missing or blank", () => {
    expect(fillWords("{Item} {items}", { itemEn: "", itemsEn: "  " }, "en")).toBe("Dish dishes");
    expect(fillWords("{catalog}", {}, "zh-Hant")).toBe("餐牌");
    expect(fillWords("{item}", null, "en")).toBe("dish");
    expect(fillWords("{Item}", undefined, "zh-Hant")).toBe("菜式");
    // One word set, the rest not: only the missing ones fall back.
    expect(fillWords("{item} and {items}", { itemEn: "Gift" }, "en")).toBe("gift and dishes");
  });

  it("leaves copy without placeholders, and other braces, alone", () => {
    expect(fillWords("Save", RESTAURANT_WORDS, "en")).toBe("Save");
    expect(fillWords("{count} {items} of {total}", RESTAURANT_WORDS, "en")).toBe("{count} dishes of {total}");
    expect(fillWords("{unknown}", RESTAURANT_WORDS, "en")).toBe("{unknown}");
  });

  it("fills {preparing} too", () => {
    expect(fillWords("{Preparing}", ONLINE_SHOP_WORDS, "en")).toBe("Being packed");
    expect(fillWords("{preparing}", RESTAURANT_WORDS, "zh-Hant")).toBe("製作中");
  });

  it("gives the words for the current language", () => {
    expect(wordsIn(ONLINE_SHOP_WORDS, "en")).toMatchObject({ catalog: "Shop", item: "Product", items: "Products", allergenCheck: false });
    expect(wordsIn(ONLINE_SHOP_WORDS, "zh-Hant")).toMatchObject({ catalog: "商店", item: "產品", items: "產品" });
  });
});

describe("the words in use", () => {
  it("fill the copy the dashboard shows, and the restaurant's are used when no shop is loaded", () => {
    expect(getWords()).toEqual(RESTAURANT_WORDS);
    expect(english("menuAddDish")).toBe("Add dish");
    expect(english("menuTitle")).toBe("Menu");
    setWordsInUse(ONLINE_SHOP_WORDS);
    expect(english("menuAddDish")).toBe("Add product");
    expect(english("menuTitle")).toBe("Shop");
    expect(english("menuAdd")).toBe("Add to shop");
    setWordsInUse(null);
    expect(english("menuTitle")).toBe("Menu");
  });

  it("read the same as before for a restaurant", () => {
    expect(english("menuAdd")).toBe("Add to menu");
    expect(english("createNoDishes")).toBe("Nothing on the menu matches.");
    expect(english("editNeedsDish")).toBe("An order needs at least one dish.");
    expect(english("stationsDishes")).toBe("dishes");
    expect(english("stationsDish")).toBe("dish");
    expect(english("menuDraftsNotice")).toBe("{count} dishes are drafts. Customers cannot see them yet.");
    expect(english("tillUnknown")).toBe("No dish with that number.");
    expect(english("navMenuZh")).toBe("餐牌");
  });
});

describe("normalizing words", () => {
  it("keeps what is sent, trims it and fills holes from the fallback", () => {
    expect(normalizeWords({ catalogEn: " Bar ", allergenCheck: false, custom: true })).toMatchObject({ catalogEn: "Bar", catalogZh: "餐牌", allergenCheck: false, custom: true });
    expect(normalizeWords(null, ONLINE_SHOP_WORDS)).toEqual(ONLINE_SHOP_WORDS);
  });
});

describe("a shop server from before the words", () => {
  const stubServer = (handlers: { words?: () => Response; template?: () => Response }) => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("words {")) return handlers.words ? handlers.words() : unknownField("words");
        if (query.includes("shopTemplate")) return handlers.template ? handlers.template() : unknownField("shopTemplate");
        return reply({ data: {} });
      }),
    );
    return asked;
  };

  it("has the restaurant's words for a restaurant", async () => {
    stubServer({ template: () => reply({ data: { shopTemplate: "restaurant" } }) });
    expect(await new GraphQLDanClient("http://shop.test", "token").getWords()).toEqual(RESTAURANT_WORDS);
  });

  it("has the online shop's words, and no allergen check, for an online shop", async () => {
    stubServer({ template: () => reply({ data: { shopTemplate: "online_shop" } }) });
    const words = await new GraphQLDanClient("http://shop.test", "token").getWords();
    expect(words).toEqual(ONLINE_SHOP_WORDS);
    expect(words.allergenCheck).toBe(false);
  });

  it("has the restaurant's words when it cannot say what it is either", async () => {
    stubServer({});
    expect(await new GraphQLDanClient("http://shop.test", "token").getWords()).toEqual(RESTAURANT_WORDS);
  });

  it("is not asked for its business type when it knows the words", async () => {
    const asked = stubServer({
      words: () => reply({ data: { words: { ...ONLINE_SHOP_WORDS, itemEn: "Gift", custom: true } } }),
    });
    const words = await new GraphQLDanClient("http://shop.test", "token").getWords();
    expect(words).toMatchObject({ itemEn: "Gift", catalogEn: "Shop", custom: true, allergenCheck: false });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("allergenCheck");
  });

  it("still tells of a refused sign-in", async () => {
    stubServer({ words: () => reply({ data: null, errors: [{ message: "No.", extensions: { code: "unauthorized" } }] }) });
    await expect(new GraphQLDanClient("http://shop.test", "token").getWords()).rejects.toMatchObject({ code: "unauthorized" });
  });

  it("sends only the words to change, and says word_too_long as the server does", async () => {
    const sent: { query: string; variables: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { query: string; variables: Record<string, unknown> };
        sent.push(body);
        return reply({ data: { updateWords: RESTAURANT_WORDS, resetWords: RESTAURANT_WORDS } });
      }),
    );
    const client = new GraphQLDanClient("http://shop.test", "token");
    await client.updateWords({ itemEn: "Gift" });
    await client.resetWords();
    expect(sent[0].query).toContain("updateWords(input: $i)");
    expect(sent[0].variables).toEqual({ i: { itemEn: "Gift" } });
    expect(sent[1].query).toContain("resetWords");
  });
});

describe("the demo's words", () => {
  it("are the restaurant's, accept changes, and go back", async () => {
    const server = new MockDanServer();
    expect(await server.getWords()).toEqual(RESTAURANT_WORDS);
    const changed = await server.updateWords({ itemEn: "Special", allergenCheck: false });
    expect(changed).toMatchObject({ itemEn: "Special", catalogEn: "Menu", allergenCheck: false, custom: true });
    // A word left out is unchanged; an empty one goes back.
    expect(await server.updateWords({ catalogEn: "Food" })).toMatchObject({ itemEn: "Special", catalogEn: "Food" });
    expect(await server.updateWords({ itemEn: "" })).toMatchObject({ itemEn: "Dish", catalogEn: "Food", custom: true });
    expect(await server.resetWords()).toEqual(RESTAURANT_WORDS);
  });

  it("refuse a word over 30 characters", async () => {
    const server = new MockDanServer();
    await expect(server.updateWords({ itemEn: "x".repeat(31) })).rejects.toMatchObject({ code: "word_too_long" });
    expect(await server.getWords()).toEqual(RESTAURANT_WORDS);
  });
});

describe("the owner's editor", () => {
  const empty = Object.fromEntries(WORD_FIELDS.map((field) => [field, ""])) as Record<(typeof WORD_FIELDS)[number], string>;

  it("starts with only the words that are not the business type's", () => {
    const words = { ...RESTAURANT_WORDS, itemEn: "Special", custom: true };
    expect(startingBoxes(words, wordsForTemplate("restaurant"))).toEqual({ ...empty, itemEn: "Special" });
  });

  it("sends only what changed, an emptied box as empty, and the switch when it moved", () => {
    const start = { ...empty, itemEn: "Special" };
    expect(wordsChange(start, start, true, true)).toEqual({});
    expect(wordsChange(start, { ...start, itemEn: "" }, true, true)).toEqual({ itemEn: "" });
    expect(wordsChange(start, { ...start, catalogZh: " 商店 " }, true, false)).toEqual({ catalogZh: "商店", allergenCheck: false });
  });
});
