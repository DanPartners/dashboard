import { describe, expect, it } from "vitest";
import { detailWords } from "./activity-details";
import { copyFor, type CopyKey } from "./i18n";

describe("detailWords", () => {
  const en = (key: CopyKey) => copyFor("en", key);
  const zh = (key: CopyKey) => copyFor("zh-Hant", key);

  it("says which calls from tables the owner switched on, in the page's language (DAN-132)", () => {
    expect(detailWords("table_calls", "water,come_over,bill", en)).toBe("Water, Come to the table, The bill");
    expect(detailWords("table_calls", "water,come_over,bill", zh)).toBe("水, 請過來, 埋單");
    expect(detailWords("table_calls", "off", en)).toBe("Off");
    expect(detailWords("table_calls", "none", zh)).toBe("沒有");
  });

  it("keeps a detail it has no words for as the cloud wrote it", () => {
    expect(detailWords("table_calls", "water,teapot", en)).toBe("water,teapot");
    expect(detailWords("order_moved", "Ready", en)).toBe("Ready");
    expect(detailWords("table_opening", "guest", en)).toBe(en("actOpeningGuest"));
  });
});
