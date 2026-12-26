"use client";

import { CalendarDays, ChevronLeft, ChevronRight, UserPlus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addDays,
  bookingLabel,
  bookingsScreen,
  CHECK_EVERY_MS,
  dayTotals,
  getBookings,
  getBookingsAhead,
  getBookingSettings,
  getBookingPick,
  londonDay,
  londonTime,
  markBookingsSeen,
  MAX_PARTY,
  newBookingStart,
  onBookings,
  onBookingsPressed,
  sortForDay,
  stateWord,
  tellBookings,
  walkIn,
  type Booking,
  type BookingPick,
} from "@/lib/bookings";
import { kindOf, tableFeatures } from "@/lib/flows";
import { capabilitiesOf } from "@/lib/shop-capabilities";
import { getFloorPlan, onFloorPlan, sittingQuestion, tableNowById, type FloorTable, type Sitting } from "@/lib/floor";
import { cloudMessage, useI18n } from "@/lib/i18n";
import { sendKeyForMark, type SentKeys } from "@/lib/send-key";
import { featureState, type ShopPlan } from "@/lib/plans";
import { settingsRoute } from "@/lib/settings";
import { useShop } from "@/lib/shop-context";
import { BookingForm, tableWords } from "./booking-form";
import { BookingMenu, SOURCE_WORDS } from "./booking-menu";
import { LockIcon, PlanUnknown, ProFeaturePage, usePlan } from "./pro-feature";
import { lostCall } from "@/lib/ask-again";
import { useAskAgain } from "@/lib/use-ask-again";
import { CouldNotLoad } from "./could-not-load";
import { Button, Dialog, Hint, IconButton, PageTitle, Pill, SelectField, TextField } from "./ui";

type Cloud = { url: string; token: string };

/**
 * The Bookings page (RK, 15 Dec 2026, DAN-157): on Dan Pro, the day's
 * bookings; on Basic, the locked page, unless the shop still has bookings
 * from its time on Pro, which it can see and wind down. With table service
 * off, the menu has no Bookings (DAN-162), and the page, opened from an old
 * link, says to switch it on, as Floor plan does, unless bookings are still
 * to come.
 */
