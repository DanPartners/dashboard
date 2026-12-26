import { dayKey, formatClock } from "./format";
import { graphql } from "./graphql-client";
import type { CopyKey } from "./i18n";
import type { Sitting } from "./floor";

/**
 * Table bookings (RK, 15 Dec 2026, DAN-157), on Dan Pro with table service
 * on. Staff add phone bookings and walk-ins; guests book on the ordering
 * site. Dan picks each booking's table and staff can move it. A booking
 * holds its table from its start for its length while it is booked or
 * seated. Times come from the cloud in UTC and are shown, chosen and grouped
 * by day in London time.
 *
 * Not part of DanClient: bookings are the cloud's, like the kitchen.
 */

export const BOOKINGS_ROUTE = "/shop/bookings";
/** Up to 3 periods on one weekday. */
export const MAX_PERIODS = 3;
export const MAX_CLOSED = 60;
export const MAX_PARTY = 30;

export type BookingState = "booked" | "seated" | "cancelled" | "no_show";
export type BookingSource = "online" | "phone" | "walk_in";

export type BookingStep = { by: string; action: string; detail: string; at: string };

export type Booking = {
  id: string;
  /** Shown as four digits, "0042". */
  number: number;
  name: string;
  phone: string;
  email: string | null;
  party: number;
  /** RFC 3339, UTC. */
  start: string;
  minutes: number;
  /** None: no table yet (a party larger than every table). */
  tableId: string | null;
  note: string | null;
  source: BookingSource;
  state: BookingState;
  cancelledBy: "guest" | "staff" | null;
  reason: string | null;
  /** Staff have seen it (online bookings start unseen). */
  seen: boolean;
  language: string;
  /** The guest's last email did not go. */
  emailFailed: boolean;
  /** The guest's details were cleared after 90 days. */
  forgotten: boolean;
  madeBy: string;
  madeAt: string;
  seatedAt: string | null;
  /** Staff pressed Finished (DAN-211, text 43): the state stays seated, and the table is held no longer. */
  finishedAt?: string | null;
  cancelledAt: string | null;
  changedAt: string | null;
  history: BookingStep[];
};

/** When guests can start a booking on a weekday (1 Monday to 7 Sunday), London time, `to` the last start. */
export type BookingPeriod = { weekday: number; from: string; to: string };

export type BookingSettings = {
  online: boolean;
  hours: BookingPeriod[];
  /** Closed dates, YYYY-MM-DD. */
  closed: string[];
  minutes: number;
  every: 15 | 30;
  daysAhead: number;
  noticeMinutes: number;
  largestParty: number;
  /** Guests are offered booking now. */
  offered: boolean;
  /** What stops guests booking: table_off, no_hours, no_seats. */
  problems: string[];
};

export type BookingSettingsInput = Omit<BookingSettings, "offered" | "problems">;

/** The table Dan would give (none when no table with enough seats is free) and the tables held then. */
/** `busy`: the tables in use at this moment, whatever time was asked for (DAN-211, text 24). */
export type BookingPick = { tableId: string | null; held: string[]; busy?: string[] };

export type BookingInput = {
  name: string;
  phone: string;
  email?: string | null;
  party: number;
  /** RFC 3339. */
  start: string;
  minutes?: number | null;
  tableId?: string | null;
  note?: string | null;
};

type Cloud = { url: string; token: string };

const BOOKING = "id number name phone email party start minutes tableId note source state cancelledBy reason seen language emailFailed forgotten madeBy madeAt seatedAt finishedAt cancelledAt changedAt history { by action detail at }";
const SETTINGS = "online hours { weekday from to } closed minutes every daysAhead noticeMinutes largestParty offered problems";

// ------------------------------------------------------------------ the cloud

/** The bookings starting on `days` London days from `day` (YYYY-MM-DD). */
export async function getBookings(cloud: Cloud, day: string, days = 1): Promise<Booking[]> {
  const data = await graphql<{ bookings: Booking[] }>(cloud.url, `query($day: String!, $days: Int!) { bookings(day: $day, days: $days) { ${BOOKING} } }`, { day, days }, { token: cloud.token });
  return data.bookings;
}

