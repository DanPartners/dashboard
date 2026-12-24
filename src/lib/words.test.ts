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
    // One sentence is the ticket's own, word for word: what a set loses when a dish of it is unpublished (DAN-261).
    const englishCopy = source.slice(source.indexOf("const en = {"), source.indexOf("export type CopyKey")).replace(/^ {2}menuSetUsesDish: .*$/m, "");
    expect(englishCopy).not.toMatch(/\bdish(es)?\b/i);
  });
});

describe("the side menu's toggle", () => {
  it("says what it does, in English and in written Chinese", () => {
    expect(english("menuCollapse")).toBe("Collapse the menu");
    expect(english("menuExpand")).toBe("Expand the menu");
    expect(copyFor("zh-Hant", "menuCollapse")).toBe("收合側邊選單");
    expect(copyFor("zh-Hant", "menuExpand")).toBe("展開側邊選單");
  });

  it("writes 店舖, never the other form of the word, anywhere in the Chinese copy", () => {
    const source = readFileSync(fileURLToPath(new URL("./i18n.ts", import.meta.url)), "utf8");
    // Spelt as an escape, so the font subset (scripts/subset-zh-fonts.py) does not take it in.
    expect(source).not.toContain("\u5E97\u92EA");
  });
});

describe("Stripe and Square as one POS", () => {
  it("warns that switching integration will disable the other POS", () => {
    expect(english("integrationsPos")).toBe("POS");
    expect(english("integrationsPosZh")).toBe("銷售點系統");
    expect(copyFor("zh-Hant", "integrationsPos")).toBe("銷售點系統");
    expect(copyFor("zh-Hant", "integrationsPosZh")).toBe("POS");
    expect(english("integrationsDisabled")).toBe("Disabled");
    expect(copyFor("zh-Hant", "integrationsDisabled")).toBe("已停用");
    expect(english("integrationsSwitchBody")).toContain("Switching integration will disable the other POS");
    expect(copyFor("zh-Hant", "integrationsSwitchBody")).toContain("轉換整合服務將停用其他 POS");
    expect(copyFor("zh-Hant", "integrationsSwitchBody")).toContain("店舖");
    expect(english("integrationsSwitchBody")).not.toMatch(/[—–]/);
    expect(copyFor("zh-Hant", "integrationsSwitchBody")).not.toMatch(/[—–]/);
  });
});

describe("the closed shop overlay", () => {
  it("says the shop is closed, in English and in written Chinese", () => {
    expect(english("closedOverlayTitle")).toBe("Shop is closed");
    expect(english("closedOverlayBody")).toBe("Not currently operating. Open your shop to start taking orders.");
    expect(english("closedOverlayBodyLook")).toBe("Not currently operating.");
    expect(copyFor("zh-Hant", "closedOverlayTitle")).toBe("店舖未開門");
    expect(copyFor("zh-Hant", "closedOverlayBody")).toBe("暫時未運作，開啟店舖即可開始接單。");
    expect(copyFor("zh-Hant", "closedOverlayBodyLook")).toBe("暫時未運作。");
  });
});