export function BookingsScreen() {
  const { t } = useI18n();
  const plan = usePlan();
  const open = featureState(plan, "BOOKINGS") === "open";
  const shop = useShop();
  const tableOn = tableFeatures(shop.snapshot?.ordering.settings ?? { table: false });
  const kind = kindOf(shop.snapshot?.ordering.shopType, shop.snapshot?.ordering.settings ?? { table: false });
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const [ahead, setAhead] = useState(0);
  useEffect(() => {
    if ((open && tableOn) || !cloudUrl || !cloudToken) return;
    let cancelled = false;
    void getBookingsAhead({ url: cloudUrl, token: cloudToken })
      .then((count) => {
        if (!cancelled) setAhead(count);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, tableOn, cloudUrl, cloudToken]);
  const shows = bookingsScreen({ open, tableOn, ahead });
  // The plan is not known yet: neither the bookings nor a lock, and when it cannot be read, that is said (DAN-211, text 47).
  if (plan.unknown) {
    return (
      <section data-testid="bookings-page">
        <PageTitle title={t("navBookings")} gloss={t("navBookingsZh")} />
        <PlanUnknown plan={plan} className="max-w-form" />
      </section>
    );
  }
  if (cloudUrl && cloudToken && shows === "view") return <BookingsView plan={plan} cloud={{ url: cloudUrl, token: cloudToken }} />;
  if (shows === "tables_off") {
    return (
      <section data-testid="bookings-page">
        <PageTitle title={t("navBookings")} gloss={t("navBookingsZh")} />
        <p className="max-w-form text-ink-soft" data-testid="bookings-need-tables">
          {t(capabilitiesOf(kind).tableService ? "bookingsNeedTableService" : "bookingsNotForKind")}{" "}
          {capabilitiesOf(kind).tableService ? (
            <Link href={settingsRoute("ordering")} className="underline underline-offset-4">
              {t("bookingsOpenOrdering")}
            </Link>
          ) : null}
        </p>
      </section>
    );
  }
  return <ProFeaturePage feature="BOOKINGS" title="navBookings" gloss="navBookingsZh" />;
}

/**
 * A day at a time, today first: each booking by its start with its party,
 * name, table, how it was made, its note and where it stands, cancelled and
 * no-shows last and greyed, and the day's totals. New booking and Walk-in on
 * Dan Pro with table service on. Opening the page marks online bookings seen.
 * Loads again on the live channel and every half minute. Left open over
 * midnight it goes on to today, unless somebody chose another day, and the
 * count beside Bookings goes when somebody presses Bookings, Today or another
 * day (DAN-211, text 43). `?day=YYYY-MM-DD` in the address opens that day.
 */
export function BookingsView({ plan, cloud: given }: { plan: ShopPlan; cloud: Cloud }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const cloud = useMemo(() => ({ url: given.url, token: given.token }), [given.url, given.token]);
  const pro = featureState(plan, "BOOKINGS") === "open";
  const tableOn = tableFeatures(shop.snapshot?.ordering.settings ?? { table: false });
  const takes = pro && tableOn;
  // The day somebody chose; none while the page follows today, over midnight too.
  const [picked, setPicked] = useState<string | null>(() => {
    // A link from Settings names its day in the address.
    const asked = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("day");
    return asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked !== londonDay(new Date()) ? asked : null;
  });
  const [today, setToday] = useState(() => londonDay(new Date()));
  const day = picked ?? today;
  const see = useCallback(() => {
    void markBookingsSeen(cloud)
      .then((count) => {
        if (count > 0) tellBookings();
      })
      .catch(() => undefined);
  }, [cloud]);
  // Choosing a day is looking at the page: what was new has been seen.
  const setDay = (next: string | ((current: string) => string)) => {
    const now = londonDay(new Date());
    const chosen = typeof next === "function" ? next(day) : next;
    setToday(now);
    setPicked(chosen === now ? null : chosen);
    see();
  };
  useEffect(() => {
    const timer = window.setInterval(() => setToday(londonDay(new Date())), CHECK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => onBookingsPressed(see), [see]);
  const [shown, setShown] = useState<{ day: string; list: Booking[] } | null>(null);
  const [tables, setTables] = useState<FloorTable[]>([]);
  const [minutes, setMinutes] = useState(90);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(0);
  const [walking, setWalking] = useState(0);
  const [menuId, setMenuId] = useState<string | null>(null);
  const asked = useRef(0);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const load = useCallback(async () => {
    const ask = ++asked.current;
    try {
      const [list, plan] = await Promise.all([getBookings(cloud, day), getFloorPlan(cloud)]);
      if (ask !== asked.current) return;
      setShown({ day, list });
      setTables(plan.tables);
      setError(null);
    } catch (caught) {
      if (ask === asked.current) setError(cloudMessage(caught, tRef.current));
    }
  }, [cloud, day]);

  useEffect(() => {
    let cancelled = false;
    const tick = () => {
      if (!cancelled) void load();
    };
    tick();
    const stopBookings = onBookings(tick);
    const stopFloor = onFloorPlan(tick);
    const timer = window.setInterval(tick, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      stopBookings();
      stopFloor();
      window.clearInterval(timer);
    };
  }, [load]);

  // Opening the page is seeing the online bookings; and a new booking takes the shop's length.
  useEffect(() => {
    see();
    void getBookingSettings(cloud)
      .then((settings) => setMinutes(settings.minutes))
      .catch(() => undefined);
  }, [cloud, see]);

  const list = shown?.day === day ? sortForDay(shown.list) : null;
  const totals = dayTotals(list ?? []);
  const menuBooking = list?.find((booking) => booking.id === menuId) ?? null;
  const tableName = (id: string | null) => tables.find((table) => table.id === id)?.name ?? t("bookingsNoTable");
  const dayWords = new Intl.DateTimeFormat(locale === "zh-Hant" ? "zh-HK" : "en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
  const done = () => {
    setMenuId(null);
    void load();
  };

  return (
    <div className="max-w-list" data-testid="bookings-page">
      <PageTitle title={t("navBookings")} gloss={t("navBookingsZh")} />
      {!pro ? (
        <p className="mb-6 flex max-w-form items-start gap-2 notice type-hint" data-testid="bookings-pro-line">
          <LockIcon className="mt-1 text-ink-soft" />
          <span>{t("bookingsBasicLine")}</span>
        </p>
      ) : !tableOn ? (
        <p className="mb-6 max-w-form notice" role="note" data-testid="bookings-table-off">
          {t("bookingsTableOffLine")}
        </p>
      ) : null}
      <div className="mb-4 flex flex-wrap items-end gap-3" data-testid="bookings-day" data-day={day}>
        <IconButton label={t("bookingsPrev")} onClick={() => setDay((current) => addDays(current, -1))} data-testid="bookings-prev">
          <ChevronLeft className="size-5" aria-hidden />
        </IconButton>
        <div className="w-44">
          <TextField
            label={t("bookingsDay")}
            name="bookings-date"
            type="date"
            value={day}
            onChange={(event) => {
              if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) setDay(event.target.value);
            }}
            data-testid="bookings-date"
          />
        </div>
        <IconButton label={t("bookingsNext")} onClick={() => setDay((current) => addDays(current, 1))} data-testid="bookings-next">
          <ChevronRight className="size-5" aria-hidden />
        </IconButton>
        {day === today ? null : (
          <Button type="button" variant="neutral" onClick={() => setDay(today)} data-testid="bookings-today">
            {t("bookingsToday")}
          </Button>
        )}
        {takes ? (
          <span className="ml-auto flex flex-wrap gap-3">
            <Button type="button" onClick={() => setForm((count) => count + 1)} data-testid="booking-new">
              <CalendarDays className="size-4" aria-hidden />
              {t("bookingsNew")}
            </Button>
            <Button type="button" variant="neutral" onClick={() => setWalking((count) => count + 1)} data-testid="booking-walk-in">
              <UserPlus className="size-4" aria-hidden />
              {t("bookingsWalkIn")}
            </Button>
          </span>
        ) : null}
      </div>
      <p className="mt-6 mb-3 flex flex-wrap items-baseline justify-between gap-2 px-5">
        <span className="type-sub">{dayWords}</span>
        <span className="type-hint text-ink-soft" data-testid="bookings-totals">
          {totals.bookings === 1 ? t("bookingsCountOne") : t("bookingsCountMany").replace("{n}", String(totals.bookings))} ·{" "}
          {totals.guests === 1 ? t("bookingsGuestsOne") : t("bookingsGuestsMany").replace("{n}", String(totals.guests))}
        </span>
      </p>
      {error ? (
        <p className="notice-bad mb-4 type-hint" role="alert" data-testid="bookings-error">
          {error}
        </p>
      ) : null}
      {!list ? (
        <p className="text-ink-soft">{t("bookingsLoading")}</p>
      ) : list.length === 0 ? (
        <p className="card px-6 py-10 text-center text-ink-soft" data-testid="bookings-none">
          {t("bookingsNone")}
        </p>
      ) : (
        <ul className="list-card">
          {list.map((booking) => {
            const gone = booking.state === "cancelled" || booking.state === "no_show";
            return (
              <li key={booking.id} data-testid="booking-row" data-state={booking.state} data-id={booking.id}>
                <button
                  type="button"
                  className={`list-row flex min-h-control cursor-pointer items-start gap-4 py-3 text-left ${gone ? "opacity-60" : ""}`}
                  onClick={() => setMenuId(booking.id)}
                >
                  <span className="w-14 shrink-0 type-sub tabular-nums">{londonTime(booking.start)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block type-sub leading-tight">{booking.forgotten ? t("bookingsForgotten") : booking.name}</span>
                    <span className="block type-hint text-ink-soft">
                      {booking.party === 1 ? t("bookingsPartyOne") : t("bookingsPartyMany").replace("{n}", String(booking.party))} · {tableName(booking.tableId)} · {t(SOURCE_WORDS[booking.source])} ·{" "}
                      {bookingLabel(booking.number)}
                    </span>
                    {booking.note ? <span className="block type-hint">{booking.note}</span> : null}
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    {booking.state === "booked" ? null : (
                      <Pill tone={booking.state === "seated" && !booking.finishedAt ? "ok" : "quiet"} data-testid="booking-state">
                        {t(stateWord(booking))}
                      </Pill>
                    )}
                    {booking.emailFailed ? (
                      <Pill tone="accent" data-testid="booking-email-failed">
                        {t("bookingsEmailFailed")}
                      </Pill>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {form ? (
        <BookingForm
          key={form}
          cloud={cloud}
          booking={null}
          {...newBookingStart(day >= today ? day : today, new Date())}
          minutes={minutes}
          tables={tables}
          onSaved={(booking) => {
            setForm(0);
            setDay(londonDay(new Date(booking.start)));
            void load();
          }}
          onClose={() => setForm(0)}
        />
      ) : null}
      {walking ? (
        <WalkInForm
          key={walking}
          cloud={cloud}
          minutes={minutes}
          tables={tables}
          onSaved={() => {
            setWalking(0);
            setDay(today);
            void load();
          }}
          onClose={() => setWalking(0)}
        />
      ) : null}
      {menuBooking ? <BookingMenu key={menuBooking.id} booking={menuBooking} tables={tables} plan={plan} onDone={done} /> : null}
    </div>
  );
}

/** Walk-in: the party and, if they say, a name. Dan seats them now at a free table and opens it; staff may pick another. */
function WalkInForm({ cloud, minutes, tables, onSaved, onClose }: { cloud: Cloud; minutes: number; tables: FloorTable[]; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const [party, setParty] = useState(2);
  const [name, setName] = useState("");
  const [tableId, setTableId] = useState("");
  const [pick, setPick] = useState<BookingPick | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Now, to the minute, when the form opened.
  const [now] = useState(() => new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString());
  // Which tables are held could not be loaded (DAN-211, text 72): said under the list, which stays, and asked again when the call was lost.
  const [tablesFailed, setTablesFailed] = useState<{ party: number; lost: object | null } | null>(null);
  const tablesLost = tablesFailed?.party === party ? tablesFailed : null;
  const tablesAsking = useAskAgain(tablesLost?.lost ?? null);
  const sentKeys = useRef<SentKeys>(new Map());
  useEffect(() => {
    let cancelled = false;
    void getBookingPick(cloud, party, now, minutes)
      .then((next) => {
        if (cancelled) return;
        setPick(next);
        setTablesFailed(null);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setTablesFailed({ party, lost: lostCall(caught) ? {} : null });
      });
    return () => {
      cancelled = true;
    };
  }, [cloud, party, now, minutes, tablesAsking.turn]);
  const held = new Set(pick?.held ?? []);
  // Tables with guests at them say so, and can still be chosen (DAN-211, text 24).
  const inUse = new Set(pick?.busy ?? []);
  const chosen = tableId && !held.has(tableId) ? tableId : "";
  // A table staff chose that is still open: whose bill it is, asked first (DAN-275). `canStartNew` is false while something there is to pay.
  const [asking, setAsking] = useState<{ tableId: string; canStartNew: boolean } | null>(null);
  const ask = asking && asking.tableId === chosen ? asking : null;

  async function save(event: React.FormEvent | null, sitting?: Sitting) {
    event?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (chosen && !sitting) {
        const question = sittingQuestion(await tableNowById(cloud, chosen));
        if (question) {
          setAsking({ tableId: chosen, canStartNew: question.canStartNew });
          setBusy(false);
          return;
        }
      }
      // One press, one party seated (DAN-211, text 57): the same details go with the same key, for as long as this form is open.
      const details = [party, name.trim(), chosen, sitting ?? ""];
      await walkIn(cloud, party, name.trim() || null, chosen || null, sitting, sendKeyForMark(JSON.stringify(details), sentKeys.current));
      onSaved();
    } catch (caught) {
      setError(cloudMessage(caught, t));
      setBusy(false);
    }
  }

  return (
    <Dialog open title={t("bookingsWalkIn")} onClose={onClose}>
      <form className="space-y-stack" onSubmit={(event) => void save(event)} data-testid="walk-in-form">
        <SelectField label={t("bookingsParty")} name="walk-in-party" value={String(party)} onChange={(event) => setParty(Number(event.target.value))} data-testid="walk-in-party">
          {Array.from({ length: MAX_PARTY }, (_, index) => index + 1).map((n) => (
            <option key={n} value={n}>
              {n === 1 ? t("bookingsPartyOne") : t("bookingsPartyMany").replace("{n}", String(n))}
            </option>
          ))}
        </SelectField>
        <TextField label={t("bookingsWalkInName")} name="walk-in-name" value={name} maxLength={60} autoComplete="off" onChange={(event) => setName(event.target.value)} data-testid="walk-in-name" />
        <div>
          <SelectField label={t("bookingsTable")} name="walk-in-table" value={chosen} onChange={(event) => setTableId(event.target.value)} data-testid="walk-in-table">
            <option value="">{t("bookingsTableDan")}</option>
            {tables.map((table) => (
              <option key={table.id} value={table.id} disabled={held.has(table.id)}>
                {tableWords(table, held.has(table.id), t, inUse.has(table.id))}
              </option>
            ))}
          </SelectField>
          <Hint className="mt-2">{t("bookingsWalkInHint")}</Hint>
          {tablesLost ? <CouldNotLoad className="mt-2" message={t("bookingsTablesFailed")} again={tablesAsking.again} testId="walk-in-tables-failed" /> : null}
        </div>
        {error ? (
          <p className="notice-bad type-hint" role="alert" data-testid="walk-in-error">
            {error}
          </p>
        ) : null}
        {ask ? (
          <div className="space-y-stack" data-testid="walk-in-sitting">
            <p>{t("sittingAsk").replace("{table}", tables.find((table) => table.id === chosen)?.name ?? "")}</p>
            <div className="flex flex-wrap gap-3">
              <Button type="button" busy={busy} onClick={() => void save(null, "KEEP")} data-testid="walk-in-sitting-keep">
                {t("sittingKeep")}
              </Button>
              {ask.canStartNew ? (
                <Button type="button" variant="neutral" disabled={busy} onClick={() => void save(null, "NEW")} data-testid="walk-in-sitting-new">
                  {t("sittingNew")}
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <Button type="submit" busy={busy} data-testid="walk-in-save">
            {t("bookingsWalkInSeat")}
          </Button>
        )}
      </form>
    </Dialog>
  );
}
