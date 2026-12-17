import { primaryName } from "./format";
import { graphql } from "./graphql-client";
import type { CopyKey } from "./i18n";

/**
 * Menus by time of day (RK, 17 Dec 2026, DAN-166), on Dan Pro. The owner
 * makes menus on the Menu page (Breakfast, Lunch, Dinner, or their own
 * names), gives each its hours for each weekday, and ticks the categories it
 * serves.
 *
 * - A category can be on more than one menu, and is served while any of them
 *   is. A category on no menu is served all day. An item follows its
 *   category and keeps one price.
 * - Guests see and can order only what is served now. The cloud keeps the
 *   time (UK time) and checks it again as an order is sent.
 * - Staff are not held to the hours: New order shows everything, marks what
 *   is not served now, and can still add it.
 * - Up to 8 menus, 3 periods a weekday, on the quarter hour. A period ends
 *   at 24:00 at the latest, so a menu past midnight is two periods.
 * - The hours never open or close the shop: that is the Open switch.
 * - On Dan Basic the menus are kept but not used.
 *
 * Not part of DanClient: the menus are the cloud's, like the kitchen.
 */

export const MAX_TIMED_MENUS = 8;
/** Periods a menu may have on one weekday. */
export const MAX_MENU_PERIODS = 3;
/** A menu's name, in characters, in each language. */
export const MAX_MENU_NAME = 40;

/** When a menu is served on a weekday: from `from` up to, not including, `to`. */
export type MenuPeriod = {
  /** 1 Monday to 7 Sunday. */
  weekday: number;
  /** "HH:MM", UK time, on the quarter hour. */
  from: string;
  /** After `from`; "24:00" is the end of the day. */
  to: string;
};

export type TimedMenu = {
  id: string;
  nameEn: string;
  nameZh: string;
  hours: MenuPeriod[];
  /** The categories it serves, by id. */
  categories: string[];
};

/** When ordering starts again, while nothing is being served. */
export type ServingNext = {
  at: string;
  /** "HH:MM" in UK time. */
  time: string;
  weekday: number;
  /** 0 for today in UK time, 1 for tomorrow. */
  daysAhead: number;
  nameEn: string;
  nameZh: string;
};

export type TimedMenus = {
  menus: TimedMenu[];
  /** In use: Dan Pro, with a menu made. */
  on: boolean;
  /** The menus being served now, by id. */
  serving: string[];
  /** The categories guests cannot order from now, by id. Staff still can. */
  notServed: string[];
  /** Guests can order nothing now because of the hours. */
  nothing: boolean;
  next: ServingNext | null;
  /** When what is served next changes: read again then. */
  changesAt: string | null;
};

export type TimedMenuInput = {
  id: string | null;
  nameEn: string;
  nameZh: string;
  hours: MenuPeriod[];
  categories: string[];
};

type Cloud = { url: string; token: string };

const FIELDS = "on serving notServed nothing changesAt next { at time weekday daysAhead nameEn nameZh } menus { id nameEn nameZh categories hours { weekday from to } }";

/** Anyone signed in, on any plan: the menus, and what is served now. */
export async function getTimedMenus(cloud: Cloud): Promise<TimedMenus> {
  return (await graphql<{ timedMenus: TimedMenus }>(cloud.url, `query { timedMenus { ${FIELDS} } }`, {}, { token: cloud.token })).timedMenus;
}

/** Owner only, on Dan Pro. A new menu, or a change to one (with `id`): the whole menu each time. */
export async function saveTimedMenu(cloud: Cloud, input: TimedMenuInput): Promise<TimedMenus> {
  return (await graphql<{ saveTimedMenu: TimedMenus }>(cloud.url, `mutation($i: TimedMenuInput!) { saveTimedMenu(input: $i) { ${FIELDS} } }`, { i: input }, { token: cloud.token })).saveTimedMenu;
}

/** Owner only, on Dan Pro. Its categories are served all day again unless another menu has them. */
export async function removeTimedMenu(cloud: Cloud, id: string): Promise<TimedMenus> {
  return (await graphql<{ removeTimedMenu: TimedMenus }>(cloud.url, `mutation($id: String!) { removeTimedMenu(id: $id) { ${FIELDS} } }`, { id }, { token: cloud.token })).removeTimedMenu;
}

// ------------------------------------------------------------------ hours

const DAY = 24 * 60;

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** "HH:MM" as minutes into the day. "24:00" only as an end. */
export function minutesOf(time: string, end = false): number | null {
  const found = /^(\d{2}):(\d{2})$/.exec(time);
  if (!found) return null;
  const [hour, minute] = [Number(found[1]), Number(found[2])];
  if (hour === 24) return end && minute === 0 ? DAY : null;
  return hour < 24 && minute < 60 ? hour * 60 + minute : null;
}

const quarters = (first: number, last: number) => {
  const times: string[] = [];
  for (let minute = first; minute <= last; minute += 15) times.push(clock(minute));
  return times;
};