/** The table Dan would give a party then; `except` leaves out a booking being changed. */
export async function getBookingPick(cloud: Cloud, party: number, start: string, minutes: number, except?: string): Promise<BookingPick> {
  const data = await graphql<{ bookingPick: BookingPick }>(
    cloud.url,
    "query($party: Int!, $start: String!, $minutes: Int!, $except: ID) { bookingPick(party: $party, start: $start, minutes: $minutes, except: $except) { tableId held busy } }",
    { party, start, minutes, except: except ?? null },
    { token: cloud.token },
  );
  return data.bookingPick;
}

/** Online bookings staff have not seen yet, and bookings a guest cancelled (DAN-211, text 43). */
export async function getBookingsUnseen(cloud: Cloud): Promise<{ count: number; newest: number | null }> {
  const data = await graphql<{ bookingsUnseen: number; bookingsUnseenNewest: number | null }>(
    cloud.url,
    "{ bookingsUnseen bookingsUnseenNewest }",
    {},
    { token: cloud.token },
  );
  return { count: data.bookingsUnseen, newest: data.bookingsUnseenNewest };
}

/** Bookings still to come today and after. */
export async function getBookingsAhead(cloud: Cloud): Promise<number> {
  return (await graphql<{ bookingsAhead: number }>(cloud.url, "{ bookingsAhead }", {}, { token: cloud.token })).bookingsAhead;
}

/** The London day (YYYY-MM-DD) of the first booking still to come, or null (DAN-211, text 43). */
export async function getBookingsNextDay(cloud: Cloud): Promise<string | null> {
  return (await graphql<{ bookingsNextDay: string | null }>(cloud.url, "{ bookingsNextDay }", {}, { token: cloud.token })).bookingsNextDay;
}

async function act(cloud: Cloud, field: string, args: string, params: string, variables: Record<string, unknown>): Promise<Booking> {
  const data = await graphql<Record<string, Booking>>(cloud.url, `mutation(${params}) { ${field}(${args}) { ${BOOKING} } }`, variables, { token: cloud.token });
  return data[field];
}

/** `sendKey` (DAN-211, text 57): the press's own key. The same key again answers with the booking it made, and sends no second email. */
export function makeBooking(cloud: Cloud, input: BookingInput, sendKey?: string): Promise<Booking> {
  return act(cloud, "makeBooking", "input: $input, sendKey: $sendKey", "$input: BookingInput!, $sendKey: String", { input, sendKey: sendKey ?? null });
}

/**
 * Seated now at a free table (Dan's pick, or `tableId`), which opens. At a table that is still open the party keeps
 * its bill or starts a new one (`sitting`, DAN-275); nothing said is as before. With `sendKey`, pressed twice seats
 * one party (DAN-211, text 57).
 */
export function walkIn(cloud: Cloud, party: number, name?: string | null, tableId?: string | null, sitting?: Sitting, sendKey?: string): Promise<Booking> {
  const base = { party, name: name ?? null, tableId: tableId ?? null, sendKey: sendKey ?? null };
  if (sitting) {
    return act(cloud, "walkIn", "party: $party, name: $name, tableId: $tableId, sitting: $sitting, sendKey: $sendKey", "$party: Int!, $name: String, $tableId: ID, $sitting: Sitting, $sendKey: String", { ...base, sitting });
  }
  return act(cloud, "walkIn", "party: $party, name: $name, tableId: $tableId, sendKey: $sendKey", "$party: Int!, $name: String, $tableId: ID, $sendKey: String", base);
}

export function changeBooking(cloud: Cloud, id: string, input: BookingInput): Promise<Booking> {
  return act(cloud, "changeBooking", "id: $id, input: $input", "$id: ID!, $input: BookingInput!", { id, input });
}

export function moveBooking(cloud: Cloud, id: string, tableId: string): Promise<Booking> {
  return act(cloud, "moveBooking", "id: $id, tableId: $tableId", "$id: ID!, $tableId: ID!", { id, tableId });
}

export function seatBooking(cloud: Cloud, id: string, sitting?: Sitting): Promise<Booking> {
  if (sitting) return act(cloud, "seatBooking", "id: $id, sitting: $sitting", "$id: ID!, $sitting: Sitting", { id, sitting });
  return act(cloud, "seatBooking", "id: $id", "$id: ID!", { id });
}

