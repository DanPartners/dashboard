"use client";

import { useEffect, useMemo, useState } from "react";
import {
  bookingActions,
  bookingLabel,
  cancelBooking,
  finishBooking,
  getBookingPick,
  londonDay,
  londonTime,
  moveBooking,
  noShowBooking,
  restoreBooking,
  seatBooking,
  stateWord,
  sendBookingEmail,
  canSendEmailAgain,
  type Booking,
  type BookingPick,
} from "@/lib/bookings";
import { getTablesNow, sittingQuestion, tableNowById, type FloorTable, type Sitting } from "@/lib/floor";
import { tableFeatures } from "@/lib/flows";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { featureState, type ShopPlan } from "@/lib/plans";
import { useShop } from "@/lib/shop-context";
import { BookingForm } from "./booking-form";
import { lostCall } from "@/lib/ask-again";
import { useAskAgain } from "@/lib/use-ask-again";
import { CouldNotLoad } from "./could-not-load";
import { Button, Dialog, Hint, TextField } from "./ui";

const STEPS: Record<string, CopyKey> = {
  made: "bookingsStepMade",
  changed: "bookingsStepChanged",
  moved: "bookingsStepMoved",
  seated: "bookingsStepSeated",
  cancelled: "bookingsStepCancelled",
  no_show: "bookingsStepNoShow",
  finished: "bookingsStepFinished",
  restored: "bookingsStepRestored",
  email_failed: "bookingsStepEmailFailed",
};

export const SOURCE_WORDS: Record<Booking["source"], CopyKey> = { phone: "bookingsSourcePhone", online: "bookingsSourceOnline", walk_in: "bookingsSourceWalkIn" };
export const STATE_WORDS: Record<Booking["state"], CopyKey> = { booked: "bookingsStateBooked", seated: "bookingsStateSeated", cancelled: "bookingsStateCancelled", no_show: "bookingsStateNoShow" };

/** A moment as staff read it: the London day and clock. */
const when = (iso: string) => `${londonDay(new Date(iso))} ${londonTime(iso)}`;

/**
 * One booking's menu (RK, 15 Dec 2026, DAN-157), from the Bookings page and
 * the floor plan: Seat, Move to another table, Change, Cancel (with a
 * reason), No-show (from its start) and Details. On Basic a shop that moved
 * down from Pro can still seat, move, cancel and mark no-shows, to wind down;
 * Change needs Dan Pro and table service on, and with table service off Seat
 * opens no table (DAN-169). A slip of the finger is put right without a word
 * to the guest (DAN-211, text 43): Finished ends a seated booking, Not seated
 * yet and Undo No-show put one back to Booked. `onDone` closes it, after an
 * action or without one.
 */
