import { describe, expect, it } from "vitest";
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
    expect(copyFor("zh-Hant", "shopTypeChangeBody")).toContain("儀表板");
    expect(copyFor("zh-Hant", "shopTypeChangeConfirm")).toBe("更改店舖類型");
  });

  it("says each kind tailors the dashboard to the features that fit it", () => {
    expect(english("shopTypeHint")).toContain("only the features that fit");
    expect(english("setupTypeLede")).toContain("only the features that fit");
    expect(copyFor("zh-Hant", "shopTypeHint")).toContain("只顯示適合");
    expect(english("typeRetail")).toBe("E-commerce");
    expect(copyFor("zh-Hant", "typeRetail")).toBe("網上商店");
  });
});