/** When a period can start: "00:00" to "23:45". */
export const START_TIMES = quarters(0, DAY - 15);
/** When a period can end: "00:15" to "24:00". */
export const END_TIMES = quarters(15, DAY);

/** By weekday, then by start: the order the cloud keeps. */
export function sortHours(hours: MenuPeriod[]): MenuPeriod[] {
  return [...hours].sort((a, b) => a.weekday - b.weekday || (minutesOf(a.from) ?? 0) - (minutesOf(b.from) ?? 0));
}

/** What is wrong with one period, as the cloud would say; null when it is fine. */
export function periodProblem(period: Pick<MenuPeriod, "from" | "to">): CopyKey | null {
  const from = minutesOf(period.from);
  const to = minutesOf(period.to, true);
  if (from === null || to === null || from % 15 !== 0 || to % 15 !== 0) return "timedPeriodOffGrid";
  if (to <= from) return "timedPeriodBackwards";
  return null;
}

/** What is wrong with a menu's hours; null when the cloud would take them. */
export function hoursProblem(hours: MenuPeriod[]): CopyKey | null {
  if (hours.length === 0) return "timedNeedsHours";
  for (const period of hours) {
    const problem = periodProblem(period);
    if (problem) return problem;
  }
  for (let weekday = 1; weekday <= 7; weekday += 1) {
    const day = sortHours(hours.filter((period) => period.weekday === weekday));
    if (day.length > MAX_MENU_PERIODS) return "timedTooManyPeriods";
    // One may start as another ends; it may not start before.
    if (day.some((period, index) => index > 0 && (minutesOf(period.from) ?? 0) < (minutesOf(day[index - 1].to, true) ?? 0))) return "timedOverlap";
  }
  return null;
}

const NEW_PERIODS: [string, string][] = [
  ["12:00", "15:00"],
  ["17:00", "22:00"],
  ["07:00", "11:30"],
];

/** The hours Add hours puts on a weekday: the first of lunch, dinner and the morning that is clear of the day's own. */
export function newMenuPeriod(hours: MenuPeriod[], weekday: number): MenuPeriod {
  const day = hours.filter((period) => period.weekday === weekday);
  const clear = ([from, to]: [string, string]) =>
    day.every((period) => (minutesOf(to, true) ?? 0) <= (minutesOf(period.from) ?? 0) || (minutesOf(from) ?? 0) >= (minutesOf(period.to, true) ?? 0));
  const [from, to] = NEW_PERIODS.find(clear) ?? NEW_PERIODS[0];
  return { weekday, from, to };
}

/** One weekday's hours on all seven. */
export function copyToEveryDay(hours: MenuPeriod[], weekday: number): MenuPeriod[] {
  const day = hours.filter((period) => period.weekday === weekday);
  return [1, 2, 3, 4, 5, 6, 7].flatMap((to) => day.map((period) => ({ ...period, weekday: to })));
}

/**
 * A menu's hours for a list: the weekdays that share the same hours, in one
 * line. `days` is the first and last weekday of a run (1 to 7), or the same
 * twice for one day; a weekday with no hours has no line.
 */
export function hoursLines(hours: MenuPeriod[]): { first: number; last: number; periods: { from: string; to: string }[] }[] {
  const sorted = sortHours(hours);
  const lines: { first: number; last: number; periods: { from: string; to: string }[]; key: string }[] = [];
  for (let weekday = 1; weekday <= 7; weekday += 1) {
    const periods = sorted.filter((period) => period.weekday === weekday).map(({ from, to }) => ({ from, to }));
    if (periods.length === 0) continue;
    const key = periods.map((period) => `${period.from}-${period.to}`).join(",");
    const before = lines[lines.length - 1];
    if (before && before.key === key && before.last === weekday - 1) before.last = weekday;
    else lines.push({ first: weekday, last: weekday, periods, key });
  }
  return lines.map(({ first, last, periods }) => ({ first, last, periods }));
}

/** The weekdays' names, Monday first. */
export const WEEKDAY_NAMES: CopyKey[] = ["bookingsMonday", "bookingsTuesday", "bookingsWednesday", "bookingsThursday", "bookingsFriday", "bookingsSaturday", "bookingsSunday"];

/** A menu's hours in words, a part for each run of weekdays: "Monday to Friday: 07:00 to 11:30". */
export function hoursText(hours: MenuPeriod[], t: (key: CopyKey) => string): string[] {
  const day = (weekday: number) => t(WEEKDAY_NAMES[weekday - 1]);
  return hoursLines(hours).map(({ first, last, periods }) => {
    const days = first === 1 && last === 7 ? t("timedEveryDay") : first === last ? day(first) : t("timedDays").replace("{first}", day(first)).replace("{last}", day(last));
    const times = periods.map((period) => t("timedPeriod").replace("{from}", period.from).replace("{to}", period.to)).join(", ");
    return t("timedDaysTimes").replace("{days}", days).replace("{times}", times);
  });
}

// ------------------------------------------------------------------ the editor

