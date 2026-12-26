import { describe, expect, it } from "vitest";
import { TYPE_CARDS } from "./flows";
import { copyFor, english, messageForError } from "./i18n";

describe("changing the kind of shop", () => {
  it("warns in English that the dashboard and its features will change", () => {
    expect(english("shopTypeChangeTitle")).toBe("Change the kind of shop?");
    expect(english("shopTypeChangeBody")).toContain("significantly change the dashboard");
    expect(english("shopTypeChangeBody")).toContain("which features are shown");
    expect(english("shopTypeChangeConfirm")).toBe("Change kind of shop");
    expect(english("cancel")).toBe("Cancel");
  });

  it("warns in formal Traditional Chinese, with 店舖", () => {
    expect(copyFor("zh-Hant", "shopTypeChangeTitle")).toBe("要更改店舖類型嗎？");
    expect(copyFor("zh-Hant", "shopTypeChangeBody")).toContain("店舖");
    expect(copyFor("zh-Hant", "shopTypeChangeBody")).toContain("管理介面");
    expect(copyFor("zh-Hant", "shopTypeChangeConfirm")).toBe("更改店舖類型");
  });

  it("says that customers are asked about allergens on every order, and that a shop of food cannot switch it off (DAN-309)", () => {
    expect(english("shopTypeChangeAllergens")).toBe("Customers will be asked about allergens on every order. A shop that sells food or drink cannot switch that off.");
    expect(copyFor("zh-Hant", "shopTypeChangeAllergens")).toBe("每張訂單都會請顧客核對致敏原。售賣食物或飲品的店舖不能關閉這項核對。");
    // The e-commerce card says when they are asked there.
    expect(english("typeRetailStarts")).toContain("Customers are not asked about allergens until an item has them filled in.");
    expect(copyFor("zh-Hant", "typeRetailStarts")).toContain("有項目填寫了致敏原，才會請顧客核對。");
  });

  it("says the same when the cloud refuses to switch it off (DAN-309)", () => {
    const words = (locale: "en" | "zh-Hant") => messageForError("allergens_always", (key) => copyFor(locale, key), "The cloud's own words.");
    expect(words("en")).toBe("A shop that sells food or drink asks customers about allergens on every order. This cannot be switched off.");
    expect(words("zh-Hant")).toBe("售賣食物或飲品的店舖，每張訂單都會請顧客核對致敏原，不能關閉。");
  });

  it("says each kind tailors the dashboard to the features that fit it", () => {
    expect(english("shopTypeHint")).toContain("only the features that fit");
    expect(english("setupTypeLede")).toContain("only the features that fit");
    expect(copyFor("zh-Hant", "shopTypeHint")).toContain("只顯示適合");
    expect(english("typeRetail")).toBe("E-commerce");
    expect(copyFor("zh-Hant", "typeRetail")).toBe("網上商店");
  });

  it("says each kind in one short line, the same in the setup and in Settings (DAN-221)", () => {
    for (const card of TYPE_CARDS) {
      // One sentence, short enough to stay on one line of a card at the standard reading size.
      expect(english(card.hint)).toMatch(/^[^.]+\.$/);
      expect(english(card.hint).length).toBeLessThanOrEqual(38);
      expect(copyFor("zh-Hant", card.hint)).toMatch(/^[^。]+。$/);
      expect(copyFor("zh-Hant", card.hint).length).toBeLessThanOrEqual(16);
    }
  });
});