export function cancelBooking(cloud: Cloud, id: string, reason: string): Promise<Booking> {
  return act(cloud, "cancelBooking", "id: $id, reason: $reason", "$id: ID!, $reason: String!", { id, reason });
}

/**
 * Sends the email that fits the booking as it stands, once more (DAN-211,
 * text 53). Answers the booking: `emailFailed` still true means that it did
 * not go this time either. Refused for a booking without an address, and for
 * a party that is seated or missed.
 */
export function sendBookingEmail(cloud: Cloud, id: string): Promise<Booking> {
  return act(cloud, "sendBookingEmail", "id: $id", "$id: ID!", { id });
}

/** "Send the email again" stands beside "Email not sent", not for a party that is seated or missed. */
export function canSendEmailAgain(booking: Pick<Booking, "state" | "emailFailed" | "email">): boolean {
  return booking.emailFailed && Boolean(booking.email) && booking.state !== "seated" && booking.state !== "no_show";
}

export function noShowBooking(cloud: Cloud, id: string): Promise<Booking> {
  return act(cloud, "noShowBooking", "id: $id", "$id: ID!", { id });
}

/** Ends a seated booking now: it holds its table no longer, and nobody is emailed (DAN-211, text 43). */
export function finishBooking(cloud: Cloud, id: string): Promise<Booking> {
  return act(cloud, "finishBooking", "id: $id", "$id: ID!", { id });
}

/** Puts a seated booking, or a no-show on its own day, back to Booked, without an email (DAN-211, text 43). */
export function restoreBooking(cloud: Cloud, id: string): Promise<Booking> {
  return act(cloud, "restoreBooking", "id: $id", "$id: ID!", { id });
}

/** Marks every online booking seen; answers how many were not. */
export async function markBookingsSeen(cloud: Cloud): Promise<number> {
  return (await graphql<{ markBookingsSeen: number }>(cloud.url, "mutation { markBookingsSeen }", {}, { token: cloud.token })).markBookingsSeen;
}

export async function getBookingSettings(cloud: Cloud): Promise<BookingSettings> {
  return (await graphql<{ bookingSettings: BookingSettings }>(cloud.url, `{ bookingSettings { ${SETTINGS} } }`, {}, { token: cloud.token })).bookingSettings;
}

/** Owner only. The whole setting, as it should be now. */
export async function setBookingSettings(cloud: Cloud, input: BookingSettingsInput): Promise<BookingSettings> {
  const data = await graphql<{ setBookingSettings: BookingSettings }>(
    cloud.url,
    `mutation($input: BookingSettingsInput!) { setBookingSettings(input: $input) { ${SETTINGS} } }`,
    { input },
    { token: cloud.token },
  );
  return data.setBookingSettings;
}

/** The setting as Save sends it. */
export function settingsInput(settings: BookingSettings): BookingSettingsInput {
  const { online, hours, closed, minutes, every, daysAhead, noticeMinutes, largestParty } = settings;
  return { online, hours: hours.map(({ weekday, from, to }) => ({ weekday, from, to })), closed: [...closed], minutes, every, daysAhead, noticeMinutes, largestParty };
}

// ------------------------------------------------------------------ days and times

/** The London day of `now`, YYYY-MM-DD. */
export function londonDay(now: Date): string {
  return dayKey(now);
}

/**
 * The days the floor plan loads bookings for: from yesterday, so one that
 * started before midnight still shows on its tile and in its table's menu,
 * to tomorrow, so one just after midnight shows from two hours before.
 */
export function floorWindow(now: Date): { day: string; days: number } {
  return { day: addDays(londonDay(now), -1), days: 3 };
}

/** `day` (YYYY-MM-DD) moved by `n` calendar days. */
export function addDays(day: string, n: number): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + n)).toISOString().slice(0, 10);
}

/**
 * The moment a London day (YYYY-MM-DD) and clock ("19:00") name, as the
 * cloud takes it. London is an hour ahead of UTC in summer and level in
 * winter: a time the clocks repeat is the first of the two, and a time they
 * skip is taken an hour on.
 */
