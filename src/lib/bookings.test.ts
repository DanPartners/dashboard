import { describe, expect, it } from "vitest";
import { addDays, bookingActions, bookingsScreen, dayTotals, floorWindow, londonDay, londonStart, londonTime, newPeriod, periodProblem, newBookingStart, restOfToday, snapPeriods, sortForDay, stateWord, stillToCome, tileBooking, timeChoices, unseenSound, untabled, type Booking } from "./bookings";

const booking = (over: Partial<Booking>): Booking => ({
  id: "b",
  number: 1,
  name: "Ann Lee",
  phone: "07700 900123",
  email: null,
  party: 2,
  start: "2026-12-18T19:00:00Z",
  minutes: 90,
  tableId: "t1",
  note: null,
  source: "phone",
  state: "booked",
  cancelledBy: null,
  reason: null,
  seen: true,
  language: "en",
  emailFailed: false,
  forgotten: false,
  madeBy: "Mei",
  madeAt: "2026-12-15T10:00:00Z",
  seatedAt: null,
  cancelledAt: null,
  changedAt: null,
  history: [],
  ...over,
});

describe("bookings (DAN-157)", () => {
  it("sortForDay puts cancelled and no-shows last", () => {
    const list = [
      booking({ id: "late", start: "2026-12-18T20:00:00Z" }),
      booking({ id: "gone", start: "2026-12-18T18:00:00Z", state: "cancelled" }),
      booking({ id: "early", start: "2026-12-18T18:30:00Z", state: "seated" }),
      booking({ id: "missed", start: "2026-12-18T17:00:00Z", state: "no_show" }),
    ];
    expect(sortForDay(list).map((entry) => entry.id)).toEqual(["early", "late", "missed", "gone"]);
  });

  it("dayTotals counts booked and seated only", () => {
    const list = [booking({ party: 2 }), booking({ party: 4, state: "seated" }), booking({ party: 6, state: "cancelled" }), booking({ party: 3, state: "no_show" })];
    expect(dayTotals(list)).toEqual({ bookings: 2, guests: 6 });
    expect(dayTotals([])).toEqual({ bookings: 0, guests: 0 });
  });

  it("londonDay and londonTime use London time across the clock change", () => {
    expect(londonTime("2027-03-28T00:30:00Z")).toBe("00:30");
    expect(londonTime("2027-03-28T01:30:00Z")).toBe("02:30");
    expect(londonTime("2026-07-04T18:30:00Z")).toBe("19:30");
    expect(londonDay(new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01");
    expect(londonDay(new Date("2026-12-31T23:30:00Z"))).toBe("2026-12-31");
    expect(addDays("2027-03-27", 1)).toBe("2027-03-28");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });

  it("periodProblem refuses a last start before the first and off-grid times", () => {
    expect(periodProblem("12:00", "14:00", 15)).toBeNull();
    expect(periodProblem("12:00", "14:30", 30)).toBeNull();
    expect(periodProblem("12:00", "12:00", 15)).toBe("bookingPeriodBackwards");
    expect(periodProblem("14:00", "12:00", 15)).toBe("bookingPeriodBackwards");
    expect(periodProblem("12:15", "14:00", 30)).toBe("bookingPeriodOffGrid");
    expect(periodProblem("12:00", "14:10", 15)).toBe("bookingPeriodOffGrid");
    expect(periodProblem("noon", "14:00", 15)).toBe("bookingPeriodOffGrid");
  });

  it("offers start times on the grid, the last at 23:45 or 23:30", () => {
    expect(timeChoices(15)).toHaveLength(96);
    expect(timeChoices(15).at(-1)).toBe("23:45");
    expect(timeChoices(30)).toHaveLength(48);
    expect(timeChoices(30).slice(0, 3)).toEqual(["00:00", "00:30", "01:00"]);
  });
});

describe("booking hours", () => {
  it("snapPeriods moves times onto a coarser grid, keeping each period's last start after its first", () => {
    expect(snapPeriods([{ weekday: 1, from: "17:15", to: "21:45" }], 30)).toEqual([{ weekday: 1, from: "17:00", to: "21:30" }]);
    expect(snapPeriods([{ weekday: 2, from: "12:00", to: "12:15" }], 30)).toEqual([{ weekday: 2, from: "12:00", to: "12:30" }]);
    expect(snapPeriods([{ weekday: 3, from: "17:00", to: "21:00" }], 15)).toEqual([{ weekday: 3, from: "17:00", to: "21:00" }]);
  });

  it("newPeriod offers dinner first, then lunch, then the morning", () => {
    expect(newPeriod([], 1)).toEqual({ weekday: 1, from: "17:00", to: "21:00" });
    expect(newPeriod([{ weekday: 1, from: "17:00", to: "21:00" }], 1)).toEqual({ weekday: 1, from: "12:00", to: "14:00" });
    expect(newPeriod([{ weekday: 1, from: "17:00", to: "21:00" }], 2)).toEqual({ weekday: 2, from: "17:00", to: "21:00" });
  });
});

describe("londonStart", () => {
  it("turns a London day and time into the moment, in winter and summer", () => {
    expect(londonStart("2026-12-17", "19:00")).toBe("2026-12-17T19:00:00.000Z");
    expect(londonStart("2026-07-04", "19:30")).toBe("2026-07-04T18:30:00.000Z");
  });

  it("takes the first of a time the clocks repeat, and moves a time they skip an hour on", () => {
    // 31 October 2027: 01:30 comes twice; the first is still summer time.
    expect(londonStart("2027-10-31", "01:30")).toBe("2027-10-31T00:30:00.000Z");
    // 28 March 2027: 01:30 does not happen; it is 02:30 by then.
    expect(londonTime(londonStart("2027-03-28", "01:30"))).toBe("02:30");
    expect(londonStart("2027-03-28", "02:30")).toBe("2027-03-28T01:30:00.000Z");
  });
});

describe("bookings on the floor plan", () => {
  const at = (iso: string) => new Date(iso);

  it("tileBooking shows a booking within two hours, late up to thirty minutes, then nothing", () => {
    const list = [booking({ id: "b1", tableId: "t1", start: "2026-12-18T19:00:00Z" })];
    expect(tileBooking(list, "t1", at("2026-12-18T16:59:00Z"))).toBeNull();
    expect(tileBooking(list, "t1", at("2026-12-18T17:00:00Z"))).toEqual({ booking: list[0], late: false });
    expect(tileBooking(list, "t1", at("2026-12-18T19:00:00Z"))).toEqual({ booking: list[0], late: false });
    expect(tileBooking(list, "t1", at("2026-12-18T19:10:00Z"))).toEqual({ booking: list[0], late: true });
    expect(tileBooking(list, "t1", at("2026-12-18T19:30:00Z"))).toEqual({ booking: list[0], late: true });
    expect(tileBooking(list, "t1", at("2026-12-18T19:31:00Z"))).toBeNull();
    // Another table's, and one seated, cancelled or a no-show: not on this tile.
    expect(tileBooking(list, "t2", at("2026-12-18T18:30:00Z"))).toBeNull();
    for (const state of ["seated", "cancelled", "no_show"] as const) {
      expect(tileBooking([booking({ tableId: "t1", state })], "t1", at("2026-12-18T18:30:00Z"))).toBeNull();
    }
  });

  it("tileBooking takes the earliest: a late booking before the next one", () => {
    const late = booking({ id: "late", tableId: "t1", start: "2026-12-18T18:00:00Z" });
    const next = booking({ id: "next", tableId: "t1", start: "2026-12-18T19:30:00Z" });
    expect(tileBooking([next, late], "t1", at("2026-12-18T18:20:00Z"))).toEqual({ booking: late, late: true });
  });

  it("tileBooking at 23:15 shows a 00:30 booking from the next day", () => {
    const list = [booking({ id: "after", tableId: "t1", start: "2026-12-19T00:30:00Z" })];
    expect(tileBooking(list, "t1", at("2026-12-18T23:15:00Z"))).toEqual({ booking: list[0], late: false });
  });

  it("restOfToday keeps a seated booking that still holds the table", () => {
    const now = at("2026-12-18T19:00:00Z");
    const seated = booking({ id: "seated", tableId: "t1", start: "2026-12-18T18:00:00Z", minutes: 90, state: "seated" });
    const later = booking({ id: "later", tableId: "t1", start: "2026-12-18T21:00:00Z" });
    const over = booking({ id: "over", tableId: "t1", start: "2026-12-18T16:00:00Z", minutes: 90, state: "seated" });
    const cancelled = booking({ id: "cancelled", tableId: "t1", start: "2026-12-18T20:00:00Z", state: "cancelled" });
    const elsewhere = booking({ id: "elsewhere", tableId: "t2", start: "2026-12-18T20:00:00Z" });
    const tomorrow = booking({ id: "tomorrow", tableId: "t1", start: "2026-12-19T19:00:00Z" });
    expect(restOfToday([later, tomorrow, over, cancelled, elsewhere, seated], "t1", now).map((entry) => entry.id)).toEqual(["seated", "later"]);
  });

  it("restOfToday keeps what the tile shows after midnight", () => {
    const after = booking({ id: "after", tableId: "t1", start: "2026-12-19T00:30:00Z" });
    expect(restOfToday([after], "t1", at("2026-12-18T23:15:00Z")).map((entry) => entry.id)).toEqual(["after"]);
    expect(restOfToday([after], "t1", at("2026-12-18T21:00:00Z"))).toEqual([]);
  });

  it("unseenSound rings for each new booking by its number, not on the first answer or once all are seen", () => {
    // The first answer: whatever is waiting when the dashboard opens is silent.
    expect(unseenSound(undefined, 2)).toBeNull();
    expect(unseenSound(undefined, null)).toBeNull();
    expect(unseenSound(null, 1)).toBe("bookings-unseen:1");
    expect(unseenSound(1, 3)).toBe("bookings-unseen:3");
    expect(unseenSound(3, 3)).toBeNull();
    expect(unseenSound(3, null)).toBeNull();
    // DAN-157 final review: staff look (none unseen), then a new booking
    // comes. Keyed on the count it was "bookings-unseen:1" again, which the
    // sound queue had already played, so it was silent.
    const first = unseenSound(null, 1);
    const next = unseenSound(null, 2);
    expect(next).not.toBeNull();
    expect(next).not.toBe(first);
  });

  it("the floor plan loads bookings from yesterday, so one from before midnight still shows after it", () => {
    // DAN-157 final review: from today only, a booking at 23:50 dropped off its tile at midnight.
    const now = at("2026-12-19T00:05:00Z");
    expect(floorWindow(now)).toEqual({ day: "2026-12-18", days: 3 });
    const late = booking({ id: "late", tableId: "t1", start: "2026-12-18T23:50:00Z" });
    expect(tileBooking([late], "t1", now)?.late).toBe(true);
  });
});

describe("what a booking's menu offers (DAN-169; DAN-211, text 43)", () => {
  const now = new Date("2026-12-18T17:00:00Z").getTime();
  const on = { pro: true, tableOn: true, started: false, now };
  const none = { seat: false, move: false, change: false, noShow: false, cancel: false, finish: false, notSeated: false, undoNoShow: false };

  it("a booking to come today: Seat, Move, Change and Cancel", () => {
    expect(bookingActions(booking({ state: "booked" }), on)).toEqual({ ...none, seat: true, move: true, change: true, cancel: true });
  });

  it("No-show from its start", () => {
    expect(bookingActions(booking({ state: "booked" }), { ...on, started: true }).noShow).toBe(true);
  });

  it("no Change with table service off, as the cloud refuses it; Seat, Move and Cancel still work", () => {
    expect(bookingActions(booking({ state: "booked" }), { ...on, tableOn: false })).toEqual({ ...none, seat: true, move: true, cancel: true });
  });

  it("no Change on Dan Basic", () => {
    expect(bookingActions(booking({ state: "booked" }), { ...on, pro: false }).change).toBe(false);
  });

  it("Seat only on the booking's own day, and around midnight from two hours before or while it holds its table", () => {
    const seat = (start: string, at: string) => bookingActions(booking({ state: "booked", start }), { ...on, now: new Date(at).getTime() }).seat;
    expect(seat("2026-12-21T19:00:00Z", "2026-12-18T17:00:00Z")).toBe(false);
    expect(seat("2026-12-18T19:00:00Z", "2026-12-18T09:00:00Z")).toBe(true);
    expect(seat("2026-12-19T00:30:00Z", "2026-12-18T22:45:00Z")).toBe(true);
    expect(seat("2026-12-19T00:30:00Z", "2026-12-18T22:00:00Z")).toBe(false);
    expect(seat("2026-12-18T23:30:00Z", "2026-12-19T00:30:00Z")).toBe(true);
    expect(seat("2026-12-18T19:00:00Z", "2026-12-19T00:30:00Z")).toBe(false);
  });

  it("a seated party: Finished, Not seated yet, Move and Cancel; a walk-in cannot go back to Booked", () => {
    expect(bookingActions(booking({ state: "seated" }), { ...on, started: true })).toEqual({ ...none, move: true, cancel: true, finish: true, notSeated: true });
    expect(bookingActions(booking({ state: "seated", source: "walk_in" }), on).notSeated).toBe(false);
  });

  it("a finished one: Seat again on its day and Move, no Cancel, as that would email the party", () => {
    const finished = booking({ state: "seated", finishedAt: "2026-12-18T16:40:00Z" });
    expect(bookingActions(finished, on)).toEqual({ ...none, seat: true, move: true });
    expect(bookingActions(finished, { ...on, now: new Date("2026-12-20T12:00:00Z").getTime() })).toEqual({ ...none, move: true });
  });

  it("a no-show: Undo No-show on its own day only; a cancelled one: nothing", () => {
    expect(bookingActions(booking({ state: "no_show" }), { ...on, started: true })).toEqual({ ...none, undoNoShow: true });
    expect(bookingActions(booking({ state: "no_show" }), { ...on, now: new Date("2026-12-19T12:00:00Z").getTime() })).toEqual(none);
    expect(bookingActions(booking({ state: "cancelled" }), { ...on, started: true })).toEqual(none);
  });
});

describe("bookings put right by hand (DAN-211, text 43)", () => {
  const at = (iso: string) => new Date(iso);

  it("a finished booking holds its table no longer, and still counts in the day", () => {
    const finished = booking({ id: "done", state: "seated", start: "2026-12-18T18:00:00Z", finishedAt: "2026-12-18T18:40:00Z" });
    expect(restOfToday([finished], "t1", at("2026-12-18T18:45:00Z"))).toEqual([]);
    expect(dayTotals([finished])).toEqual({ bookings: 1, guests: 2 });
  });

  it("says Finished, and who cancelled when it was the guest", () => {
    expect(stateWord(booking({ state: "seated" }))).toBe("bookingsStateSeated");
    expect(stateWord(booking({ state: "seated", finishedAt: "2026-12-18T18:40:00Z" }))).toBe("bookingsStateFinished");
    expect(stateWord(booking({ state: "cancelled", cancelledBy: "guest" }))).toBe("bookingsStateCancelledByGuest");
    expect(stateWord(booking({ state: "cancelled", cancelledBy: "staff" }))).toBe("bookingsStateCancelled");
  });

  it("a new booking starts at 19:00, at the next half hour once that has gone today, and tomorrow from 23:30", () => {
    expect(newBookingStart("2026-12-18", at("2026-12-18T12:00:00Z"))).toEqual({ day: "2026-12-18", time: "19:00" });
    expect(newBookingStart("2026-12-18", at("2026-12-18T20:34:00Z"))).toEqual({ day: "2026-12-18", time: "21:00" });
    expect(newBookingStart("2026-12-18", at("2026-12-18T19:00:00Z"))).toEqual({ day: "2026-12-18", time: "19:30" });
    expect(newBookingStart("2026-12-18", at("2026-12-18T23:30:00Z"))).toEqual({ day: "2026-12-19", time: "19:00" });
    expect(newBookingStart("2026-12-20", at("2026-12-18T20:34:00Z"))).toEqual({ day: "2026-12-20", time: "19:00" });
  });

  it("counts only bookings still to come on a closed day", () => {
    const list = [booking({ id: "a" }), booking({ id: "b", state: "seated" }), booking({ id: "c", state: "cancelled" }), booking({ id: "d", start: "2026-12-18T12:00:00Z" })];
    expect(stillToCome(list, at("2026-12-18T17:00:00Z"))).toBe(1);
  });

  it("a booking without a table stands above the room from two hours before until half an hour after", () => {
    const big = booking({ id: "big", tableId: null, party: 20, start: "2026-12-18T18:00:00Z" });
    expect(untabled([big], at("2026-12-18T15:59:00Z"))).toEqual([]);
    expect(untabled([big], at("2026-12-18T17:50:00Z"))).toEqual([{ booking: big, late: false }]);
    expect(untabled([big], at("2026-12-18T18:05:00Z"))).toEqual([{ booking: big, late: true }]);
    expect(untabled([big], at("2026-12-18T18:31:00Z"))).toEqual([]);
    expect(untabled([booking({ id: "t" })], at("2026-12-18T18:30:00Z"))).toEqual([]);
  });
});

describe("what the Bookings page shows (DAN-162)", () => {
  it("the day's bookings on Dan Pro with table service on", () => {
    expect(bookingsScreen({ open: true, tableOn: true, ahead: 0 })).toBe("view");
  });

  it("says to switch table service on when it is off, as Floor plan does", () => {
    expect(bookingsScreen({ open: true, tableOn: false, ahead: 0 })).toBe("tables_off");
    expect(bookingsScreen({ open: false, tableOn: false, ahead: 0 })).toBe("tables_off");
  });

  it("still lists bookings to come, so they can be wound down", () => {
    expect(bookingsScreen({ open: true, tableOn: false, ahead: 2 })).toBe("view");
    expect(bookingsScreen({ open: false, tableOn: true, ahead: 1 })).toBe("view");
  });

  it("is the locked page on Dan Basic with nothing to come", () => {
    expect(bookingsScreen({ open: false, tableOn: true, ahead: 0 })).toBe("locked");
  });
});

describe("Send the email again (DAN-211, text 53)", () => {
  it("stands beside Email not sent, not for a party that is seated or missed, and not without an address", async () => {
    const { canSendEmailAgain } = await import("./bookings");
    expect(canSendEmailAgain({ state: "booked", emailFailed: true, email: "a@example.com" })).toBe(true);
    expect(canSendEmailAgain({ state: "cancelled", emailFailed: true, email: "a@example.com" })).toBe(true);
    expect(canSendEmailAgain({ state: "seated", emailFailed: true, email: "a@example.com" })).toBe(false);
    expect(canSendEmailAgain({ state: "no_show", emailFailed: true, email: "a@example.com" })).toBe(false);
    expect(canSendEmailAgain({ state: "booked", emailFailed: false, email: "a@example.com" })).toBe(false);
    expect(canSendEmailAgain({ state: "booked", emailFailed: true, email: null })).toBe(false);
  });
});
