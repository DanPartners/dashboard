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

describe("one name for one thing (DAN-300)", () => {
  const words = (locale: "en" | "zh-Hant") => {
    const source = readFileSync(fileURLToPath(new URL("./i18n.ts", import.meta.url)), "utf8");
    const cut = source.indexOf("const zhHant");
    const lines = (locale === "en" ? source.slice(0, cut) : source.slice(cut)).split("\n");
    // The title a table's bill prints with waits for the legal review, as the bill's other words do.
    return lines.filter((line) => /^ {2}\w+: /.test(line) && !line.startsWith("  floorBill:"));
  };

  it("holds in Chinese: the ordering site, the Orders board, the bill, the owner, printing and the rest", () => {
    // Escapes keep the characters the app no longer uses out of the font subset (scripts/subset-zh-fonts.py).
    const other =
      /\u8001\u95C6|\u5217\u5370|\u5E33\u55AE|\u7D50\u5E33|\u770B\u677F|\u9EDE\u9910\u9801|\u843D\u55AE\u7DB2\u7AD9|\u6AC3\u67B1|\u6AC3\u53F0|\u5E97\u54E1|\u83DC\u5F0F|\u985E\u5225|\u8A02\u67B1|\u9001\u9910\u8CBB|\u4FEE\u6539|\u653E\u68C4|\u4ECA\u65E5|\u6B64\u88DD\u7F6E|\u5100\u8868\u677F|\u88CF|\u7740|\u63C0|\u53EF\u4E0D\u586B|\u7E3D\u6578/;
    expect(words("zh-Hant").filter((line) => other.test(line))).toEqual([]);
  });

  it("holds in English: the ordering site, choosing, pressing and switching on", () => {
    const other = /ordering page|\bslip\b(?!; the bill)|\b[Tt]ap(ped)?\b|\b[Tt]urn (the \S+ \S+ )?on\b|\b[Pp]icked\b|\bPick\b|Settings >|under Integrations|Settings, under/;
    expect(words("en").filter((line) => other.test(line))).toEqual([]);
  });

  it("calls an allergen by one name in Chinese, but for the heading of the column that the cloud reads in a CSV (DAN-309)", () => {
    expect(words("zh-Hant").flatMap((line) => (line.includes("致敏物") ? [line.trim().split(":")[0]] : []))).toEqual(["importCsvHint"]);
  });

  it("writes paid small in a sentence and on a button: the capital is the tag's own", () => {
    expect(english("markPaid")).toBe("Mark paid");
    expect(words("en").filter((line) => /\b([Mm]ark|it|order|pay) Paid\b/.test(line))).toEqual([]);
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

describe("the marks of the text (DAN-300)", () => {
  const entries = [...readFileSync(fileURLToPath(new URL("./i18n.ts", import.meta.url)), "utf8").matchAll(/^ {2}(\w+): (".*"),$/gm)].map(([, key, value]) => ({
    key,
    value: JSON.parse(value) as string,
  }));
  /** Dan's terms, the deal, the allergens and the company line wait for the legal review, to the letter. */
  const legal = /^(terms|deal|joinTerms|joinNeedTerms|stripeAcceptTerms|setupPaymentsLede|setupPaymentsTerms|constraintsSelfDeclared|companyLine|addonsNoSurcharge|aiChatNoDetails)/;

  it("are a curly apostrophe and curly quotes, the legal words aside", () => {
    expect(entries.length).toBeGreaterThan(1000);
    expect(entries.filter(({ key, value }) => !legal.test(key) && /['"]/.test(value)).map(({ key }) => key)).toEqual([]);
  });

  it("keep a size and its unit on one line, and set Chinese apart from the figures beside it", () => {
    expect(entries.filter(({ value }) => /\d (MB|KB|mm)\b/.test(value)).map(({ key }) => key)).toEqual([]);
    expect(entries.filter(({ value }) => /[\u4e00-\u9fff][\d£]|[\d%][\u4e00-\u9fff]/.test(value)).map(({ key }) => key)).toEqual([]);
  });
});
