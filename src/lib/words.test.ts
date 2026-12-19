import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { copyFor, english } from "./i18n";

/*
 * Every shop uses the same words (DAN-93): Menu, Item, Items, Being prepared,
 * and 餐牌, 項目, 項目, 準備中 in Chinese. They are written into the copy itself.
 */
describe("the fixed words", () => {
  it("read the same in every shop, in English", () => {
    expect(english("menuTitle")).toBe("Menu");
    expect(english("menuAddDish")).toBe("Add item");
    expect(english("menuAdd")).toBe("Add to menu");
    expect(english("createNoDishes")).toBe("Nothing on the menu matches.");
    expect(english("editNeedsDish")).toBe("An order needs at least one item.");
    expect(english("menuDraftsNotice")).toBe("{count} items are drafts. Customers cannot see them yet.");
    expect(english("tillUnknown")).toBe("No item with that number.");
    expect(english("navMenuZh")).toBe("餐牌");
    expect(english("catalogueTitle")).toBe("Catalogue");
    expect(english("navCatalogue")).toBe("Catalogue");
  });

  it("read the same in every shop, in Chinese", () => {
    expect(copyFor("zh-Hant", "menuTitle")).toBe("餐牌");
    expect(copyFor("zh-Hant", "menuAddDish")).toBe("新增項目");
    expect(copyFor("zh-Hant", "tillUnknown")).toBe("沒有這個項目編號。");
    expect(copyFor("zh-Hant", "navMenuZh")).toBe("Menu");
  });

  it("leave no placeholder for a word in the copy, and no dish in the English", () => {
    const source = readFileSync(fileURLToPath(new URL("./i18n.ts", import.meta.url)), "utf8");
    expect(source).not.toMatch(/\{(catalog|item|items|preparing)(:en|:zh)?\}/i);
    const englishCopy = source.slice(source.indexOf("const en = {"), source.indexOf("export type CopyKey"));
    expect(englishCopy).not.toMatch(/\bdish(es)?\b/i);
  });
});
