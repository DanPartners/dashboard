import { describe, expect, it } from "vitest";
import { copyFor, english, messageForError, type CopyKey } from "./i18n";

const chinese = (key: CopyKey) => copyFor("zh-Hant", key);
import {
  copyToEveryDay,
  draftInput,
  draftProblem,
  END_TIMES,
  fromPreset,
  hoursLines,
  hoursProblem,
  hoursText,
  MENU_PRESETS,
  menusFor,
  minutesOf,
  newMenuPeriod,
  nextText,
  periodProblem,
  presetsLeft,
  readAgainIn,
  sortHours,
  START_TIMES,
  toDraft,
  type MenuPeriod,
  type ServingNext,
  type TimedMenu,
} from "./timed-menus";

const everyDay = (from: string, to: string): MenuPeriod[] => [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, from, to }));

const menu = (over: Partial<TimedMenu> = {}): TimedMenu => ({
  id: "m1",
  nameEn: "Breakfast",
  nameZh: "早餐",
  hours: everyDay("07:00", "11:30"),
  categories: ["c1"],
  ...over,
});

const next = (over: Partial<ServingNext> = {}): ServingNext => ({ at: "2026-12-17T12:00:00Z", time: "12:00", weekday: 4, daysAhead: 0, nameEn: "Lunch", nameZh: "午餐", ...over });