export function BookingMenu({ booking, tables, plan, onDone }: { booking: Booking; tables: FloorTable[]; plan: ShopPlan; onDone: () => void }) {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const tableOn = tableFeatures(shop.snapshot?.ordering.settings ?? { table: false });
  const cloudUrl = session?.cloudUrl ?? "";
  const cloudToken = session?.cloudToken ?? "";
  const cloud = useMemo(() => ({ url: cloudUrl, token: cloudToken }), [cloudUrl, cloudToken]);
  const pro = featureState(plan, "BOOKINGS") === "open";
  const [view, setView] = useState<"main" | "move" | "cancel" | "details" | "change" | "said" | "sitting">("main");
  // Seat at a table that is still open asks whose bill it is (DAN-275); `canStartNew` is false while something there is to pay.
  const [canStartNew, setCanStartNew] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // No-show is offered from the start, as the menu opened.
  const [opened] = useState(() => Date.now());
  const started = opened >= new Date(booking.start).getTime();
  const can = bookingActions(booking, { pro, tableOn, started, now: opened });
  // The guest's own number, as a link that calls; a walk-in has none (DAN-211, text 43).
  const callLine = booking.source === "walk_in" || booking.forgotten || !booking.phone ? null : !booking.email ? "bookingsCancelNoEmail" : booking.emailFailed ? "bookingsCancelEmailFailed" : null;
  const tableName = tables.find((table) => table.id === booking.tableId)?.name ?? t("bookingsNoTable");
  const title = `${t("bookingsNumber").replace("{n}", bookingLabel(booking.number))} · ${booking.forgotten ? t("bookingsForgotten") : booking.name}`;

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      onDone();
    } catch (caught) {
      setError(cloudMessage(caught, t));
      setBusy(false);
    }
  }

  // Seat: at a table that is still open, the party keeps the bill that is there or starts a new one (DAN-275).
  async function seat() {
    if (!tableOn || !booking.tableId) return run(() => seatBooking(cloud, booking.id));
    setBusy(true);
    setError(null);
    const question = sittingQuestion(await tableNowById(cloud, booking.tableId));
    if (!question) return run(() => seatBooking(cloud, booking.id));
    setCanStartNew(question.canStartNew);
    setView("sitting");
    setBusy(false);
  }
  const seatWith = (sitting: Sitting) => void run(() => seatBooking(cloud, booking.id, sitting));

  if (view === "change") {
    return <BookingForm cloud={cloud} booking={booking} day={londonDay(new Date(booking.start))} minutes={booking.minutes} tables={tables} onSaved={() => onDone()} onClose={() => setView("main")} />;
  }

  const back = (
    <Button type="button" variant="neutral" disabled={busy} onClick={() => setView("main")} data-testid="booking-menu-back">
      {t("bookingsBack")}
    </Button>
  );

  return (
    <Dialog open title={title} onClose={onDone}>
      <div className="space-y-stack" data-testid="booking-menu" data-id={booking.id} data-state={booking.state}>
        <p className="type-hint text-ink-soft">
          {when(booking.start)} · {booking.party === 1 ? t("bookingsPartyOne") : t("bookingsPartyMany").replace("{n}", String(booking.party))} · {tableName} · {t(SOURCE_WORDS[booking.source])} ·{" "}
          {t(stateWord(booking))}
        </p>
        {error ? (
          <p className="notice-bad type-hint" role="alert" data-testid="booking-menu-error">
            {error}
          </p>
        ) : null}
        {view === "main" ? (
          <>
            {booking.forgotten ? null : (
              <p className="space-y-1">
                <span className="block">{booking.phone}</span>
                {booking.email ? <span className="block break-all">{booking.email}</span> : null}
                {booking.note ? <span className="block text-ink-soft">{booking.note}</span> : null}
              </p>
            )}
            {booking.emailFailed ? (
              <div className="flex flex-wrap items-center gap-3 notice-bad type-hint" data-testid="booking-email-failed">
                <p className="min-w-0 flex-1">{t("bookingsEmailFailed")}</p>
                {/* Staff can send it once more (DAN-211, text 53); the cloud tries a few times within the hour by itself too. */}
                {canSendEmailAgain(booking) ? (
                  <Button
                    type="button"
                    variant="neutral"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      setError(null);
                      void sendBookingEmail(cloud, booking.id)
                        .then((sent) => {
                          if (sent.emailFailed) {
                            setError(t("bookingsEmailStillFailed"));
                            setBusy(false);
                          } else onDone();
                        })
                        .catch((caught: unknown) => {
                          setError(cloudMessage(caught, t));
                          setBusy(false);
                        });
                    }}
                    data-testid="booking-email-again"
                  >
                    {t("bookingsEmailAgain")}
                  </Button>
                ) : null}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-3">
              {can.seat ? (
                <Button type="button" disabled={busy} onClick={() => void seat()} data-testid="booking-seat">
                  {t("bookingsSeat")}
                </Button>
              ) : null}
              {can.finish ? (
                <Button type="button" variant="neutral" disabled={busy} onClick={() => void run(() => finishBooking(cloud, booking.id))} data-testid="booking-finish">
                  {t("bookingsFinish")}
                </Button>
              ) : null}
              {can.notSeated ? (
                <Button
                  type="button"
                  variant="neutral"
                  disabled={busy}
                  onClick={() => {
                    setBusy(true);
                    setError(null);
                    // The table that Seat opened stays open: the page says where to close it.
                    void restoreBooking(cloud, booking.id)
                      .then(() => setView("said"))
                      .catch((caught: unknown) => setError(cloudMessage(caught, t)))
                      .finally(() => setBusy(false));
                  }}
                  data-testid="booking-not-seated"
                >
                  {t("bookingsNotSeated")}
                </Button>
              ) : null}
              {can.undoNoShow ? (
                <Button type="button" disabled={busy} onClick={() => void run(() => restoreBooking(cloud, booking.id))} data-testid="booking-undo-no-show">
                  {t("bookingsUndoNoShow")}
                </Button>
              ) : null}
              {can.move ? (
                <Button type="button" variant="neutral" disabled={busy} onClick={() => setView("move")} data-testid="booking-move">
                  {t("bookingsMove")}
                </Button>
              ) : null}
              {can.change ? (
                <Button type="button" variant="neutral" disabled={busy} onClick={() => setView("change")} data-testid="booking-change">
                  {t("bookingsChange")}
                </Button>
              ) : null}
              {can.noShow ? (
                <Button type="button" variant="neutral" disabled={busy} onClick={() => void run(() => noShowBooking(cloud, booking.id))} data-testid="booking-no-show">
                  {t("bookingsNoShow")}
                </Button>
              ) : null}
              {can.cancel ? (
                <Button type="button" variant="neutral" disabled={busy} onClick={() => setView("cancel")} data-testid="booking-cancel">
                  {t("bookingsCancel")}
                </Button>
              ) : null}
              <Button type="button" variant="neutral" disabled={busy} onClick={() => setView("details")} data-testid="booking-details">
                {t("bookingsDetails")}
              </Button>
            </div>
          </>
        ) : null}
        {view === "said" ? (
          <div className="space-y-stack">
            <p className="notice-ok" role="status" data-testid="booking-back-to-booked">
              {t("bookingsBackToBooked")}
            </p>
            <Button type="button" variant="neutral" onClick={onDone} data-testid="booking-said-close">
              {t("bookingsBack")}
            </Button>
          </div>
        ) : null}
        {view === "sitting" ? (
          <div className="space-y-stack" data-testid="booking-sitting">
            <p>{t("sittingAsk").replace("{table}", tableName)}</p>
            <div className="flex flex-wrap gap-3">
              <Button type="button" disabled={busy} onClick={() => seatWith("KEEP")} data-testid="booking-sitting-keep">
                {t("sittingKeep")}
              </Button>
              {canStartNew ? (
                <Button type="button" variant="neutral" disabled={busy} onClick={() => seatWith("NEW")} data-testid="booking-sitting-new">
                  {t("sittingNew")}
                </Button>
              ) : null}
              {back}
            </div>
          </div>
        ) : null}
        {view === "move" ? <MoveList cloud={cloud} booking={booking} tables={tables} busy={busy} onMove={(tableId) => void run(() => moveBooking(cloud, booking.id, tableId))} back={back} /> : null}
        {view === "cancel" ? (
          <form
            className="space-y-stack"
            onSubmit={(event) => {
              event.preventDefault();
              if (reason.trim()) void run(() => cancelBooking(cloud, booking.id, reason.trim()));
            }}
          >
            {callLine ? (
              <p className="notice type-hint" role="note" data-testid="booking-cancel-call">
                {t(callLine).split("{phone}")[0]}
                <a href={`tel:${booking.phone.replace(/[^\d+]/g, "")}`} className="whitespace-nowrap underline underline-offset-4">
                  {booking.phone}
                </a>
                {t(callLine).split("{phone}")[1]}
              </p>
            ) : null}
            <TextField
              label={t("bookingsCancelReason")}
              name="booking-cancel-reason"
              value={reason}
              maxLength={200}
              required
              hint={reason.trim() ? (booking.email ? t("bookingsCancelReasonHint") : undefined) : t(booking.email ? "bookingsCancelReasonNeeded" : "bookingsCancelReasonOwn")}
              autoComplete="off"
              onChange={(event) => setReason(event.target.value)}
              data-testid="booking-cancel-reason"
            />
            <div className="flex flex-wrap gap-3">
              <Button type="submit" busy={busy} why={!reason.trim() && t("whyReason")} data-testid="booking-cancel-confirm">
                {t("bookingsCancelConfirm")}
              </Button>
              {back}
            </div>
          </form>
        ) : null}
        {view === "details" ? (
          <div className="space-y-stack" data-testid="booking-history">
            <p className="type-hint">{t("bookingsMadeBy").replace("{by}", booking.madeBy).replace("{at}", when(booking.madeAt))}</p>
            <ul className="list-card">
              {booking.history.map((step, index) => (
                <li key={index} className="px-2 py-2 type-hint">
                  <span className="tabular-nums text-ink-soft">{when(step.at)}</span> · {STEPS[step.action] ? t(STEPS[step.action]) : step.action}
                  {step.detail ? <span className="text-ink-soft"> · {step.detail}</span> : null} · {step.by}
                </li>
              ))}
            </ul>
            {back}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

/**
 * Move to another table: the free tables with enough seats first, then the
 * free small ones, then those held then, refused. A seated party's orders and
 * phones go along, and join the bill of whoever sits at the new table, so a
 * table with guests at it is marked "in use" (DAN-211, text 52).
 */
function MoveList({
  cloud,
  booking,
  tables,
  busy,
  onMove,
  back,
}: {
  cloud: { url: string; token: string };
  booking: Booking;
  tables: FloorTable[];
  busy: boolean;
  onMove: (tableId: string) => void;
  back: React.ReactNode;
}) {
  const { t } = useI18n();
  const [pick, setPick] = useState<BookingPick | null>(null);
  // The tables could not be loaded (DAN-211, text 72): said in place of the list, asked again when the call was lost, and "Back" stays.
  const [failed, setFailed] = useState<{ lost: object | null } | null>(null);
  const asking = useAskAgain(failed?.lost ?? null);
  const [inUse, setInUse] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    let cancelled = false;
    void getBookingPick(cloud, booking.party, booking.start, booking.minutes, booking.id)
      .then((next) => {
        if (cancelled) return;
        setPick(next);
        setFailed(null);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setFailed({ lost: lostCall(caught) ? {} : null });
      });
    // Without it the list still works: only the mark is missing.
    void getTablesNow(cloud)
      .then((now) => {
        if (!cancelled) setInUse(new Set(now.filter((entry) => entry.busy && entry.tableId).map((entry) => entry.tableId as string)));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [cloud, booking.party, booking.start, booking.minutes, booking.id, asking.turn]);

  if (!pick) {
    return (
      <div className="space-y-stack">
        {failed ? <CouldNotLoad message={t("bookingsTablesFailed")} again={asking.again} testId="booking-move-failed" /> : <p className="text-ink-soft">{t("bookingsPicking")}</p>}
        {back}
      </div>
    );
  }
  const held = new Set(pick.held);
  const fits = (table: FloorTable) => !table.seats || table.seats >= booking.party;
  const rank = (table: FloorTable) => (held.has(table.id) ? 2 : fits(table) ? 0 : 1);
  const others = tables.filter((table) => table.id !== booking.tableId).sort((a, b) => rank(a) - rank(b));
  return (
    <div className="space-y-stack">
      <Hint>{t("bookingsMoveHint")}</Hint>
      <ul className="list-card" data-testid="booking-move-list">
        {others.map((table) => {
          const taken = held.has(table.id);
          return (
            <li key={table.id}>
              <button
                type="button"
                disabled={busy || taken}
                onClick={() => onMove(table.id)}
                className="flex min-h-control w-full cursor-pointer items-center gap-3 px-2 py-2 text-left hover:bg-tint-1 disabled:cursor-not-allowed disabled:opacity-50"
                data-testid="booking-move-table"
                data-table={table.id}
                data-held={taken ? "true" : "false"}
              >
                <span className="min-w-0 flex-1 type-sub" data-in-use={inUse.has(table.id) ? "true" : undefined}>
                  {inUse.has(table.id) ? t("bookingsInUse").replace("{name}", table.name) : table.name}
                </span>
                <span className="type-hint text-ink-soft">
                  {taken ? t("bookingsHeld") : table.seats ? t("bookingsTooSmall").replace("{n}", String(table.seats)) : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {back}
    </div>
  );
}
