"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  bookingsOn,
  getBookings,
  getBookingSettings,
  londonDay,
  onBookingSettings,
  MAX_CLOSED,
  MAX_PARTY,
  MAX_PERIODS,
  newPeriod,
  periodProblem,
  setBookingSettings,
  settingsInput,
  snapPeriods,
  stillToCome,
  timeChoices,
  type BookingPeriod,
  type BookingSettings as Settings,
} from "@/lib/bookings";
import { biggestTable, FLOOR_ROUTE, getFloorPlan, onFloorPlan } from "@/lib/floor";
import { tableFeatures } from "@/lib/flows";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { entriesOnTop, onTop } from "@/lib/own-changes";
import { featureState } from "@/lib/plans";
import { settingsRoute } from "@/lib/settings";
import { useShop } from "@/lib/shop-context";
import { LockIcon, usePlan } from "./pro-feature";
import { Button, Hint, Label, Segment, Segmented, SelectField, Switch, TextField } from "./ui";

const WEEKDAYS: CopyKey[] = ["bookingsMonday", "bookingsTuesday", "bookingsWednesday", "bookingsThursday", "bookingsFriday", "bookingsSaturday", "bookingsSunday"];
const LENGTHS = Array.from({ length: 19 }, (_, index) => 30 + index * 15);
const DAYS_AHEAD = [1, 2, 3, 7, 14, 21, 30, 45, 60, 90];
const NOTICE = [0, 15, 30, 60, 120, 180, 240, 360, 720, 1440];
const PARTIES = Array.from({ length: MAX_PARTY }, (_, index) => index + 1);

/** A list of choices that always holds the value saved, in order. */
const withCurrent = (choices: number[], current: number) => (choices.includes(current) ? choices : [...choices, current].sort((a, b) => a - b));

/**
 * Settings, Bookings (RK, 15 Dec 2026, DAN-157), on Dan Pro with table
 * service on: whether guests book on the ordering site, when bookings may
 * start, closed dates, how long a booking holds its table and the limits on
 * online bookings. Staff bookings ignore all but the length. Each change
 * saves at once. Owner only: a demo's visitor is told it is the owner's.
 * On Basic the setting is kept, locked, and online booking stops. The page
 * follows the shop: it reads the settings again when any device changes them,
 * and once more just before a save, and puts only its own change on top, so
 * a closed date added on another device stays closed (DAN-211, text 35).
 */