export function londonStart(day: string, time: string): string {
  const [year, month, date] = day.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const asUtc = Date.UTC(year, month - 1, date, hour, minute);
  for (const ahead of [60, 0]) {
    const at = new Date(asUtc - ahead * 60_000);
    if (dayKey(at) === day && formatClock(at) === time) return at.toISOString();
  }
  return new Date(asUtc).toISOString();
}

/** An RFC 3339 time as a London clock, "19:00". */
export function londonTime(iso: string): string {
  return formatClock(new Date(iso));
}

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Every start time on the grid, "00:00" to "23:45" (or "23:30"). */
export function timeChoices(every: 15 | 30): string[] {
  const choices: string[] = [];
  for (let minute = 0; minute < 24 * 60; minute += every) choices.push(clock(minute));
  return choices;
}

const minutesOf = (time: string) => {
  const found = /^(\d{2}):(\d{2})$/.exec(time);
  if (!found) return null;
  const [hour, minute] = [Number(found[1]), Number(found[2])];
  return hour < 24 && minute < 60 ? hour * 60 + minute : null;
};

/** What is wrong with a period's first and last start, as the cloud would say; null when it is fine. */
export function periodProblem(from: string, to: string, every: 15 | 30): CopyKey | null {
  const first = minutesOf(from);
  const last = minutesOf(to);
  if (first === null || last === null || first % every !== 0 || last % every !== 0) return "bookingPeriodOffGrid";
  if (last <= first) return "bookingPeriodBackwards";
  return null;
}

/**
 * Hours moved onto a new grid when "Times every" changes, so the setting
 * still saves: each time rounds down, and a last start that meets its first
 * moves one step later. A period that still cannot fit shows its problem.
 */
export function snapPeriods(hours: BookingPeriod[], every: 15 | 30): BookingPeriod[] {
  return hours.map((period) => {
    const first = minutesOf(period.from);
    const last = minutesOf(period.to);
    if (first === null || last === null) return period;
    const from = first - (first % every);
    let to = last - (last % every);
    if (to <= from) to = from + every;
    return { weekday: period.weekday, from: clock(from), to: to < 24 * 60 ? clock(to) : period.to };
  });
}

const NEW_PERIODS: [string, string][] = [
  ["17:00", "21:00"],
  ["12:00", "14:00"],
  ["09:00", "11:00"],
];

/** The hours Add hours puts on a weekday: dinner, then lunch, then the morning, whichever that day lacks. */
export function newPeriod(hours: BookingPeriod[], weekday: number): BookingPeriod {
  const used = hours.filter((period) => period.weekday === weekday).map((period) => period.from);
  const [from, to] = NEW_PERIODS.find(([start]) => !used.includes(start)) ?? NEW_PERIODS[0];
  return { weekday, from, to };
}

// ------------------------------------------------------------------ a day's list

const STILL_ON: BookingState[] = ["booked", "seated"];

/** A day's bookings by start; cancelled and no-shows after the rest. */
export function sortForDay(list: Booking[]): Booking[] {
  const rank = (booking: Booking) => (STILL_ON.includes(booking.state) ? 0 : 1);
  return [...list].sort((a, b) => rank(a) - rank(b) || a.start.localeCompare(b.start) || a.number - b.number);
}

/** Bookings and guests still on (booked or seated). */
export function dayTotals(list: Booking[]): { bookings: number; guests: number } {
  const on = list.filter((booking) => STILL_ON.includes(booking.state));
  return { bookings: on.length, guests: on.reduce((sum, booking) => sum + booking.party, 0) };
}

/** A booking's number as staff say it: "0042". */
export function bookingLabel(number: number): string {
  return String(number).padStart(4, "0");
}

// ------------------------------------------------------------------ on the floor plan

const MINUTE = 60_000;
/** A tile shows a booking from two hours before its start (Review Focus 3: across midnight too)… */
const AHEAD_MS = 120 * MINUTE;
/** …until half an hour after it, as late. */
const LATE_MS = 30 * MINUTE;

