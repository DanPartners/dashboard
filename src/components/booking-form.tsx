"use client";

import { useEffect, useRef, useState } from "react";
import {
  bookingLabel,
  changeBooking,
  getBookingPick,
  londonDay,
  londonStart,
  londonTime,
  makeBooking,
  MAX_PARTY,
  timeChoices,
  type Booking,
  type BookingPick,
} from "@/lib/bookings";
import type { FloorTable } from "@/lib/floor";
import { cloudMessage, useI18n } from "@/lib/i18n";
import { lostCall } from "@/lib/ask-again";
import { useAskAgain } from "@/lib/use-ask-again";
import { CouldNotLoad } from "./could-not-load";
import { sendKeyForMark, type SentKeys } from "@/lib/send-key";
import { Button, Dialog, Hint, SelectField, TextField } from "./ui";

type Cloud = { url: string; token: string };

const LENGTHS = Array.from({ length: 19 }, (_, index) => 30 + index * 15);
const PARTIES = Array.from({ length: MAX_PARTY }, (_, index) => index + 1);
/** Staff may book any quarter hour, not only the shop's booking hours. */
const TIMES = timeChoices(15);

/**
 * A table as the table list names it: with its seats, or that they are not
 * set (Dan picks no such table), marked when it is held then, and, for a
 * walk-in, when guests are at it now (DAN-211, text 24).
 */
export function tableWords(
  table: FloorTable,
  held: boolean,
  t: (key: "bookingsTableSeats" | "bookingsTableHeld" | "bookingsTableNoSeats" | "bookingsTableBusy") => string,
  busy = false,
): string {
  const seated = t(table.seats ? "bookingsTableSeats" : "bookingsTableNoSeats")
    .replace("{name}", () => table.name)
    .replace("{n}", String(table.seats ?? ""));
  const name = busy ? t("bookingsTableBusy").replace("{name}", () => seated) : seated;
  return held ? t("bookingsTableHeld").replace("{name}", () => name) : name;
}

/**
 * New booking (a phone booking) and Change (RK, 15 Dec 2026, DAN-157): name,
 * phone, email, party, day, time, length, table and note. As the party, day,
 * time and length are filled in, the cloud says which table Dan would pick
 * and which are held then; held tables are marked and cannot be chosen.
 * Change keeps the booking's table while it is free and big enough.
 */