describe("a menu's hours (DAN-166)", () => {
  it("reads times on the clock, with 24:00 only as an end", () => {
    expect(minutesOf("07:30")).toBe(450);
    expect(minutesOf("24:00")).toBeNull();
    expect(minutesOf("24:00", true)).toBe(1440);
    expect(minutesOf("24:15", true)).toBeNull();
    expect(minutesOf("noon")).toBeNull();
  });

  it("offers starts to 23:45 and ends to 24:00, on the quarter hour", () => {
    expect(START_TIMES[0]).toBe("00:00");
    expect(START_TIMES.at(-1)).toBe("23:45");
    expect(START_TIMES).toHaveLength(96);
    expect(END_TIMES[0]).toBe("00:15");
    expect(END_TIMES.at(-1)).toBe("24:00");
    expect(END_TIMES).toHaveLength(96);
  });

  it("says what is wrong with a period, as the cloud would", () => {
    expect(periodProblem({ from: "07:00", to: "11:30" })).toBeNull();
    expect(periodProblem({ from: "17:00", to: "24:00" })).toBeNull();
    expect(periodProblem({ from: "12:00", to: "12:00" })).toBe("timedPeriodBackwards");
    expect(periodProblem({ from: "22:00", to: "02:00" })).toBe("timedPeriodBackwards");
    expect(periodProblem({ from: "12:10", to: "15:00" })).toBe("timedPeriodOffGrid");
  });

  it("needs hours, at most three periods a day, none over another", () => {
    expect(hoursProblem([])).toBe("timedNeedsHours");
    expect(hoursProblem(everyDay("07:00", "11:30"))).toBeNull();
    // One may start as another ends.
    expect(hoursProblem([{ weekday: 1, from: "12:00", to: "15:00" }, { weekday: 1, from: "15:00", to: "17:00" }])).toBeNull();
    expect(hoursProblem([{ weekday: 1, from: "12:00", to: "15:00" }, { weekday: 1, from: "14:45", to: "17:00" }])).toBe("timedOverlap");
    // The same hours on two days do not overlap.
    expect(hoursProblem([{ weekday: 1, from: "12:00", to: "15:00" }, { weekday: 2, from: "12:00", to: "15:00" }])).toBeNull();
    const four = ["06:00", "09:00", "12:00", "15:00"].map((from) => ({ weekday: 3, from, to: `${String(Number(from.slice(0, 2)) + 1).padStart(2, "0")}:00` }));
    expect(hoursProblem(four)).toBe("timedTooManyPeriods");
    expect(hoursProblem([{ weekday: 5, from: "22:00", to: "02:00" }])).toBe("timedPeriodBackwards");
  });

  it("adds lunch first, then dinner, then the morning, clear of the day's own hours", () => {
    expect(newMenuPeriod([], 1)).toEqual({ weekday: 1, from: "12:00", to: "15:00" });
    expect(newMenuPeriod([{ weekday: 1, from: "12:00", to: "15:00" }], 1)).toEqual({ weekday: 1, from: "17:00", to: "22:00" });
    // Hours over lunch and dinner leave the morning.
    expect(newMenuPeriod([{ weekday: 1, from: "11:30", to: "23:00" }], 1)).toEqual({ weekday: 1, from: "07:00", to: "11:30" });
    // Another day's hours are not in the way.
    expect(newMenuPeriod([{ weekday: 2, from: "12:00", to: "15:00" }], 1)).toEqual({ weekday: 1, from: "12:00", to: "15:00" });
  });

  it("copies one day's hours to every day", () => {
    const hours: MenuPeriod[] = [
      { weekday: 2, from: "07:00", to: "11:30" },
      { weekday: 2, from: "17:00", to: "22:00" },
      { weekday: 6, from: "09:00", to: "12:00" },
    ];
    const copied = copyToEveryDay(hours, 2);
    expect(copied).toHaveLength(14);
    expect(copied.filter((period) => period.weekday === 6)).toEqual([
      { weekday: 6, from: "07:00", to: "11:30" },
      { weekday: 6, from: "17:00", to: "22:00" },
    ]);
    expect(hoursProblem(copied)).toBeNull();
  });

  it("puts hours by weekday, then by start", () => {
    expect(sortHours([{ weekday: 2, from: "17:00", to: "24:00" }, { weekday: 1, from: "12:00", to: "15:00" }, { weekday: 2, from: "07:00", to: "11:00" }]).map((period) => `${period.weekday} ${period.from}`)).toEqual([
      "1 12:00",
      "2 07:00",
      "2 17:00",
    ]);
  });

  it("lists the weekdays that share the same hours in one line", () => {
    const hours = [...everyDay("07:00", "11:30").filter((period) => period.weekday <= 5), { weekday: 6, from: "08:00", to: "12:00" }, { weekday: 7, from: "08:00", to: "12:00" }];
    expect(hoursLines(hours)).toEqual([
      { first: 1, last: 5, periods: [{ from: "07:00", to: "11:30" }] },
      { first: 6, last: 7, periods: [{ from: "08:00", to: "12:00" }] },
    ]);
    expect(hoursText(hours, english)).toEqual(["Monday to Friday: 07:00 to 11:30", "Saturday to Sunday: 08:00 to 12:00"]);
    expect(hoursText(everyDay("07:00", "11:30"), english)).toEqual(["Every day: 07:00 to 11:30"]);
    // A day off between two runs keeps them apart; a day alone is named.
    expect(hoursText([{ weekday: 1, from: "12:00", to: "15:00" }, { weekday: 3, from: "12:00", to: "15:00" }], english)).toEqual(["Monday: 12:00 to 15:00", "Wednesday: 12:00 to 15:00"]);
    expect(hoursText([{ weekday: 5, from: "12:00", to: "15:00" }, { weekday: 5, from: "17:00", to: "24:00" }], english)).toEqual(["Friday: 12:00 to 15:00, 17:00 to 24:00"]);
    expect(hoursText(everyDay("07:00", "11:30"), chinese)).toEqual(["每日：07:00 至 11:30"]);
  });
});