export function BookingSettingsSection() {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const state = featureState(usePlan(), "BOOKINGS");
  const tableOn = tableFeatures(shop.snapshot?.ordering.settings ?? { table: false });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [closedDay, setClosedDay] = useState("");
  // Bookings still to come on the day just closed (DAN-211, text 43).
  const [left, setLeft] = useState<{ day: string; count: number } | null>(null);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  // A save is on its way: what a notice brings meanwhile would be older than it.
  const saving = useRef(false);
  useEffect(() => {
    if (!cloudUrl || !cloudToken) return;
    let cancelled = false;
    const read = (first: boolean) =>
      void getBookingSettings({ url: cloudUrl, token: cloudToken })
        .then((next) => {
          if (!cancelled && !saving.current) setSettings(next);
        })
        .catch((caught: unknown) => {
          if (!cancelled && first) setError(cloudMessage(caught, tRef.current));
        });
    read(true);
    const stop = onBookingSettings(() => read(false));
    return () => {
      cancelled = true;
      stop();
    };
  }, [cloudUrl, cloudToken]);

  // The biggest table's seats (DAN-211, text 24): the booking page offers no more people than that. Not knowing them only leaves the line out.
  const [biggest, setBiggest] = useState<number | null>(null);
  useEffect(() => {
    if (!cloudUrl || !cloudToken) return;
    let cancelled = false;
    const load = () =>
      void getFloorPlan({ url: cloudUrl, token: cloudToken })
        .then((plan) => {
          if (!cancelled) setBiggest(biggestTable(plan));
        })
        .catch(() => undefined);
    load();
    const stop = onFloorPlan(load);
    return () => {
      cancelled = true;
      stop();
    };
  }, [cloudUrl, cloudToken]);

  if (!cloudUrl || !cloudToken) {
    return (
      <div className="max-w-read" data-testid="booking-settings">
        <p className="text-ink-soft">{t("bookingsNeedCloud")}</p>
      </div>
    );
  }
  if (!settings) {
    return (
      <div className="max-w-read" data-testid="booking-settings">
        {error ? (
          <p className="notice-bad type-hint" role="alert" data-testid="booking-settings-error">
            {error}
          </p>
        ) : (
          <p className="text-ink-soft">{t("bookingsChecking")}</p>
        )}
      </div>
    );
  }

  const cloud = { url: cloudUrl, token: cloudToken };
  const locked = state !== "open";
  const off = locked || !tableOn || busy;
  const today = londonDay(new Date());

  /**
   * Shows the change and saves it; a period with a problem holds the save
   * until it is fixed. The cloud takes the whole set, so the settings are
   * read again first and only what this change touched goes on top: the
   * closed dates by their entries, every other field as one.
   */
  const save = async (next: Settings) => {
    const before = settings;
    setSettings(next);
    setNote(null);
    setLeft(null);
    if (next.hours.some((period) => periodProblem(period.from, period.to, next.every))) {
      setError(t("bookingsFixHours"));
      return;
    }
    setBusy(true);
    setError(null);
    saving.current = true;
    try {
      const live = await getBookingSettings(cloud);
      const merged = { ...onTop(live, before, next), closed: entriesOnTop(live.closed, before.closed, next.closed).sort() };
      setSettings(await setBookingSettings(cloud, settingsInput(merged)));
      setNote(t("bookingsSaved"));
      return true;
    } catch (caught) {
      setSettings(before);
      setError(cloudMessage(caught, t));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  const setPeriod = (index: number, change: Partial<BookingPeriod>) => void save({ ...settings, hours: settings.hours.map((period, at) => (at === index ? { ...period, ...change } : period)) });
  const addClosed = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(closedDay) || closedDay < today || settings.closed.includes(closedDay)) return;
    const day = closedDay;
    setClosedDay("");
    // A closed day stops new online bookings only: the owner is told who is booked already, to call or cancel.
    void save({ ...settings, closed: [...settings.closed, day].sort() }).then(async (saved) => {
      if (!saved) return;
      const count = stillToCome(await getBookings(cloud, day).catch(() => []), new Date());
      if (count > 0) setLeft({ day, count });
    });
  };
  const problems = settings.online ? settings.problems.filter((problem) => problem === "no_hours" || problem === "no_seats") : [];
  const minutes = (n: number) => t("bookingsMinutes").replace("{n}", String(n));
  const notice = (n: number) =>
    n === 0 ? t("bookingsNoticeNone") : n < 60 || n % 60 !== 0 ? t("bookingsNoticeMinutes").replace("{n}", String(n)) : n === 60 ? t("bookingsNoticeHour") : t("bookingsNoticeHours").replace("{n}", String(n / 60));

  return (
    <div className="max-w-read space-y-4" data-testid="booking-settings" data-state={state} data-table={tableOn ? "on" : "off"}>
      <p className="max-w-form text-ink-soft">{t("bookingsSettingsLede")}</p>
      {locked ? (
        <p className="flex items-start gap-2 notice type-hint" data-testid="booking-settings-locked">
          <LockIcon className="mt-1 text-ink-soft" />
          <span>
            {t("bookingsProLocked")}
            <span className="sr-only"> {t("proLocked")}</span>
          </span>
        </p>
      ) : null}
      {!tableOn ? (
        <p className="notice" role="note" data-testid="booking-settings-table-off">
          {t("bookingsTableOff")}{" "}
          <Link href={settingsRoute("ordering")} className="underline underline-offset-4">
            {t("bookingsOpenOrdering")}
          </Link>
        </p>
      ) : null}
      {error ? (
        <p className="notice-bad type-hint" role="alert" data-testid="booking-settings-error">
          {error}
        </p>
      ) : null}
      {note ? (
        <p className="type-hint" role="status" data-testid="booking-settings-note">
          {note}
        </p>
      ) : null}
      {left ? <BookingsLeft count={left.count} day={left.day} one="bookingsClosedOne" many="bookingsClosedMany" /> : null}
      <section className="space-y-3 section-card">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p id="bookings-online-label" className="type-sub">
              {t("bookingsOnline")}
            </p>
            <Hint>{t("bookingsOnlineHint")}</Hint>
          </div>
          <Switch on={settings.online} aria-labelledby="bookings-online-label" busy={busy} disabled={locked || !tableOn} onClick={() => void save({ ...settings, online: !settings.online })} data-testid="bookings-online" />
        </div>
        {problems.map((problem) => (
          <p key={problem} className="notice-bad type-hint" role="note" data-testid="booking-settings-problem" data-problem={problem}>
            {problem === "no_hours" ? (
              t("bookingsNoHours")
            ) : (
              // A link to where the seats are given, on a phone too (DAN-211, text 24).
              <Link href={FLOOR_ROUTE} className="underline underline-offset-4" data-testid="booking-settings-seats-link">
                {t("bookingsNoSeats")}
              </Link>
            )}
          </p>
        ))}
        {/* A hint, not a refusal (DAN-211, text 68): without a number a guest who is late cannot reach the shop. */}
        {settings.online && shop.snapshot && !shop.snapshot.shop.phone?.trim() ? (
          <p className="notice type-hint" role="note" data-testid="booking-settings-phone">
            <Link href={settingsRoute("shop")} className="underline underline-offset-4">
              {t("bookingsAddPhone")}
            </Link>
          </p>
        ) : null}
      </section>
      <section aria-labelledby="bookings-hours-title" className="space-y-2 section-card">
        <div>
          <h2 id="bookings-hours-title" className="type-section">
            {t("bookingsHours")}
          </h2>
          <Hint className="mt-1">{t("bookingsHoursHint")}</Hint>
        </div>
        <ul className="divide-y divide-rule-faint *:last:pb-0">
          {WEEKDAYS.map((key, index) => {
            const weekday = index + 1;
            const periods = settings.hours.map((period, at) => ({ period, at })).filter(({ period }) => period.weekday === weekday);
            return (
              <li key={key} className="space-y-3 py-3" data-testid="bookings-weekday" data-weekday={weekday}>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="min-w-0 grow basis-28">
                    <span className="block type-sub leading-tight">{t(key)}</span>
                    {periods.length === 0 ? <span className="block type-hint text-ink-soft">{t("bookingsHoursNone")}</span> : null}
                  </span>
                  <Button
                    type="button"
                    variant="neutral"
                    disabled={off}
                    why={periods.length >= MAX_PERIODS && t("whyMost").replace("{n}", String(MAX_PERIODS))}
                    onClick={() => void save({ ...settings, hours: [...settings.hours, newPeriod(settings.hours, weekday)] })}
                    data-testid="bookings-hours-add"
                  >
                    {t("bookingsHoursAdd")}
                  </Button>
                </div>
                {periods.map(({ period, at }) => (
                  <PeriodRow
                    key={at}
                    index={at}
                    period={period}
                    every={settings.every}
                    disabled={off}
                    onChange={(change) => setPeriod(at, change)}
                    onRemove={() => void save({ ...settings, hours: settings.hours.filter((_, other) => other !== at) })}
                  />
                ))}
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-labelledby="bookings-closed-title" className="space-y-3 section-card">
        <div>
          <h2 id="bookings-closed-title" className="type-section">
            {t("bookingsClosed")}
          </h2>
          <Hint className="mt-1">{t("bookingsClosedHint")}</Hint>
        </div>
        {settings.closed.length === 0 ? (
          <p className="text-ink-soft" data-testid="bookings-closed-none">
            {t("bookingsClosedNone")}
          </p>
        ) : (
          <ul className="divide-y divide-rule-faint">
            {settings.closed.map((day) => (
              <li key={day} className="flex items-center gap-3 py-2" data-testid="bookings-closed-day" data-day={day}>
                <span className="min-w-0 flex-1 tabular-nums">{day}</span>
                <Button
                  type="button"
                  variant="neutral"
                  disabled={off}
                  aria-label={t("bookingsClosedRemove").replace("{date}", day)}
                  onClick={() => void save({ ...settings, closed: settings.closed.filter((other) => other !== day) })}
                  data-testid="bookings-closed-remove"
                >
                  {t("bookingsRemove")}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {settings.closed.length >= MAX_CLOSED ? (
          <Hint>{t("bookingsClosedFull")}</Hint>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1">
              <TextField
                label={t("bookingsClosedDate")}
                name="bookings-closed-date"
                type="date"
                min={today}
                value={closedDay}
                disabled={off}
                onChange={(event) => setClosedDay(event.target.value)}
                data-testid="bookings-closed-date"
              />
            </div>
            <Button type="button" variant="neutral" disabled={off} why={(!closedDay || closedDay < today) && t("whyDay")} onClick={addClosed} data-testid="bookings-closed-add">
              {t("bookingsClosedAdd")}
            </Button>
          </div>
        )}
      </section>
      <section className="space-y-stack section-card">
        <SelectField
          label={t("bookingsLength")}
          name="bookings-length"
          hint={t("bookingsLengthHint")}
          value={String(settings.minutes)}
          disabled={off}
          onChange={(event) => void save({ ...settings, minutes: Number(event.target.value) })}
          data-testid="bookings-length"
        >
          {withCurrent(LENGTHS, settings.minutes).map((n) => (
            <option key={n} value={n}>
              {minutes(n)}
            </option>
          ))}
        </SelectField>
        <div>
          <Label>{t("bookingsEvery")}</Label>
          <Segmented label={t("bookingsEvery")} className="mt-2">
            {([15, 30] as const).map((every) => (
              <Segment
                key={every}
                pressed={settings.every === every}
                disabled={off}
                onClick={() => (settings.every === every ? undefined : void save({ ...settings, every, hours: snapPeriods(settings.hours, every) }))}
                data-testid="bookings-every"
                data-every={every}
              >
                {minutes(every)}
              </Segment>
            ))}
          </Segmented>
          <Hint className="mt-2">{t("bookingsEveryHint")}</Hint>
        </div>
        <SelectField
          label={t("bookingsDaysAhead")}
          name="bookings-days-ahead"
          hint={t("bookingsDaysAheadHint")}
          value={String(settings.daysAhead)}
          disabled={off}
          onChange={(event) => void save({ ...settings, daysAhead: Number(event.target.value) })}
          data-testid="bookings-days-ahead"
        >
          {withCurrent(DAYS_AHEAD, settings.daysAhead).map((n) => (
            <option key={n} value={n}>
              {n === 1 ? t("bookingsDayAheadOne") : t("bookingsDaysAheadMany").replace("{n}", String(n))}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t("bookingsNotice")}
          name="bookings-notice"
          hint={t("bookingsNoticeHint")}
          value={String(settings.noticeMinutes)}
          disabled={off}
          onChange={(event) => void save({ ...settings, noticeMinutes: Number(event.target.value) })}
          data-testid="bookings-notice"
        >
          {withCurrent(NOTICE, settings.noticeMinutes).map((n) => (
            <option key={n} value={n}>
              {notice(n)}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t("bookingsLargestParty")}
          name="bookings-largest-party"
          hint={t("bookingsLargestPartyHint")}
          value={String(settings.largestParty)}
          disabled={off}
          onChange={(event) => void save({ ...settings, largestParty: Number(event.target.value) })}
          data-testid="bookings-largest-party"
        >
          {PARTIES.map((n) => (
            <option key={n} value={n}>
              {n === 1 ? t("bookingsPartyOne") : t("bookingsPartyMany").replace("{n}", String(n))}
            </option>
          ))}
        </SelectField>
        {biggest !== null && biggest < settings.largestParty ? (
          <Hint data-testid="bookings-biggest-table">{t("bookingsBiggestTable").replaceAll("{n}", String(biggest))}</Hint>
        ) : null}
      </section>
    </div>
  );
}

/** One period of a weekday's booking hours: its first and last start, on the grid. */
function PeriodRow({
  index,
  period,
  every,
  disabled,
  onChange,
  onRemove,
}: {
  index: number;
  period: BookingPeriod;
  every: 15 | 30;
  disabled: boolean;
  onChange: (change: Partial<BookingPeriod>) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const choices = timeChoices(every);
  const problem = periodProblem(period.from, period.to, every);
  const options = (value: string) => (choices.includes(value) ? choices : [...choices, value].sort());
  return (
    <div className="space-y-2" data-testid="bookings-period" data-from={period.from} data-to={period.to}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-32 flex-1">
          <SelectField label={t("bookingsFrom")} id={`bookings-from-${index}`} value={period.from} disabled={disabled} onChange={(event) => onChange({ from: event.target.value })} data-testid="bookings-from">
            {options(period.from).map((time) => (
              <option key={time} value={time}>
                {time}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="min-w-32 flex-1">
          <SelectField label={t("bookingsTo")} id={`bookings-to-${index}`} value={period.to} disabled={disabled} onChange={(event) => onChange({ to: event.target.value })} data-testid="bookings-to">
            {options(period.to).map((time) => (
              <option key={time} value={time}>
                {time}
              </option>
            ))}
          </SelectField>
        </div>
        <Button type="button" variant="neutral" disabled={disabled} aria-label={t("bookingsHoursRemove")} onClick={onRemove} data-testid="bookings-period-remove">
          {t("bookingsRemove")}
        </Button>
      </div>
      {problem ? (
        <p className="type-hint text-accent-ink" role="alert" data-testid="bookings-period-problem">
          {t(problem)}
        </p>
      ) : null}
    </div>
  );
}

/** Guests are still booked (DAN-211, text 43): how many, and the way to them, after a day is closed or table service is switched off. */
export function BookingsLeft({ count, day, one, many }: { count: number; day: string; one: CopyKey; many: CopyKey }) {
  const { t } = useI18n();
  return (
    <p className="notice-bad type-hint" role="alert" data-testid="bookings-left" data-count={count} data-day={day}>
      {count === 1 ? t(one) : t(many).replace("{n}", String(count))}{" "}
      <Link href={bookingsOn(day)} className="underline underline-offset-4">
        {t("bookingsSee")}
      </Link>
    </p>
  );
}