export function BookingForm({
  cloud,
  booking,
  day,
  time: firstTime = "19:00",
  minutes,
  tables,
  onSaved,
  onClose,
}: {
  cloud: Cloud;
  /** The booking to change; none for a new one. */
  booking: Booking | null;
  /** The day the list shows, for a new booking. */
  day: string;
  /** Where a new booking starts: 19:00, or the next half hour once that has gone today (DAN-211, text 43). */
  time?: string;
  /** The shop's booking length, for a new booking. */
  minutes: number;
  tables: FloorTable[];
  onSaved: (booking: Booking) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(booking?.name ?? "");
  const [phone, setPhone] = useState(booking?.phone ?? "");
  const [email, setEmail] = useState(booking?.email ?? "");
  const [party, setParty] = useState(booking?.party ?? 2);
  const [date, setDate] = useState(booking ? londonDay(new Date(booking.start)) : day);
  const [time, setTime] = useState(booking ? londonTime(booking.start) : firstTime);
  const [length, setLength] = useState(booking?.minutes ?? minutes);
  // "" is Dan's pick (or, on a change, the booking's table while it still fits).
  const [tableId, setTableId] = useState("");
  const [note, setNote] = useState(booking?.note ?? "");
  // The answer for the party, time and length it was asked for.
  const [answer, setAnswer] = useState<{ key: string; pick: BookingPick } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The tables could not be loaded (DAN-211, text 72): kept apart from what "Book" was refused, and asked again when the call was lost.
  const [pickFailed, setPickFailed] = useState<{ key: string; lost: object | null } | null>(null);
  const asked = useRef(0);
  // One press, one booking (DAN-211, text 57): the same details go with the same key, for as long as this form is open.
  const sentKeys = useRef<SentKeys>(new Map());
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const start = /^\d{4}-\d{2}-\d{2}$/.test(date) ? londonStart(date, time) : null;
  const bookingId = booking?.id;
  // A time that has passed is said before Book; staff can still book it, for guests at the door (DAN-211, text 43).
  const [opened] = useState(() => Date.now());
  const passed = !booking && start !== null && new Date(start).getTime() < opened;
  const key = `${party} ${start} ${length}`;
  const pickLost = pickFailed?.key === key && answer?.key !== key ? pickFailed : null;
  const asking = useAskAgain(pickLost?.lost ?? null);
  useEffect(() => {
    if (!start) return;
    const ask = ++asked.current;
    const askedFor = `${party} ${start} ${length}`;
    void getBookingPick(cloud, party, start, length, bookingId)
      .then((next) => {
        if (ask !== asked.current) return;
        setAnswer({ key: askedFor, pick: next });
        setPickFailed(null);
      })
      .catch((caught: unknown) => {
        if (ask === asked.current) setPickFailed({ key: askedFor, lost: lostCall(caught) ? {} : null });
      });
  }, [cloud, party, start, length, bookingId, asking.turn]);

  const pick = answer?.key === key ? answer.pick : null;
  const held = new Set(pick?.held ?? []);
  // A chosen table that is held now is Dan's pick again.
  const chosen = tableId && !held.has(tableId) ? tableId : "";
  const current = booking?.tableId ? tables.find((table) => table.id === booking.tableId) : undefined;
  const keeps = current && !held.has(current.id) && (!current.seats || current.seats >= party) ? current : undefined;
  const nameOf = (id: string | null | undefined) => tables.find((table) => table.id === id)?.name ?? "";
  const pickLine = !pick ? t("bookingsPicking") : keeps ? t("bookingsKeeps").replace("{name}", keeps.name) : pick.tableId ? t("bookingsPicks").replace("{name}", nameOf(pick.tableId)) : t("bookingsNoFit");

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!start) return;
    setBusy(true);
    setError(null);
    const input = { name: name.trim(), phone: phone.trim(), email: email.trim() || null, party, start, minutes: length, tableId: chosen || null, note: note.trim() || null };
    try {
      onSaved(booking ? await changeBooking(cloud, booking.id, input) : await makeBooking(cloud, input, sendKeyForMark(JSON.stringify(input), sentKeys.current)));
    } catch (caught) {
      setError(cloudMessage(caught, t));
      setBusy(false);
    }
  }

  return (
    <Dialog open title={booking ? t("bookingsChangeTitle").replace("{n}", bookingLabel(booking.number)) : t("bookingsNew")} onClose={onClose}>
      <form className="space-y-stack" onSubmit={(event) => void save(event)} data-testid="booking-form">
        <TextField label={t("bookingsName")} name="booking-name" value={name} maxLength={60} required autoComplete="off" onChange={(event) => setName(event.target.value)} data-testid="booking-name" />
        <TextField label={t("bookingsPhone")} name="booking-phone" type="tel" value={phone} maxLength={20} required autoComplete="off" onChange={(event) => setPhone(event.target.value)} data-testid="booking-phone" />
        <TextField
          label={t("bookingsEmail")}
          name="booking-email"
          type="email"
          value={email}
          maxLength={254}
          hint={t("bookingsEmailHint")}
          autoComplete="off"
          onChange={(event) => setEmail(event.target.value)}
          data-testid="booking-email"
        />
        <div className="grid gap-stack sm:grid-cols-2">
          <SelectField label={t("bookingsParty")} name="booking-party" value={String(party)} onChange={(event) => setParty(Number(event.target.value))} data-testid="booking-party">
            {PARTIES.map((n) => (
              <option key={n} value={n}>
                {n === 1 ? t("bookingsPartyOne") : t("bookingsPartyMany").replace("{n}", String(n))}
              </option>
            ))}
          </SelectField>
          <TextField label={t("bookingsDate")} name="booking-date" type="date" value={date} required onChange={(event) => setDate(event.target.value)} data-testid="booking-date" />
          <SelectField label={t("bookingsTime")} name="booking-time" value={time} onChange={(event) => setTime(event.target.value)} data-testid="booking-time">
            {TIMES.map((choice) => (
              <option key={choice} value={choice}>
                {choice}
              </option>
            ))}
          </SelectField>
          <SelectField label={t("bookingsLengthField")} name="booking-length" value={String(length)} onChange={(event) => setLength(Number(event.target.value))} data-testid="booking-length">
            {(LENGTHS.includes(length) ? LENGTHS : [...LENGTHS, length].sort((a, b) => a - b)).map((n) => (
              <option key={n} value={n}>
                {t("bookingsMinutes").replace("{n}", String(n))}
              </option>
            ))}
          </SelectField>
        </div>
        <div>
          <SelectField label={t("bookingsTable")} name="booking-table" value={chosen} onChange={(event) => setTableId(event.target.value)} data-testid="booking-table">
            <option value="">{t("bookingsTableDan")}</option>
            {tables.map((table) => (
              <option key={table.id} value={table.id} disabled={held.has(table.id)}>
                {tableWords(table, held.has(table.id), t)}
              </option>
            ))}
          </SelectField>
          {pickLost ? (
            <CouldNotLoad className="mt-2" message={t("bookingsTablesFailed")} again={asking.again} testId="booking-tables-failed" />
          ) : chosen ? null : (
            <Hint className="mt-2">
              <span data-testid="booking-pick" data-table={keeps?.id ?? pick?.tableId ?? ""}>
                {pickLine}
              </span>
            </Hint>
          )}
        </div>
        <TextField label={t("bookingsNote")} name="booking-note" value={note} maxLength={200} autoComplete="off" onChange={(event) => setNote(event.target.value)} data-testid="booking-note" />
        {error ? (
          <p className="notice-bad type-hint" role="alert" data-testid="booking-error">
            {error}
          </p>
        ) : null}
        {passed ? (
          <p className="notice type-hint" role="note" data-testid="booking-time-passed">
            {t("bookingsTimePassed")}
          </p>
        ) : null}
        <Button type="submit" busy={busy} busyWords={t(booking ? "bookingsSaving" : "bookingsBooking")} why={!start && t("fieldDay")} data-testid="booking-save">
          {t(booking ? "bookingsSave" : "bookingsBook")}
        </Button>
      </form>
    </Dialog>
  );
}