describe("the menu editor (DAN-166)", () => {
  it("starts a new menu empty, and one saved with one name typed once", () => {
    expect(toDraft(null)).toEqual({ id: null, nameEn: "", nameZh: "", hours: [], categories: [] });
    expect(toDraft(menu({ nameEn: "Brunch", nameZh: "Brunch" }))).toMatchObject({ id: "m1", nameEn: "Brunch", nameZh: "" });
    expect(toDraft(menu())).toMatchObject({ nameEn: "Breakfast", nameZh: "早餐" });
  });

  it("starts from a ready-made menu: both names, and its hours on every day", () => {
    const draft = fromPreset(MENU_PRESETS[1], { ...toDraft(null), categories: ["c2"] });
    expect(draft).toMatchObject({ id: null, nameEn: "Lunch", nameZh: "午餐", categories: ["c2"] });
    expect(draft.hours).toEqual(everyDay("12:00", "15:00"));
    expect(draftProblem(draft, [])).toBeNull();
  });

  it("offers only the ready-made menus the shop does not have", () => {
    expect(presetsLeft([]).map((preset) => preset.nameEn)).toEqual(["Breakfast", "Lunch", "Dinner"]);
    expect(presetsLeft([menu({ nameEn: "breakfast" })]).map((preset) => preset.nameEn)).toEqual(["Lunch", "Dinner"]);
  });

  it("holds a save until the menu has a name no other has, and hours", () => {
    const draft = { ...toDraft(null), hours: everyDay("12:00", "15:00") };
    expect(draftProblem(draft, [])).toBe("timedNeedsName");
    expect(draftProblem({ ...draft, nameZh: "午餐" }, [])).toBeNull();
    expect(draftProblem({ ...draft, nameEn: "x".repeat(41) }, [])).toBe("timedNameTooLong");
    expect(draftProblem({ ...draft, nameEn: " BREAKFAST " }, [menu()])).toBe("errMenuNameTaken");
    // Its own name is not another's.
    expect(draftProblem({ ...draft, id: "m1", nameEn: "Breakfast" }, [menu()])).toBeNull();
    expect(draftProblem({ ...draft, nameEn: "Lunch", hours: [] }, [])).toBe("timedNeedsHours");
  });

  it("sends the names trimmed and the hours in order", () => {
    expect(draftInput({ id: null, nameEn: " Lunch ", nameZh: "", hours: [{ weekday: 2, from: "12:00", to: "15:00" }, { weekday: 1, from: "12:00", to: "15:00" }], categories: ["c1"] })).toEqual({
      id: null,
      nameEn: "Lunch",
      nameZh: "",
      hours: [{ weekday: 1, from: "12:00", to: "15:00" }, { weekday: 2, from: "12:00", to: "15:00" }],
      categories: ["c1"],
    });
  });
});

describe("what is served (DAN-166)", () => {
  it("lists the menus a category is on; none means all day", () => {
    const menus = [menu(), menu({ id: "m2", nameEn: "Lunch", categories: ["c1", "c2"] })];
    expect(menusFor("c1", menus).map((entry) => entry.nameEn)).toEqual(["Breakfast", "Lunch"]);
    expect(menusFor("c2", menus).map((entry) => entry.nameEn)).toEqual(["Lunch"]);
    expect(menusFor("c3", menus)).toEqual([]);
  });

  it("says when the next menu starts: today, tomorrow, or on a weekday", () => {
    expect(nextText(next(), english, "en")).toBe("Next: Lunch at 12:00.");
    expect(nextText(next({ daysAhead: 1 }), english, "en")).toBe("Next: Lunch tomorrow at 12:00.");
    expect(nextText(next({ daysAhead: 3, weekday: 7 }), english, "en")).toBe("Next: Lunch on Sunday at 12:00.");
    expect(nextText(next({ daysAhead: 3, weekday: 7 }), chinese, "zh-Hant")).toBe("下一個餐牌：午餐，星期日 12:00。");
  });

  it("reads again a second after what is served changes, in five seconds to five minutes", () => {
    const now = Date.parse("2026-12-17T11:00:00Z");
    expect(readAgainIn("2026-12-17T11:02:00Z", now)).toBe(121_000);
    expect(readAgainIn("2026-12-17T11:30:00Z", now)).toBe(300_000);
    expect(readAgainIn("2026-12-17T10:59:00Z", now)).toBe(5_000);
    expect(readAgainIn(null, now)).toBe(300_000);
    expect(readAgainIn("soon", now)).toBe(300_000);
    // Read for that moment already and the cloud still names it: this device's clock runs ahead, so once a minute.
    expect(readAgainIn("2026-12-17T10:59:00Z", now, "2026-12-17T10:59:00Z")).toBe(60_000);
    expect(readAgainIn("2026-12-17T11:02:00Z", now, "2026-12-17T11:02:00Z")).toBe(121_000);
    expect(readAgainIn("2026-12-17T11:02:00Z", now, "2026-12-17T10:59:00Z")).toBe(121_000);
  });

  it("words the cloud's refusals", () => {
    expect(messageForError("menu_name_taken", english)).toBe("Another menu already has that name. Type another.");
    expect(messageForError("menu_category", english)).toBe("A chosen category is no longer on the menu. Choose again.");
    // The hours are checked here first; should the cloud still refuse them, its own words are shown.
    expect(messageForError("bad_menu_hours", english, "Two of the menu's periods overlap. 餐牌有兩個時段重疊。")).toBe("Two of the menu's periods overlap. 餐牌有兩個時段重疊。");
  });
});