/** Ready-made menus to start a new one from: the names in both languages, every day. */
export const MENU_PRESETS: { nameEn: string; nameZh: string; from: string; to: string }[] = [
  { nameEn: "Breakfast", nameZh: "早餐", from: "07:00", to: "11:30" },
  { nameEn: "Lunch", nameZh: "午餐", from: "12:00", to: "15:00" },
  { nameEn: "Dinner", nameZh: "晚餐", from: "17:00", to: "22:00" },
];

/** A menu as the editor holds it: no id for a new one. */
export type MenuDraft = { id: string | null; nameEn: string; nameZh: string; hours: MenuPeriod[]; categories: string[] };

export function toDraft(menu: TimedMenu | null): MenuDraft {
  if (!menu) return { id: null, nameEn: "", nameZh: "", hours: [], categories: [] };
  // One name used for both languages is typed once.
  return { id: menu.id, nameEn: menu.nameEn, nameZh: menu.nameZh === menu.nameEn ? "" : menu.nameZh, hours: sortHours(menu.hours), categories: [...menu.categories] };
}

/** A new menu from a ready-made one: its names, and its hours on every day. */
export function fromPreset(preset: (typeof MENU_PRESETS)[number], draft: MenuDraft): MenuDraft {
  return { ...draft, nameEn: preset.nameEn, nameZh: preset.nameZh, hours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, from: preset.from, to: preset.to })) };
}

/** The ready-made menus the shop does not have yet, by English name in any capitals. */
export function presetsLeft(menus: TimedMenu[]) {
  const used = new Set(menus.map((menu) => menu.nameEn.trim().toLowerCase()));
  return MENU_PRESETS.filter((preset) => !used.has(preset.nameEn.toLowerCase()));
}

/** What stops a menu being saved, as the cloud would say; null when it can go. */
export function draftProblem(draft: MenuDraft, menus: TimedMenu[]): CopyKey | null {
  const nameEn = draft.nameEn.trim();
  const nameZh = draft.nameZh.trim();
  if (!nameEn && !nameZh) return "timedNeedsName";
  if ([...nameEn].length > MAX_MENU_NAME || [...nameZh].length > MAX_MENU_NAME) return "timedNameTooLong";
  // The cloud compares the English name, which is the other one when only that is given.
  const name = (nameEn || nameZh).toLowerCase();
  if (menus.some((menu) => menu.id !== draft.id && menu.nameEn.toLowerCase() === name)) return "errMenuNameTaken";
  return hoursProblem(draft.hours);
}

export function draftInput(draft: MenuDraft): TimedMenuInput {
  return { id: draft.id, nameEn: draft.nameEn.trim(), nameZh: draft.nameZh.trim(), hours: sortHours(draft.hours), categories: draft.categories };
}

// ------------------------------------------------------------------ what is served

/** The menus a category is on, in the owner's order. None: it is served all day. */
export function menusFor(categoryId: string, menus: TimedMenu[]): TimedMenu[] {
  return menus.filter((menu) => menu.categories.includes(categoryId));
}

/** The words for when the next menu starts: today, tomorrow, or on a weekday. */
export function nextWords(next: ServingNext): "timedNextToday" | "timedNextTomorrow" | "timedNextDay" {
  if (next.daysAhead <= 0) return "timedNextToday";
  return next.daysAhead === 1 ? "timedNextTomorrow" : "timedNextDay";
}

/** "Next: Lunch at 12:00.", with tomorrow or the weekday when it is not today. The menu's name in the page's language. */
export function nextText(next: ServingNext, t: (key: CopyKey) => string, locale: string): string {
  return t(nextWords(next))
    .replace("{name}", primaryName(next.nameEn, next.nameZh, locale))
    .replace("{day}", t(WEEKDAY_NAMES[Math.min(7, Math.max(1, next.weekday)) - 1]))
    .replace("{time}", next.time);
}

/**
 * How long until the menus are read again: at the moment what is served
 * changes, and at least every 5 minutes. `readFor`: the moment they were last
 * read again for. The cloud still naming it means this device's clock runs
 * ahead of the cloud's, so it asks once a minute until the moment passes
 * there, and not every few seconds.
 */
export function readAgainIn(changesAt: string | null, now: number, readFor: string | null = null): number {
  const most = 5 * 60_000;
  if (!changesAt) return most;
  const at = Date.parse(changesAt);
  if (Number.isNaN(at)) return most;
  // A second after, so the cloud's clock has passed it too; never sooner than five seconds.
  const wait = Math.min(most, Math.max(5_000, at - now + 1_000));
  return changesAt === readFor ? Math.max(wait, 60_000) : wait;
}

// ------------------------------------------------------------------ the live channel

type Listener = () => void;
const listeners = new Set<Listener>();

/** The menu changed (the live channel's `catalog`), or changes may have been missed: what is served is read again. */
export function tellTimedMenus() {
  for (const listener of [...listeners]) listener();
}

export function onTimedMenus(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