const startOf = (booking: Pick<Booking, "start">) => new Date(booking.start).getTime();
/** Booked or seated, and not finished: a finished booking keeps the state seated and holds nothing (DAN-211, text 43). */
const holdsTable = (booking: Pick<Booking, "state" | "finishedAt">) => STILL_ON.includes(booking.state) && !booking.finishedAt;
const holdsAt = (booking: Booking, at: number) => holdsTable(booking) && startOf(booking) <= at && at < startOf(booking) + booking.minutes * MINUTE;

/**
 * What a table's tile says of its bookings: the earliest `booked` one on it
 * starting within two hours, or started up to half an hour ago (`late`).
 */
export function tileBooking(list: Booking[], tableId: string, now: Date): { booking: Booking; late: boolean } | null {
  const at = now.getTime();
  const next = list
    .filter((booking) => booking.tableId === tableId && booking.state === "booked" && startOf(booking) - at <= AHEAD_MS && at - startOf(booking) <= LATE_MS)
    .sort((a, b) => startOf(a) - startOf(b) || a.number - b.number)[0];
  return next ? { booking: next, late: at > startOf(next) } : null;
}

/**
 * A table's bookings in its menu: booked and seated ones on it that start
 * later today, still hold it now, or show on its tile (one just after
 * midnight), by start.
 */
export function restOfToday(list: Booking[], tableId: string, now: Date): Booking[] {
  const at = now.getTime();
  const today = londonDay(now);
  const shown = tileBooking(list, tableId, now)?.booking.id;
  return list
    .filter((booking) => booking.tableId === tableId && holdsTable(booking))
    .filter((booking) => (startOf(booking) > at && londonDay(new Date(booking.start)) === today) || holdsAt(booking, at) || booking.id === shown)
    .sort((a, b) => startOf(a) - startOf(b) || a.number - b.number);
}

/**
 * Bookings without a table that are still to be seated, for the line above
 * the room (DAN-211, text 43): from two hours before the start until half an
 * hour after it, as a table shows its own, by start.
 */
export function untabled(list: Booking[], now: Date): { booking: Booking; late: boolean }[] {
  const at = now.getTime();
  return list
    .filter((booking) => !booking.tableId && booking.state === "booked" && startOf(booking) - at <= AHEAD_MS && at - startOf(booking) <= LATE_MS)
    .sort((a, b) => startOf(a) - startOf(b) || a.number - b.number)
    .map((booking) => ({ booking, late: at > startOf(booking) }));
}

/**
 * The 叮 for online bookings staff have not seen, keyed on the newest one's
 * number (`newest`; null when all are seen): when a newer one comes, not on
 * the first answer (`last` undefined). Numbers never repeat, so the sound
 * queue never mistakes a new booking for one it already played.
 */
export function unseenSound(last: number | null | undefined, newest: number | null): string | null {
  if (last === undefined || newest === null) return null;
  return last === null || newest > last ? `bookings-unseen:${newest}` : null;
}

/**
 * What the Bookings page shows (DAN-162): the day's bookings on Dan Pro with
 * table service on, or while bookings are still to come (so they can be wound
 * down); otherwise, with table service off, a line to switch it on, as Floor
 * plan says; otherwise the locked page.
 */
export function bookingsScreen(shop: { open: boolean; tableOn: boolean; ahead: number }): "view" | "tables_off" | "locked" {
  if ((shop.open && shop.tableOn) || shop.ahead > 0) return "view";
  return shop.tableOn ? "locked" : "tables_off";
}

/**
 * What one booking's menu offers besides Details (DAN-157, DAN-169, and
 * DAN-211, text 43). Seat while booked, or finished by mistake, on the
 * booking's own day: around midnight also from two hours before its start,
 * and for as long as it holds its table. Move while booked or seated, a
 * finished one too. Cancel while booked or seated, not once finished, as it
 * would email the party. No-show while booked, from its start. Change while
 * booked on Dan Pro with table service on, as the cloud refuses it otherwise
 * (`not_in_plan`, `table_off`). Finished and Not seated yet while seated;
 * a walk-in was never booked, so it cannot go back. Undo No-show on the
 * booking's own day. With table service off, Seat marks the party seated
 * without opening a table (RK, 18 Dec 2026).
 */
