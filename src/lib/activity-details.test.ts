import { describe, expect, it } from "vitest";
import { detailWords } from "./activity-details";
import { copyFor, type CopyKey } from "./i18n";

describe("detailWords", () => {
  it("names both plans of a change, in the page's language (DAN-211, text 47)", () => {
    expect(detailWords("plan_changed", "Dan Pro to Dan Basic", (key) => key, "en")).toBe("Dan Pro to Dan Basic");
    expect(detailWords("plan_changed", "Dan Basic to Dan Pro", (key) => key, "zh-Hant")).toBe("Dan Basic 至 Dan Pro");
  });

  const en = (key: CopyKey) => copyFor("en", key);
  const zh = (key: CopyKey) => copyFor("zh-Hant", key);

  it("says which calls from tables the owner switched on, in the page's language (DAN-132)", () => {
    expect(detailWords("table_calls", "water,come_over,bill", en)).toBe("Water, Come to the table, The bill");
    expect(detailWords("table_calls", "water,come_over,bill", zh)).toBe("水, 請過來, 埋單");
    expect(detailWords("table_calls", "off", en)).toBe("Off");
    expect(detailWords("table_calls", "none", zh)).toBe("沒有");
  });

  it("says why Dan closed a new shop, in the page's language (DAN-273)", () => {
    expect(detailWords("shop_closed", "no phone number", en)).toBe("no phone number");
    expect(detailWords("shop_closed", "no phone number", zh)).toBe("沒有電話號碼");
    expect(detailWords("shop_closed", "no business details", en)).toBe("no business details");
    expect(detailWords("shop_closed", "no business details", zh)).toBe("沒有經營者資料");
    expect(detailWords("shop_closed", "no phone number, no business details", en)).toBe("no phone number, no business details");
    expect(detailWords("shop_closed", "no phone number, no business details", zh)).toBe("沒有電話號碼、沒有經營者資料");
  });

  it("says when the owner has a table pay, in the page's language (DAN-239)", () => {
    expect(["at the end", "before"].map((when) => detailWords("table_pays", when, en))).toEqual(["At the end", "Before the shop starts"]);
    expect(["at the end", "before"].map((when) => detailWords("table_pays", when, zh))).toEqual(["用餐後", "開始製作前"]);
  });

  it("says what was settled on a changed order, in the page's language (DAN-273)", () => {
    expect(["£3.90 given back", "£3.90 collected"].map((what) => detailWords("difference_settled", what, en))).toEqual(["£3.90 given back", "£3.90 collected"]);
    expect(["£3.90 given back", "£3.90 collected"].map((what) => detailWords("difference_settled", what, zh))).toEqual(["已退回 £3.90", "已收取 £3.90"]);
  });

  it("says what became of the account customers pay into, by how its number ends (DAN-294)", () => {
    const details = ["none to 1234", "5678 to 1234", "5678 to none", "1234 to 1234"];
    expect(details.map((detail) => detailWords("bank_changed", detail, en))).toEqual([
      "added the account ending 1234",
      "from the account ending 5678 to the one ending 1234",
      "removed the account ending 5678",
      "name or sort code of the account ending 1234",
    ]);
    expect(details.map((detail) => detailWords("bank_changed", detail, zh))).toEqual(["新增尾號 1234 的戶口", "由尾號 5678 的戶口改為尾號 1234 的戶口", "移除尾號 5678 的戶口", "尾號 1234 的戶口名稱或分行編號"]);
    expect(detailWords("bank_changed", "something else", en)).toBe("something else");
  });

  it("says the minutes before a kitchen ticket is late (DAN-133)", () => {
    expect(detailWords("kitchen_delay", "20", en)).toBe("20 minutes");
    expect(detailWords("kitchen_delay", "20", zh)).toBe("20 分鐘");
    // A station's name is a name.
    expect(detailWords("kitchen_station_added", "Wok", en)).toBe("Wok");
  });

  it("names the column a moved order went to as the board does (DAN-133)", () => {
    expect(detailWords("order_moved", "ready", en)).toBe("Ready");
    expect(detailWords("order_moved", "completed", en)).toBe("Completed");
    expect(detailWords("order_moved", "preparing", zh, "zh-Hant")).toBe("製作中");
    expect(detailWords("order_moved", "elsewhere", en)).toBe("elsewhere");
  });

  it("says how an online order was paid, in the page's language (DAN-244)", () => {
    expect(["card", "bank app", "online", "bank transfer"].map((how) => detailWords("order_placed_online", how, en))).toEqual(["Paid by card", "Paid by bank app", "Paid online", "Paid by bank transfer"]);
    expect(detailWords("order_placed_online", "bank app", zh)).toBe("已用銀行應用程式付款");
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

  it("puts booking lines in the page's language and keeps names and times (DAN-157)", () => {
    expect(detailWords("booking_made", "0001: phone, party 3, 2026-12-17 19:00, T2", en)).toBe("0001: phone, party of 3, 2026-12-17 19:00, T2");
    expect(detailWords("booking_made", "0001: phone, party 3, 2026-12-17 19:00, T2", zh)).toBe("0001: 電話, 3 位, 2026-12-17 19:00, T2");
    expect(detailWords("booking_made", "0002: walk_in, party 2, 2026-12-17 19:00, no table", zh)).toBe("0002: 即場入座, 2 位, 2026-12-17 19:00, 未安排枱");
    expect(detailWords("booking_changed", "0001: party 4, 2026-12-17 20:00, 90 min", zh)).toBe("0001: 4 位, 2026-12-17 20:00, 90 分鐘");
    expect(detailWords("booking_cancelled", "0001: staff: Kitchen closed, sorry", en)).toBe("0001: by staff: Kitchen closed, sorry");
    expect(detailWords("booking_cancelled", "0001: guest", zh)).toBe("0001: 由客人");
    expect(detailWords("booking_moved", "0001: T1 to no table", zh)).toBe("0001: T1 至 未安排枱");
    expect(detailWords("booking_seated", "0001", zh)).toBe("0001");
  });

  it("says what changed in booking settings and seats (DAN-157)", () => {
    expect(detailWords("booking_settings", "online on", en)).toBe("Online bookings on");
    expect(detailWords("booking_settings", "online off", zh)).toBe("網上訂座：關");
    expect(detailWords("seats_changed", "T1: none to 4", en)).toBe("T1: not set to 4");
    expect(detailWords("seats_changed", "Window 2: 4 to none", zh)).toBe("Window 2：4 至 未設定");
  });

  it("names what was changed, in the page's language (DAN-211, text 93)", () => {
    expect(detailWords("ordering_changed", "collection:off", en, "en")).toBe("Collection: off");
    expect(detailWords("ordering_changed", "collection:off", zh, "zh-Hant")).toBe("\u81EA\u53D6\uFF1A\u95DC");
    expect(detailWords("ordering_changed", "deliveryFee:250,deliveryMinimum:none,table.card:on,deliveryArea:set,+3", en, "en")).toBe(
      "Delivery fee: \u00a32.50, Minimum order for delivery: not set, Table orders (Card): on, Delivery area: set, and 3 more",
    );
    expect(detailWords("ordering_changed", "somethingNew:on", en, "en")).toBe("somethingNew:on");
    expect(detailWords("shop_changed", "name,phone", en, "en")).toBe("Shop name, Phone");
    expect(detailWords("shop_kind_changed", "restaurant,table:on", en, "en")).toBe("Restaurant, Table service: on");
    // Who runs the shop (DAN-312).
    expect(detailWords("business_changed", "kind,legalName,companyNumber,registeredIn", en, "en")).toBe("Kind of business, Legal name, Company number, Where it is registered");
    expect(detailWords("business_changed", "registeredOffice,businessAddress,email,vatNumber", en, "en")).toBe("Registered office, Business address, Email for customers, VAT number");
    expect(detailWords("business_changed", "legalName,somethingNew", zh, "zh-Hant")).toBe("\u6CD5\u5B9A\u540D\u7A31\u3001somethingNew");
    expect(detailWords("charges_changed", "Service charge | Bag | +2", en, "en")).toBe("Service charge, Bag, and 2 more");
    expect(detailWords("category_added", "Mains | \u4E3B\u83DC", zh, "zh-Hant")).toBe("\u4E3B\u83DC");
    expect(detailWords("category_added", "Mains | \u4E3B\u83DC", en, "en")).toBe("Mains");
  });

  it("names an item with its number, in the page's language, with a new price or how many are left (DAN-211, text 93)", () => {
    const rice = "81 Egg fried rice | \u86CB\u7092\u98EF";
    expect(detailWords("dish_added", rice, en, "en")).toBe("81 Egg fried rice");
    expect(detailWords("dish_removed", rice, zh, "zh-Hant")).toBe("81 \u86CB\u7092\u98EF");
    expect(detailWords("dish_changed", `${rice} | 750 to 800`, en, "en")).toBe("81 Egg fried rice: \u00a37.50 to \u00a38.00");
    expect(detailWords("dish_changed", `${rice} | 750 to 800`, zh, "zh-Hant")).toBe("81 \u86CB\u7092\u98EF\uFF1A\u00a37.50 \u81F3 \u00a38.00");
    expect(detailWords("stock_set", "81 Egg fried rice |  | 5", zh, "zh-Hant")).toBe("81 Egg fried rice\uFF1A5");
    // A line from before, and the assistant's old sentence, stay as they are.
    expect(detailWords("dish_changed", "81 Egg fried rice", zh, "zh-Hant")).toBe("81 Egg fried rice");
    expect(detailWords("dish_added", "Added 81 Egg fried rice.", en, "en")).toBe("Added 81 Egg fried rice.");
  });
});
