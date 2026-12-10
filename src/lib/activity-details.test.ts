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

  it("says the minutes before a kitchen ticket is late (DAN-133)", () => {
    expect(detailWords("kitchen_delay", "20", en)).toBe("20 minutes");
    expect(detailWords("kitchen_delay", "20", zh)).toBe("20 分鐘");
    // A station's name is a name.
    expect(detailWords("kitchen_station_added", "Wok", en)).toBe("Wok");
  });

  it("names the column a moved order went to as the board does (DAN-133)", () => {
    expect(detailWords("order_moved", "ready", en)).toBe("Ready");
    expect(detailWords("order_moved", "completed", en)).toBe("Served");
    expect(detailWords("order_moved", "preparing", zh, "zh-Hant")).toBe("製作中");
    expect(detailWords("order_moved", "elsewhere", en)).toBe("elsewhere");
  });

  it("keeps a detail it has no words for as the cloud wrote it", () => {
    expect(detailWords("table_calls", "water,teapot", en)).toBe("water,teapot");
    expect(detailWords("order_moved", "Ready", en)).toBe("Ready");
    expect(detailWords("table_opening", "guest", en)).toBe(en("actOpeningGuest"));
  });

  it("names the menu languages in the page's language (DAN-137)", () => {
    expect(detailWords("menu_languages", "zh_hans,ja", en)).toBe("Simplified Chinese, Japanese");
    expect(detailWords("menu_languages", "none", en)).toBe("None");
    expect(detailWords("menu_names_translated", "ja: 12", en)).toBe("Japanese: 12");
    expect(detailWords("menu_names_published", "fr: 3", zh)).toBe(`${zh("langFr")}: 3`);
    // A name changed: the language, then the name as typed.
    expect(detailWords("menu_name_changed", "ja Egg fried rice: 卵チャーハン", en)).toBe("Japanese Egg fried rice: 卵チャーハン");
    expect(detailWords("menu_name_changed", "something else", en)).toBe("something else");
    // The owner's Simplified Chinese fill has its own line, with how many (RK, 10 Dec 2026).
    expect(detailWords("menu_names_filled", "9", en)).toBe("9");
    expect(en("actMenuNamesFilled")).toBe("Filled Simplified Chinese names");
    expect(zh("actMenuNamesFilled")).toBe("填上簡體中文名稱");
  });
});