export function bookingActions(
  booking: Pick<Booking, "state"> & Partial<Pick<Booking, "finishedAt" | "source" | "start" | "minutes">>,
  shop: { pro: boolean; tableOn: boolean; started: boolean; now?: number },
) {
  const booked = booking.state === "booked";
  const seated = booking.state === "seated";
  const finished = seated && Boolean(booking.finishedAt);
  const sitting = seated && !finished;
  const now = shop.now ?? Date.now();
  const start = booking.start ? new Date(booking.start).getTime() : now;
  const ownDay = londonDay(new Date(start)) === londonDay(new Date(now));
  const seatDay = ownDay || (start > now && start - now <= AHEAD_MS) || (start <= now && now < start + (booking.minutes ?? 0) * MINUTE);
  return {
    seat: (booked || finished) && seatDay,
    move: booked || seated,
    change: booked && shop.pro && shop.tableOn,
    noShow: booked && shop.started,
    cancel: booked || sitting,
    finish: sitting,
    notSeated: sitting && booking.source !== "walk_in",
    undoNoShow: booking.state === "no_show" && ownDay,
  };
}

/** Where a booking stands, as its row and its menu say it (DAN-211, text 43): Finished for a seated one that staff ended, and who cancelled when it was the guest. */
export function stateWord(booking: Pick<Booking, "state" | "finishedAt" | "cancelledBy">): CopyKey {
  if (booking.state === "seated") return booking.finishedAt ? "bookingsStateFinished" : "bookingsStateSeated";
  if (booking.state === "cancelled") return booking.cancelledBy === "guest" ? "bookingsStateCancelledByGuest" : "bookingsStateCancelled";
  return booking.state === "no_show" ? "bookingsStateNoShow" : "bookingsStateBooked";
}

/**
 * Where New booking starts (DAN-211, text 43): 19:00 on the day shown; for
 * today, once 19:00 has gone, the next half hour, and from 23:30 on, 19:00
 * tomorrow.
 */
export function newBookingStart(day: string, now: Date): { day: string; time: string } {
  if (day !== londonDay(now)) return { day, time: "19:00" };
  const [hour, minute] = londonTime(now.toISOString()).split(":").map(Number);
  const at = hour * 60 + minute;
  if (at < 19 * 60) return { day, time: "19:00" };
  if (at >= 23 * 60 + 30) return { day: addDays(day, 1), time: "19:00" };
  return { day, time: clock(at - (at % 30) + 30) };
}

/** Bookings on a list that are still to come: booked, and starting after `now` (DAN-211, text 43). */
export function stillToCome(list: Booking[], now: Date): number {
  return list.filter((booking) => booking.state === "booked" && startOf(booking) > now.getTime()).length;
}

/** The Bookings page on a day (YYYY-MM-DD), for a link (DAN-211, text 43). */
export function bookingsOn(day: string): string {
  return `${BOOKINGS_ROUTE}?day=${day}`;
}

/** Every new booking, change or seat is checked again this often as well as when the live channel says. */
export const CHECK_EVERY_MS = 30_000;

// ------------------------------------------------------------------ the live channel

type Listener = () => void;
const listeners = new Set<Listener>();

const settingsListeners = new Set<Listener>();

/** The shop's settings changed on some device, or changes may have been missed (DAN-211, text 35): Settings, Table bookings reads them again. */
export function tellBookingSettings() {
  for (const listener of [...settingsListeners]) listener();
}

export function onBookingSettings(listener: Listener): () => void {
  settingsListeners.add(listener);
  return () => {
    settingsListeners.delete(listener);
  };
}

const navListeners = new Set<Listener>();

/** Somebody pressed Bookings in the menu (DAN-211, text 43): the page, if it is open, marks the bookings seen. */
export function tellBookingsPressed() {
  for (const listener of [...navListeners]) listener();
}

export function onBookingsPressed(listener: Listener): () => void {
  navListeners.add(listener);
  return () => {
    navListeners.delete(listener);
  };
}

/** A booking was made, changed, seated, cancelled or seen (the live channel's `booking`), or changes may have been missed: every bookings view loads again. */
export function tellBookings() {
  for (const listener of [...listeners]) listener();
}

export function onBookings(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
