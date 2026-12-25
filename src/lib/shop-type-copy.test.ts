import { describe, expect, it } from "vitest";
import { TYPE_CARDS } from "./flows";
import { copyFor, english } from "./i18n";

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

  it("says allergens go back on, and where to switch them off again (DAN-199)", () => {
    expect(english("shopTypeChangeAllergens")).toContain("Allergens will go back on");
    expect(english("shopTypeChangeAllergens")).toContain("Settings, Shop, Constraints");
    expect(copyFor("zh-Hant", "shopTypeChangeAllergens")).toContain("致敏原會重新開啟");
    expect(copyFor("zh-Hant", "shopTypeChangeAllergens")).toContain("「設定、店舖、限制事項」");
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
