"use client";

import { ArrowLeftRight, BellRing, CalendarDays, CreditCard, DoorClosed, DoorOpen, KeyRound, Landmark, List, Plus, Printer, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_BOARD, columnOf } from "@/lib/board";
import { floorWindow, getBookings, londonTime, onBookings, restOfToday, tileBooking, untabled, type Booking } from "@/lib/bookings";
import { isDanError } from "@/lib/errors";
import {
  CALL_WORDS,
  CHECK_EVERY_MS,
  EMPTY_PLAN,
  MAX_AREA_CHARS,
  MAX_AREAS,
  addTables,
  seatsTyped,
  closeTable,
  counts,
  getFloorPlan,
  getTableCalls,
  getTableKeyLog,
  getTablesNow,
  guestName,
  liveNow,
  markTablePaid,
  partyNow,
  minutesSince,
  movedWords,
  moveParty,
  moveTargets,
  newId,
  onFloorPlan,
  openCollection,
  openTable,
  payingByCard,
  printTableBill,
  reissueTableKey,
  removeArea,
  roomChoices,
  roomTiles,
  saveFloorPlan,
  sections,
  seeTableCalls,
  setTablePaying,
  sinceLabel,
  waitingCalls,
  type FloorPlan,
  type Tab,
  type TableKeyIssue,
  type TableNow,
  type Tile,
  type WaitingCall,
  keyDate,
  tableNameParts,
} from "@/lib/floor";
import { placeBeside, tableBrief } from "@/lib/floor-layout";
import { percentOf, piecesIn, roomRects, type RoomTable } from "@/lib/floor-room";
import { kindOf, tableFeatures } from "@/lib/flows";
import { capabilitiesOf } from "@/lib/shop-capabilities";
import { CREATE_ORDER_ROUTE } from "@/lib/focus";
import { growFrom, useSurface } from "@/lib/surface";
import { formatClock, formatPence, orderLabel, primaryName } from "@/lib/format";
import { cloudMessage, messageForError, useI18n } from "@/lib/i18n";
import { isToPay } from "@/lib/paying";
import { CHECK_EVERY_MS as PRINTERS_CHECK_MS, getPrinting, onPrinting, STATE_WORDS as PRINTER_WORDS, type PrinterStatus } from "@/lib/printers";
import { useShop } from "@/lib/shop-context";
import type { Order } from "@/lib/types";
import { useUnsaved } from "./leave-guard";
import { BookingMenu, STATE_WORDS } from "./booking-menu";
import { useSoundAllowed } from "./new-order-sound";
import { printBill } from "./print-ticket";
import { FloorLayoutEditor } from "./floor-layout-editor";
import { usePlan } from "./pro-feature";
import { useVisitor } from "./visitor-view";
import { trackTabClass } from "./button-style";
import { lostCall } from "@/lib/ask-again";
import { useAskAgain } from "@/lib/use-ask-again";
import { CouldNotLoad } from "./could-not-load";
import { Button, buttonClass, PageTitle, Pill, SelectField, TextField } from "./ui";
import { atTable } from "@/lib/transfers";
import { useTransfers } from "./transfers-provider";
import { same } from "@/lib/own-changes";
import { askLeave } from "@/lib/unsaved";
import { useDock } from "@/lib/use-dock";
import { usePhoneSized } from "@/lib/use-wide";

const NO_ORDERS: Order[] = [];
const NO_BOOKINGS: Booking[] = [];

/**
 * The floor plan (RK, 6 and 7 Dec 2026, DAN-81): the shop's tables as a room
 * in the area chosen at the top, in Dan's own colours. A table in use takes
 * the accent wash, an empty one the raised paper. Tapping one opens a small
 * menu beside it. The collection orders and a live bar stay. The owner edits
 * the plan here.
 */
export function FloorPlanView() {
  const { t, locale } = useI18n();
  const shop = useShop();
  const visitor = useVisitor();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const live = Boolean(cloudUrl && cloudToken);
  const tableService = tableFeatures(shop.snapshot?.ordering.settings ?? { table: false });
  const kind = kindOf(shop.snapshot?.ordering.shopType, shop.snapshot?.ordering.settings ?? { table: false });
  const orders = shop.snapshot?.orders ?? NO_ORDERS;
  const { waits: transfers } = useTransfers();
  const [plan, setPlan] = useState<FloorPlan | null>(null);
  const [now, setNow] = useState<TableNow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [roomKey, setRoomKey] = useState<string | null>(null);
  const [transferring, setTransferring] = useState(false);
  const [editing, setEditing] = useState(false);
  const [layingOut, setLayingOut] = useState(false);
  const [clock, setClock] = useState(() => Date.now());
  const [offered, setOffered] = useState(false);
  const [seeing, setSeeing] = useState<string | null>(null);
  // Bookings today and tomorrow (DAN-157): tomorrow's, so one just after midnight shows before it.
  const [bookings, setBookings] = useState<Booking[]>(NO_BOOKINGS);
  const [bookingOpen, setBookingOpen] = useState<string | null>(null);
  const shopPlan = usePlan();
  const muted = shop.persisted.soundMuted;
  const [soundAllowed] = useSoundAllowed(muted);
  // Answers can cross on a slow line: only the latest one counts.
  const asked = useRef(0);
  const moveToRef = useRef<(name: string) => void>(() => {});
  const onTransferring = useCallback((active: boolean) => setTransferring(active), []);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const load = useCallback(async () => {
    if (!cloudUrl || !cloudToken) return;
    const ask = ++asked.current;
    try {
      const cloud = { url: cloudUrl, token: cloudToken };
      // A booking list the cloud does not give (a shop that never booked on Basic) leaves the tables as they are.
      const span = floorWindow(new Date());
      const [nextPlan, nextNow, nextBookings] = await Promise.all([getFloorPlan(cloud), getTablesNow(cloud), getBookings(cloud, span.day, span.days).catch(() => null)]);
      if (ask !== asked.current) return;
      setPlan(nextPlan);
      setNow(nextNow);
      if (nextBookings) setBookings(nextBookings);
      setError(null);
    } catch (caught) {
      if (ask === asked.current) setError(cloudMessage(caught, tRef.current));
    }
  }, [cloudUrl, cloudToken]);

  // Again when the plan or a booking changes on any device and every half minute; the effect below loads it first, and whenever an order changes.
  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    const tick = () => {
      if (!cancelled) void load();
    };
    const stop = onFloorPlan(tick);
    const stopBookings = onBookings(tick);
    const timer = window.setInterval(tick, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      stop();
      stopBookings();
      window.clearInterval(timer);
    };
  }, [live, load]);
  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    const tick = () => {
      if (!cancelled) void load();
    };
    tick();
    return () => {
      cancelled = true;
    };
  }, [live, load, orders]);
  // How long each table has been busy moves on by itself.
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Whether guests can call staff (DAN-132): Dan Pro, eat-in on, and the owner has not turned it off.
  useEffect(() => {
    if (!cloudUrl || !cloudToken || !tableService) return;
    let cancelled = false;
    getTableCalls({ url: cloudUrl, token: cloudToken })
      .then((settings) => {
        if (!cancelled) setOffered(settings.offered.length > 0);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [cloudUrl, cloudToken, tableService]);

  // The two notes of a new call are the menu's, on every page (`useTableCalls`, DAN-211, text 54): here only the list.
  const calls = useMemo(() => waitingCalls(now), [now]);

  // Close table, from the question under the calls (DAN-275).
  const [closing, setClosing] = useState<string | null>(null);
  const closeNow = async (tableId: string) => {
    if (!cloudUrl || !cloudToken) return;
    setClosing(tableId);
    try {
      await closeTable({ url: cloudUrl, token: cloudToken }, tableId);
    } catch (caught) {
      // Another tablet closed it first: one answer is enough.
      if (!isDanError(caught) || caught.code !== "table_not_open") setError(cloudMessage(caught, t));
    } finally {
      setClosing(null);
      void load();
    }
  };
  const see = async (call: WaitingCall) => {
    if (!cloudUrl || !cloudToken) return;
    setSeeing(call.id);
    try {
      await seeTableCalls({ url: cloudUrl, token: cloudToken }, call.tableId, call.id);
      await load();
    } catch (caught) {
      setError(cloudMessage(caught, t));
    } finally {
      setSeeing(null);
    }
  };

  // Tapping anywhere but a table or its menu lets go of the table; so does Escape.
  useEffect(() => {
    if (!selected) return;
    const away = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("[data-floor-keep]")) return;
      setSelected(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [selected]);

  const shown = plan ?? EMPTY_PLAN;
  const tally = useMemo(() => counts(shown, now), [shown, now]);
  const choices = useMemo(() => roomChoices(shown, now), [shown, now]);
  const currentRoom = choices.some((choice) => choice.key === roomKey) ? roomKey : (choices[0]?.key ?? null);
  const allTiles = useMemo(() => sections(shown, now).flatMap((section) => section.tiles), [shown, now]);
  const tileKey = (tile: Tile) => tile.table?.id ?? `off:${tile.now.name}`;
  const chosen = selected ? (allTiles.find((tile) => tileKey(tile) === selected) ?? null) : null;
  const targetIds = useMemo(() => {
    if (!transferring || !chosen?.now.name) return new Set<string>();
    return new Set(moveTargets(shown, now, chosen.now.name).map((entry) => entry.table.id));
  }, [transferring, chosen, shown, now]);
  const roomName = (choice: (typeof choices)[number]) => {
    if (choice.offPlan) return t("floorOffPlan");
    if (choice.area) return choice.area.name;
    return choices.length === 1 ? t("floorRoom") : t("floorNoArea");
  };
  const onMenuDone = useCallback(() => {
    void load();
  }, [load]);
  const clockDate = new Date(clock);
  const menuBooking = bookingOpen ? (bookings.find((booking) => booking.id === bookingOpen) ?? null) : null;
  const pickTile = (tile: Tile) => {
    if (transferring && chosen) {
      const hit = moveTargets(shown, now, chosen.now.name).find((entry) => entry.table.id === tile.table?.id);
      if (hit) moveToRef.current(hit.table.name);
      return;
    }
    const key = tileKey(tile);
    setSelected((current) => (current === key ? null : key));
  };

  const title = <PageTitle title={t("navFloor")} gloss={t("navFloorZh")} className="mb-4" />;
  if (!live) {
    return (
      <section data-testid="floor-page">
        {title}
        <p className="text-ink-soft" data-testid="floor-need-cloud">
          {t("floorNeedCloud")}
        </p>
      </section>
    );
  }
  if (!tableService) {
    return (
      <section data-testid="floor-page">
        {title}
        <p className="text-ink-soft" data-testid="floor-need-tables">
          {t(capabilitiesOf(kind).tableService ? "floorNeedTableService" : "floorNotForKind")}
        </p>
      </section>
    );
  }
  // While an editor is open the calls stay in sight above it, with Seen: what was typed in the editor stays (DAN-211, text 54).
  const callsPanel = <CallsPanel calls={calls} clock={clock} seeing={seeing} canSee={!visitor} onSee={(call) => void see(call)} />;
  if (editing && plan) {
    return (
      <section data-testid="floor-page">
        {title}
        {callsPanel}
        <FloorEditor
          plan={plan}
          now={now}
          cloud={{ url: cloudUrl!, token: cloudToken! }}
          onSaved={(saved) => {
            setPlan(saved);
            setEditing(false);
            void load();
          }}
          onCancel={() => setEditing(false)}
        />
      </section>
    );
  }

  if (layingOut && plan) {
    return (
      <section data-testid="floor-page">
        {title}
        {callsPanel}
        <FloorLayoutEditor
          plan={plan}
          now={now}
          cloud={{ url: cloudUrl!, token: cloudToken! }}
          onSaved={(saved) => {
            setPlan(saved);
            setLayingOut(false);
            void load();
          }}
          onCancel={() => setLayingOut(false)}
        />
      </section>
    );
  }

  const empty = plan !== null && plan.tables.length === 0 && allTiles.length === 0;
  return (
    <section data-testid="floor-page">
      {title}
      {offered && !muted && soundAllowed === false ? (
        <p className="mb-4 notice type-hint" role="status" data-testid="floor-calls-sound">
          {t("floorCallsSound")}
        </p>
      ) : null}
      {callsPanel}
      {/* A table where everything is paid and finished: asked to be closed, so that the next guests start a new bill (DAN-275). */}
      {visitor
        ? null
        : now
            .filter((table) => table.allPaid && table.session && table.tableId)
            .map((table) => (
              <p key={table.tableId} className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 notice" role="status" data-testid="floor-all-paid" data-table={table.name}>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">
                    {t("table")} {table.name}
                  </span>{" "}
                  · {t("floorAllPaid")}
                </span>
                <Button variant="neutral" busy={closing === table.tableId} onClick={() => void closeNow(table.tableId ?? "")} data-testid="floor-all-paid-close">
                  {t("floorCloseTable")}
                </Button>
              </p>
            ))}
      {error ? (
        <p className="mb-4 notice-bad" role="alert" data-testid="floor-error">
          {error}
        </p>
      ) : null}
      {plan === null && !error ? <p className="text-ink-soft">…</p> : null}
      {empty ? (
        <div className="card px-6 py-12 text-center" data-testid="floor-empty">
          <p className="type-sub">{t("floorEmpty")}</p>
          {!visitor ? (
            <>
              <p className="mt-1 text-ink-soft">{t("floorEmptyOwner")}</p>
              <Button className="mt-4" onClick={() => setEditing(true)} data-testid="floor-start">
                {t("floorStart")}
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
      {!empty && plan ? (
        <div className="overflow-hidden card" data-testid="floor-canvas">
          <div className="flex flex-col gap-3 px-4 pt-4 pb-2 sm:px-5 sm:pt-5">
            <div role="tablist" aria-label={t("floorAreas")} className="flex justify-center">
              <div className="inline-flex max-w-full overflow-x-auto rounded-control bg-tint-2">
                {choices.map((choice) => {
                  const open = choice.key === currentRoom;
                  return (
                    <button
                      key={choice.key}
                      type="button"
                      role="tab"
                      aria-selected={open}
                      data-floor-keep
                      data-testid="floor-area-tab"
                      data-area={choice.key}
                      onClick={() => setRoomKey(choice.key)}
                      className={`${trackTabClass(open)} shrink-0 px-5`}
                    >
                      {roomName(choice)}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex rounded-control bg-tint-2" data-testid="floor-tabs">
                {(["all", "busy", "free"] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    data-floor-keep
                    data-testid="floor-tab"
                    data-tab={key}
                    aria-pressed={tab === key}
                    onClick={() => setTab(key)}
                    className={`${trackTabClass(tab === key)} px-[min(1rem,3.5vw)] whitespace-nowrap`}
                  >
                    {t(key === "all" ? "floorAll" : key === "busy" ? "floorBusy" : "floorFree")} <span className="tabular-nums">{tally[key]}</span>
                  </button>
                ))}
              </div>
              {!visitor ? (
                <div className="flex gap-2">
                  {/* Laying out a room needs a tablet or a computer (DAN-155). */}
                  <div className="hidden md:flex">
                    <Button variant="neutral" onClick={() => setLayingOut(true)} data-testid="floor-layout">
                      {t("floorLayout")}
                    </Button>
                  </div>
                  <Button variant="neutral" onClick={() => setEditing(true)} data-testid="floor-edit">
                    {t("floorEdit")}
                  </Button>
                </div>
              ) : null}
            </div>
            {!visitor ? (
              <p className="type-hint text-ink-soft md:hidden" data-testid="floor-layout-wider">
                {t("floorLayoutWider")}
              </p>
            ) : null}
          </div>
          {/* A booking without a table (a party larger than every table) is said above the room, as a table says its own (DAN-211, text 43). */}
          {untabled(bookings, clockDate).length > 0 ? (
            <ul className="grid gap-1 px-2 pb-2" data-testid="floor-no-table">
              {untabled(bookings, clockDate).map(({ booking, late }) => (
                <li key={booking.id}>
                  <button
                    type="button"
                    data-floor-keep
                    onClick={() => {
                      setSelected(null);
                      setBookingOpen(booking.id);
                    }}
                    className="flex min-h-control w-full cursor-pointer items-center gap-2.5 rounded-row bg-tint-1 px-3 text-left hover:bg-tint-2"
                    data-testid="floor-no-table-booking"
                    data-id={booking.id}
                    data-late={late ? "true" : "false"}
                  >
                    <CalendarDays aria-hidden className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1">
                      {late ? <span className="font-medium text-accent">{t("floorNoTableLate")} </span> : null}
                      <span className="tabular-nums">{londonTime(booking.start)}</span> · {booking.forgotten ? t("bookingsForgotten") : booking.name} ·{" "}
                      {booking.party === 1 ? t("bookingsPartyOne") : t("bookingsPartyMany").replace("{n}", String(booking.party))} · {t("bookingsNoTable")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="px-2 pb-3">
            {choices.map((choice) => {
              const tiles = roomTiles(shown, now, choice.key);
              // Tables not on the plan have no place: they take today's derived seats.
              const pieces = choice.offPlan ? [] : piecesIn(shown, choice.key);
              const rects = roomRects(
                tiles.map((tile) => tile.table ?? { id: tileKey(tile), name: tile.now.name, areaId: null }),
                pieces,
              );
              const label = roomName(choice);
              return (
                <section key={choice.key} hidden={choice.key !== currentRoom} data-testid="floor-area" data-area={choice.key} aria-label={label} className="relative mx-auto aspect-[16/10] w-full">
                  {choice.offPlan ? <p className="absolute top-2 left-3 z-10 max-w-sm text-sm text-ink-soft">{t("floorOffPlanHint")}</p> : null}
                  {pieces.map((piece) => (
                    <div
                      key={piece.id}
                      aria-hidden
                      style={percentOf(piece)}
                      className="pointer-events-none absolute flex items-center justify-center overflow-hidden rounded-[clamp(0.375rem,0.8vw,0.625rem)] border border-rule"
                      data-testid="floor-piece"
                      data-label={piece.label ?? ""}
                    >
                      {piece.label ? <span className="truncate px-1 type-hint text-ink-soft">{piece.label}</span> : null}
                    </div>
                  ))}
                  {tiles.map((tile, index) => {
                    const keep = tab === "all" || (tab === "busy" ? tile.now.busy : !tile.now.busy);
                    const target = Boolean(tile.table && targetIds.has(tile.table.id));
                    if (!keep && !target) return null;
                    return (
                      <TableTile
                        key={tileKey(tile)}
                        tile={tile}
                        rect={rects[index]}
                        clock={clock}
                        booking={tile.table ? tileBooking(bookings, tile.table.id, clockDate) : null}
                        selected={selected === tileKey(tile)}
                        dim={selected !== null && selected !== tileKey(tile) && !transferring}
                        transfer={target}
                        bank={atTable(transfers, tile.now.name).length > 0}
                        onSelect={() => pickTile(tile)}
                      />
                    );
                  })}
                </section>
              );
            })}
          </div>
          <CollectionAside orders={orders} clock={clock} />
        </div>
      ) : null}
      {/* Room for the live bar, so the last tables are not under it; and, on a phone, for the taller bar in which a table is chosen (DAN-211, text 80). */}
      <div aria-hidden className={transferring ? "h-[34dvh] md:h-14" : "h-14"} />
      <LiveBar plan={shown} now={now} orders={orders} locale={locale} />
      {chosen ? (
        <TableMenu
          key={tileKey(chosen)}
          tile={chosen}
          plan={shown}
          now={now}
          orders={orders}
          clock={clock}
          roomKey={currentRoom}
          bookings={chosen.table ? restOfToday(bookings, chosen.table.id, clockDate) : NO_BOOKINGS}
          onBooking={(id) => {
            setSelected(null);
            setBookingOpen(id);
          }}
          moveToRef={moveToRef}
          onTransferring={onTransferring}
          onDone={onMenuDone}
          onClose={() => setSelected(null)}
        />
      ) : null}
      {/* A booking opened from its table's menu (DAN-157): Seat opens the table unless it is busy. */}
      {menuBooking ? (
        <BookingMenu
          key={menuBooking.id}
          booking={menuBooking}
          tables={shown.tables}
          plan={shopPlan}
          onDone={() => {
            setBookingOpen(null);
            void load();
          }}
        />
      ) : null}
    </section>
  );
}

/**
 * One table in the room (DAN-191). Free, it is a soft tint with quiet words.
 * In use, it is ink; with something still to pay, it is red, as what needs
 * someone. The name sits in the middle. A guest paying by card is named
 * on the shape, and the words fit inside it (DAN-146). Its next booking
 * (DAN-157) is a line under the name while it is free, and a calendar badge
 * with the time while it is busy.
 */
function TableTile({
  tile,
  rect,
  clock,
  booking,
  selected,
  dim,
  transfer,
  bank,
  onSelect,
}: {
  tile: Tile;
  rect: RoomTable;
  clock: number;
  booking: { booking: Booking; late: boolean } | null;
  selected: boolean;
  dim: boolean;
  transfer: boolean;
  /** An order from this table waits for its bank transfer (DAN-272). */
  bank: boolean;
  onSelect: () => void;
}) {
  const { t, locale } = useI18n();
  const { now } = tile;
  const minutes = minutesSince(now.since, clock);
  const calling = now.session?.calls?.length ?? 0;
  const card = payingByCard(now.session, clock);
  const paying = now.session?.status === "paying";
  const booked = booking
    ? t(booking.late ? "floorBookedLate" : "floorBooked")
        .replace("{time}", londonTime(booking.booking.start))
        .replace("{n}", String(booking.booking.party))
    : null;
  const nameParts = tableNameParts(now.name);
  const owes = now.toPayPence > 0;
  // The sum carries the words, except where a card or a bank transfer is said in its place.
  const sumSaysIt = !card && !bank && now.orderIds.length > 0;
  const [toPayBefore, toPayAfter] = t("floorToPaySum").split("{sum}");
  return (
    <button
      type="button"
      data-floor-keep
      onClick={onSelect}
      aria-pressed={selected}
      style={percentOf(rect)}
      className={`absolute @container flex min-h-0 min-w-0 cursor-pointer flex-col items-center justify-center p-1 text-center transition-[box-shadow,background-color,color] duration-150 ${rect.round ? "rounded-full" : "rounded-[clamp(0.375rem,0.8vw,0.625rem)]"} ${
        now.toPayPence > 0 ? "bg-accent text-on-accent" : now.busy ? "bg-ink text-paper-raised" : "bg-tint-2 text-ink-soft hover:bg-tint-3"
      } ${selected ? "z-20 ring-2 ring-ink ring-offset-2 ring-offset-paper-raised" : transfer ? "floor-transfer z-10" : paying ? "z-10 ring-2 ring-accent ring-offset-2 ring-offset-paper-raised" : "z-0"}`}
      data-testid="floor-table"
      data-table={now.name}
      data-shape={rect.round ? "round" : "square"}
      data-busy={now.busy ? "true" : "false"}
      data-selected={selected ? "true" : "false"}
      data-dim={dim ? "true" : "false"}
      data-transfer-target={transfer ? "true" : "false"}
      data-to-pay={now.toPayPence > 0 ? "true" : "false"}
      data-session={now.session?.status ?? "none"}
      data-calls={calling}
      data-card-payment={card ? "true" : "false"}
      data-booking={booking ? (booking.late ? "late" : "booked") : "none"}
    >
      <span className="sr-only" data-testid="floor-table-state">
        {now.busy && minutes !== null ? (
          <>
            {t("floorBusy")} · {sinceLabel(minutes, locale)}
          </>
        ) : (
          t(now.busy ? "floorBusy" : "floorFree")
        )}
      </span>
      {/* Too long for its table, a name keeps its last part whole, the part that differs: "Wi… 3" (DAN-211, text 32). */}
      <span className="flex max-w-full font-display text-[clamp(0.85rem,1.5vw,1.35rem)] leading-none tabular-nums" data-testid="floor-table-name">
        <span className="min-w-0 truncate">{nameParts.start}</span>
        {nameParts.last ? <span className="shrink-0 whitespace-pre">{nameParts.last}</span> : null}
      </span>
      {booking && booked && !now.busy ? (
        <span
          className={`mt-1 max-w-full truncate text-[clamp(0.625rem,0.9vw,0.8125rem)] leading-none tabular-nums ${booking.late ? "font-semibold text-accent-deep" : ""}`}
          data-testid="floor-table-booking"
          data-late={booking.late ? "true" : "false"}
        >
          {booked}
        </span>
      ) : null}
      {card ? (
        // The words wrap inside the shape, so they are never cut on a phone (DAN-146).
        <span className="mt-0.5 block w-full min-w-0 px-0.5 text-center text-[clamp(0.625rem,0.9vw,0.8125rem)] leading-tight break-words" data-testid="floor-table-card-payment">
          {t("floorPayingByCard")}
        </span>
      ) : bank ? (
        // Said as a card payment is: the order is not on the board, so the total would not have it (DAN-272).
        // In words where the shape has room for them; on a phone's small one, a bank, and the words are read out.
        <>
          <Landmark aria-hidden className="mt-0.5 size-3.5 shrink-0 @min-[4.5rem]:hidden" />
          <span
            className="sr-only @min-[4.5rem]:not-sr-only @min-[4.5rem]:mt-0.5 @min-[4.5rem]:block @min-[4.5rem]:w-full @min-[4.5rem]:min-w-0 @min-[4.5rem]:px-0.5 @min-[4.5rem]:text-center @min-[4.5rem]:text-[clamp(0.625rem,0.9vw,0.8125rem)] @min-[4.5rem]:leading-tight"
            data-testid="floor-table-bank-transfer"
          >
            {t("awaitingTitle")}
          </span>
        </>
      ) : now.orderIds.length > 0 ? (
        // While something is to pay, that sum takes the total's place: "£3.90 to pay", the words only where the table has room (DAN-211, text 32).
        <span className="mt-1 text-[clamp(0.625rem,0.9vw,0.8125rem)] leading-none tabular-nums">
          {owes && toPayBefore ? (
            <span className="sr-only @min-[4.5rem]:not-sr-only" data-testid="floor-table-to-pay">
              {toPayBefore}
            </span>
          ) : null}
          <span data-testid="floor-table-total">{formatPence(owes ? now.toPayPence : now.totalPence)}</span>
          {owes && toPayAfter ? (
            <span className="sr-only @min-[4.5rem]:not-sr-only" data-testid="floor-table-to-pay">
              {toPayAfter}
            </span>
          ) : null}
        </span>
      ) : null}
      {paying && !card ? <span className="mt-1 text-[clamp(0.625rem,0.9vw,0.8125rem)] leading-none font-semibold">{t("floorPaying")}</span> : null}
      {now.session && !card ? (
        <span className="sr-only" data-testid="floor-table-session">
          {paying ? t("floorPaying") : phonesLabel(now.session.phones, t)}
        </span>
      ) : null}
      {/* Said in words too where the table is big enough for them, so red is not the only sign. */}
      {owes && !sumSaysIt ? (
        <span className="sr-only @min-[4.5rem]:not-sr-only @min-[4.5rem]:mt-0.5 @min-[4.5rem]:text-[clamp(0.625rem,0.9vw,0.8125rem)] @min-[4.5rem]:leading-none" data-testid="floor-table-to-pay">
          {t("floorToPay")}
        </span>
      ) : null}
      {booking && booked && now.busy ? (
        <span
          className={`absolute -top-1 -left-1 flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] shadow-knob ring-2 ring-paper-raised ${booking.late ? "bg-accent text-on-accent" : "bg-paper-raised text-ink"}`}
          data-testid="floor-table-booking"
          data-late={booking.late ? "true" : "false"}
        >
          <CalendarDays aria-hidden className="size-3" />
          <span aria-hidden className="tabular-nums">{londonTime(booking.booking.start)}</span>
          <span className="sr-only">{booked}</span>
        </span>
      ) : null}
      {calling > 0 ? (
        <span className="absolute -top-1 -right-1 flex items-center gap-0.5 rounded-full bg-accent px-1.5 py-0.5 text-[10px] text-on-accent ring-2 ring-paper-raised" data-testid="floor-table-calls">
          <BellRing aria-hidden className="size-3" />
          <span aria-hidden className="tabular-nums">{calling}</span>
          <span className="sr-only">{callsLabel(calling, t)}</span>
        </span>
      ) : null}
    </button>
  );
}

/** "2 calls", "1 call". */
function callsLabel(calls: number, t: (key: "floorOneCall" | "floorCallsCount") => string): string {
  return calls === 1 ? t("floorOneCall") : t("floorCallsCount").replace("{n}", String(calls));
}

/**
 * Calls from tables staff have not seen yet (DAN-132), oldest first, above
 * the tables. Seen tells the guest's phone; it is for anyone signed in but a
 * demo shop's visitor.
 */
function CallsPanel({ calls, clock, seeing, canSee, onSee }: { calls: WaitingCall[]; clock: number; seeing: string | null; canSee: boolean; onSee: (call: WaitingCall) => void }) {
  const { t, locale } = useI18n();
  return (
    <section aria-labelledby="floor-calls-title" aria-live="polite" className={calls.length > 0 ? "mb-4 rounded-panel bg-accent-soft px-5 py-4" : "sr-only"} data-testid="floor-calls" data-count={calls.length}>
      <h2 id="floor-calls-title" className="flex items-center gap-2 type-sub text-accent-deep">
        <BellRing aria-hidden className="size-4" />
        {t("floorCalls")}
        <span className="tabular-nums">· {callsLabel(calls.length, t)}</span>
      </h2>
      {calls.length > 0 ? (
        <>
          <ul className="mt-1 divide-y divide-rule-faint">
            {calls.map((call) => (
              <li key={call.id} className="flex min-h-control flex-wrap items-center gap-x-3 gap-y-1 py-1.5" data-testid="floor-call" data-table={call.table} data-kind={call.kind}>
                <span className="type-sub tabular-nums">{t("floorCallTable").replace("{table}", call.table)}</span>
                <span className={call.kind === "bill" ? "font-medium text-accent-deep" : ""}>{t(CALL_WORDS[call.kind])}</span>
                <span className="ml-auto text-ink-soft tabular-nums">{sinceLabel(minutesSince(call.at, clock) ?? 0, locale)}</span>
                {canSee ? (
                  <Button variant="neutral" busy={seeing === call.id} onClick={() => onSee(call)} data-testid="floor-call-seen">
                    {t("floorCallSeen")}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="mt-1 type-hint text-ink-soft">{t("floorCallsHint")}</p>
        </>
      ) : null}
    </section>
  );
}

/** "2 phones", "1 phone". */
function phonesLabel(phones: number, t: (key: "floorOnePhone" | "floorPhones") => string): string {
  return phones === 1 ? t("floorOnePhone") : t("floorPhones").replace("{n}", String(phones));
}

type Step =
  | { kind: "options" }
  | { kind: "details" }
  | { kind: "pay"; before?: boolean }
  | { kind: "move" }
  /* `failed`: the list did not load, which is not an empty list (DAN-211, text 72). A call that was lost is asked again by itself. */
  | { kind: "print"; printers: PrinterStatus[] | null; failed?: { lost: object | null } }
  | { kind: "close" }
  | { kind: "key"; log: TableKeyIssue[] | null; failed?: { lost: object | null } };

/**
 * A table's menu, kept short: the area and name, one line of phones, time
 * and the bill, then the actions. Details opens the rest (the orders, the
 * session, calls). Opening, closing and taking orders again are for anyone
 * signed in; a new key for the card is the owner's (DAN-130).
 */
function TableMenu({
  tile,
  plan,
  now,
  orders,
  clock,
  roomKey,
  bookings,
  onBooking,
  moveToRef,
  onTransferring,
  onDone,
  onClose,
}: {
  tile: Tile;
  plan: FloorPlan;
  now: TableNow[];
  orders: Order[];
  clock: number;
  roomKey: string | null;
  /** Its bookings today (DAN-157); one tapped opens the booking. */
  bookings: Booking[];
  onBooking: (id: string) => void;
  moveToRef: { current: (name: string) => void };
  onTransferring: (active: boolean) => void;
  onDone: () => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const visitor = useVisitor();
  const session = shop.persisted.session;
  const cloud = { url: session?.cloudUrl ?? "", token: session?.cloudToken ?? "" };
  const board = shop.snapshot?.board ?? DEFAULT_BOARD;
  const table = tile.now;
  const open = table.orderIds.map((id) => orders.find((order) => order.id === id)).filter((order): order is Order => Boolean(order));
  const [step, setStep] = useState<Step>({ kind: "options" });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  // On a phone the step in which a table is chosen is a bar along the foot, so it covers no table (DAN-211, text 80).
  const phone = usePhoneSized();
  const bar = phone && step.kind === "move";
  useEffect(() => {
    if (!bar) return;
    document.documentElement.dataset.floorChoosing = "true";
    return () => {
      delete document.documentElement.dataset.floorChoosing;
    };
  }, [bar]);
  const minutes = minutesSince(table.since, clock);
  const tableId = tile.table?.id ?? null;
  const hasOrders = table.orderIds.length > 0;
  // The party that sits here now, apart from what an earlier one still owes (DAN-211, text 71).
  const party = partyNow(table);
  const partyOrders = open.filter((order) => party.orderIds.includes(order.id));
  // With an earlier party's orders at the table the cloud's total counts both: the party's own is added up here.
  const partyTotal = party.part ? partyOrders.reduce((sum, order) => sum + order.totalPence, 0) : table.totalPence;
  const paying = step.kind === "pay" && step.before ? { pence: party.beforePence, part: "BEFORE" as const } : { pence: party.toPayPence, part: party.part };
  const transfers = atTable(useTransfers().waits, table.name);
  const area = tile.table?.areaId ? plan.areas.find((entry) => entry.id === tile.table?.areaId)?.name : null;
  const seated = minutesSince(table.session?.openedAt ?? table.since, clock);
  const brief = tableBrief([
    table.session ? phonesLabel(table.session.phones, t) : null,
    seated !== null && (table.session || table.since) ? sinceLabel(seated, locale) : null,
    hasOrders ? formatPence(partyTotal) : null,
  ]);
  const heading = area ? t("floorHere").replace("{area}", area).replace("{table}", table.name) : `${t("table")} ${table.name}`;

  const act = async (work: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      setNote(await work());
      setStep({ kind: "options" });
      onDone();
    } catch (caught) {
      setError(cloudMessage(caught, t));
      if (isDanError(caught) && caught.code === "total_changed") onDone();
    } finally {
      setBusy(false);
    }
  };
  const loadPrinters = async () => {
    try {
      const printing = await getPrinting(cloud.url, cloud.token);
      setStep((current) => (current.kind === "print" ? { kind: "print", printers: printing.printers } : current));
    } catch (caught) {
      setStep((current) => (current.kind === "print" ? { kind: "print", printers: null, failed: { lost: lostCall(caught) ? {} : null } } : current));
    }
  };
  // Printing on this device has just stopped the table's phones from ordering (DAN-211, text 51).
  const [stopped, setStopped] = useState(false);
  const choosePrinter = async () => {
    setStep({ kind: "print", printers: null });
    await loadPrinters();
  };
  const loadKeyLog = async (id: string) => {
    try {
      const log = await getTableKeyLog(cloud, id);
      setStep((current) => (current.kind === "key" ? { kind: "key", log } : current));
    } catch (caught) {
      setStep((current) => (current.kind === "key" ? { kind: "key", log: null, failed: { lost: lostCall(caught) ? {} : null } } : current));
    }
  };
  // The printers, or the keys so far, asked again (DAN-211, text 72): by the page when the light is green again, or by "Try again".
  const listAsking = useAskAgain(step.kind === "print" || step.kind === "key" ? (step.failed?.lost ?? null) : null);
  const askListAgain = useEffectEvent(() => {
    if (step.kind === "print") void loadPrinters();
    else if (step.kind === "key" && tableId) void loadKeyLog(tableId);
  });
  useEffect(() => {
    if (listAsking.turn > 0) askListAgain();
  }, [listAsking.turn]);
  // The list of printers follows while it is open (DAN-211, text 38): paper goes in, a printer comes back.
  const choosing = step.kind === "print";
  useEffect(() => {
    if (!choosing) return;
    let gone = false;
    const tick = () =>
      void getPrinting(cloud.url, cloud.token)
        .then((printing) => {
          if (!gone) setStep((current) => (current.kind === "print" ? { kind: "print", printers: printing.printers } : current));
        })
        .catch(() => undefined);
    const stop = onPrinting(tick);
    const timer = window.setInterval(tick, PRINTERS_CHECK_MS);
    return () => {
      gone = true;
      stop();
      window.clearInterval(timer);
    };
  }, [choosing, cloud.url, cloud.token]);
  useEffect(() => {
    onTransferring(step.kind === "move");
    return () => onTransferring(false);
  }, [step.kind, onTransferring]);

  const cloudUrl = cloud.url;
  const cloudToken = cloud.token;
  useEffect(() => {
    const endpoint = { url: cloudUrl, token: cloudToken };
    const tableName = table.name;
    moveToRef.current = (name: string) => {
      void (async () => {
        setBusy(true);
        setError(null);
        setNote(null);
        try {
          // The party goes whole: orders, phones, the bill they share and its seated booking (DAN-211, text 52).
          setNote(movedWords(await moveParty(endpoint, tableName, name), tableName, name, t));
          setStep({ kind: "options" });
          onDone();
        } catch (caught) {
          setError(cloudMessage(caught, t));
          if (isDanError(caught) && caught.code === "total_changed") onDone();
        } finally {
          setBusy(false);
        }
      })();
    };
  }, [moveToRef, cloudUrl, cloudToken, table.name, t, onDone]);

  useLayoutEffect(() => {
    const menu = panel.current;
    const anchor = document.querySelector<HTMLElement>('[data-testid="floor-table"][data-selected="true"]');
    if (!menu || !anchor || bar) return;
    const place = () => {
      const box = anchor.getBoundingClientRect();
      // The table's area is not the one on screen: keep the menu in the corner, off the room.
      if (box.width === 0) {
        setPos({ top: 8, left: 8 });
        return;
      }
      // Its own size, not its box: that is still smaller while it opens.
      const at = placeBeside(
        { top: box.top, left: box.left, width: box.width, height: box.height },
        { width: menu.offsetWidth, height: menu.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      );
      growFrom(menu, box, at);
      setPos(at);
    };
    place();
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
    };
  }, [bar, step.kind, roomKey, table.name, table.orderIds.length, table.totalPence, table.session?.phones, table.session?.status, bookings.length]);

  // It opens from its table and closes back to it, and the focus with it (DAN-302).
  useSurface(panel, () => document.querySelector<HTMLElement>(`[data-testid="floor-table"][data-table="${CSS.escape(table.name)}"]`));

  const chooseKey = async (id: string) => {
    setStep({ kind: "key", log: null });
    await loadKeyLog(id);
  };

  const row = `${buttonClass("neutral")} w-full justify-start gap-2.5 text-left`;
  const listRow = "flex min-h-control w-full cursor-pointer items-center gap-2.5 rounded-row px-2 text-left text-base text-ink hover:bg-tint-1 active:bg-tint-2 disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div
      ref={panel}
      data-floor-keep
      role="dialog"
      tabIndex={-1}
      aria-label={`${t("table")} ${table.name}`}
      style={bar ? undefined : pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: "hidden" }}
      className={
        bar
          ? "no-print fixed inset-x-0 bottom-0 z-40 max-h-[33dvh] overflow-y-auto bg-paper-raised pb-[env(safe-area-inset-bottom)] text-ink shadow-dock"
          : "grows fixed z-40 max-h-[min(70dvh,24rem)] w-[min(16.5rem,calc(100vw-1.5rem))] overflow-y-auto rounded-panel bg-paper-raised text-ink shadow-float"
      }
      data-testid="floor-menu"
      data-table={table.name}
      data-bar={bar ? "true" : undefined}
    >
      {bar ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2" data-testid="floor-move-bar">
          <p className="min-w-0 flex-1 basis-40 leading-tight">
            <span className="type-sub">{heading}</span>{" "}
            <span data-testid="floor-tap-move">{moveTargets(plan, now, table.name).length === 0 ? t("floorNoOtherTables") : t("floorTapMove")}</span>
          </p>
          <Button variant="neutral" disabled={busy} onClick={() => setStep({ kind: "options" })} data-testid="floor-move-cancel">
            {t("cancel")}
          </Button>
          {error ? (
            <p className="notice-bad basis-full type-hint" role="alert" data-testid="floor-menu-error">
              {error}
            </p>
          ) : null}
          {/* Every table by name, wide enough for a finger, for a room whose tables are drawn small. */}
          {moveTargets(plan, now, table.name).length > 0 ? (
            <ul className="-mx-3 flex basis-full gap-2 overflow-x-auto px-3 pb-1" data-testid="floor-move-list">
              {moveTargets(plan, now, table.name).map((entry) => (
                <li key={entry.table.id} className="shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => moveToRef.current(entry.table.name)}
                    className={`${buttonClass("neutral")} min-w-control justify-center tabular-nums`}
                    data-testid="floor-move-choice"
                    data-table={entry.table.name}
                    data-busy={entry.busy ? "true" : "false"}
                  >
                    {entry.table.name}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <div hidden={bar} className={bar ? undefined : "sticky top-0 z-10 flex items-start justify-between gap-2 bg-paper-raised px-4 pt-4 pb-2"}>
        <div className="min-w-0">
          <p className="type-sub leading-tight">{heading}</p>
          {brief ? (
            <p className="mt-0.5 text-sm text-ink-soft tabular-nums" data-testid="floor-menu-brief">
              {brief}
            </p>
          ) : null}
        </div>
        <Button variant="neutral" size="sm" onClick={onClose} className="-mt-1 -mr-1" data-testid="floor-menu-close">
          {t("floorClose")}
        </Button>
      </div>

      {/* The table now, one tap in from Details. */}
      {step.kind === "details" ? (
      <section className="px-4 pt-1 pb-4" data-testid="floor-menu-now" aria-label={t("floorNow")}>
        <h3 className="type-label text-ink-soft">{t("floorNow")}</h3>
        {tile.table ? (
          <p className={`mt-1 type-hint ${table.session?.status === "paying" ? "font-medium text-ink" : "text-ink-soft"}`} data-testid="floor-menu-session" data-status={table.session?.status ?? "none"}>
            {table.session?.status === "paying"
              ? t("floorSessionPaying")
              : table.session
                ? `${t("floorSessionOpen").replace("{time}", formatClock(new Date(table.session.openedAt)))} · ${phonesLabel(table.session.phones, t)} · ${t(table.session.openedBy === "staff" ? "floorByStaff" : "floorByGuest")}`
                : t("floorSessionNone")}
          </p>
        ) : null}
        {(() => {
          // A guest paying for the table's cart by card (DAN-146): who, and since when.
          const card = payingByCard(table.session, clock);
          return card ? (
            <p className="mt-1 flex items-start gap-1.5 type-hint font-medium" data-testid="floor-menu-card-payment">
              <CreditCard aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{t("floorCardPayment").replace("{name}", guestName(card.by, t("floorGuestN"))).replace("{time}", formatClock(new Date(card.since)))}</span>
            </p>
          ) : null;
        })()}
        {tableId && (table.session?.calls?.length ?? 0) > 0 ? (
          <ul className="mt-2 divide-y divide-rule-faint rounded-row bg-accent-soft px-3" data-testid="floor-menu-calls">
            {table.session!.calls.map((call) => (
              <li key={call.id} className="flex min-h-control items-center gap-2 py-1" data-testid="floor-menu-call" data-kind={call.kind}>
                <BellRing aria-hidden className="size-4 shrink-0 text-accent-deep" />
                <span className="type-sub">{t(CALL_WORDS[call.kind])}</span>
                <span className="text-ink-soft tabular-nums">{sinceLabel(minutesSince(call.at, clock) ?? 0, locale)}</span>
                {!visitor ? (
                  <Button
                    variant="neutral"
                    className="ml-auto"
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        await seeTableCalls(cloud, tableId, call.id);
                        return "";
                      })
                    }
                    data-testid="floor-menu-call-seen"
                  >
                    {t("floorCallSeen")}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {/* Paid by bank transfer and not seen yet (DAN-272): not on the board, so not among the orders below. */}
        {transfers.map((entry) => (
          <Link key={entry.id} href="/shop/orders" className="mt-1 flex min-h-control items-center rounded-row bg-warn-soft px-3 py-1.5 font-medium text-warn-ink tabular-nums" data-testid="floor-menu-bank-transfer">
            <span className="min-w-0">
              {t("awaitingTitle")} · {formatPence(entry.totalPence)} · <span className="whitespace-nowrap">{entry.reference}</span>
            </span>
          </Link>
        ))}
        {hasOrders ? (
          <>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-3">
              <span className="type-sub">{t("floorBusy")}</span>
              <span className="text-ink-soft">{party.orderIds.length === 1 ? t("floorOneOrder") : t("floorOrders").replace("{n}", String(party.orderIds.length))}</span>
              {table.since && minutes !== null ? (
                <span className="text-ink-soft" data-testid="floor-menu-since">
                  {t("floorFirstOrder").replace("{time}", formatClock(new Date(table.since)))} · {sinceLabel(minutes, locale)}
                </span>
              ) : null}
            </p>
            <ul className="mt-2 divide-y divide-rule-faint">
              {party.orderIds.map((id) => {
                const order = open.find((entry) => entry.id === id);
                const column = order ? columnOf(board, order) : null;
                return (
                  <li key={id}>
                    {/* Number and price on the first line, the rest on the second: nothing is cut off or pushed sideways in a narrow panel (DAN-211, text 51). */}
                    <Link href={`/shop/orders/${id}`} className="block min-h-control py-1.5 hover:bg-tint-1" data-testid="floor-menu-order" data-order={id}>
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="type-sub tabular-nums">{order ? orderLabel(order.number) : "…"}</span>
                        {order ? (
                          <span className="tabular-nums" data-testid="floor-menu-order-total">
                            {formatPence(order.totalPence)}
                          </span>
                        ) : null}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        {order ? <span className="text-ink-soft tabular-nums">{formatClock(new Date(order.createdAt))}</span> : null}
                        {column ? <span className="text-ink-soft">{primaryName(column.nameEn, column.nameZh, locale)}</span> : null}
                        {order && isToPay(order) ? <Pill tone="warn">{t("floorToPay")}</Pill> : null}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 flex justify-between border-t border-rule-faint pt-2 type-sub tabular-nums">
              <span>{t("tillTotal")}</span>
              <span data-testid="floor-menu-total">{formatPence(partyTotal)}</span>
            </p>
            {party.toPayPence > 0 ? (
              <p className="flex justify-between font-medium text-warn-ink tabular-nums">
                <span>{t("floorToPay")}</span>
                <span data-testid="floor-menu-to-pay">{formatPence(party.toPayPence)}</span>
              </p>
            ) : null}
            {/* What an earlier party still owes stands apart, with its own Mark paid (DAN-211, text 71). */}
            {party.beforePence > 0 ? (
              <p className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-rule-faint pt-2 font-medium text-warn-ink tabular-nums" data-testid="floor-menu-before">
                <span>{t("floorBefore").replace("{total}", formatPence(party.beforePence))}</span>
                <Button variant="ok" size="sm" disabled={busy} onClick={() => setStep({ kind: "pay", before: true })} data-testid="floor-before-paid">
                  {t("floorMarkPaid")}
                </Button>
              </p>
            ) : null}
          </>
        ) : transfers.length === 0 ? (
          <p className="mt-1 text-ink-soft">{t(table.session ? "floorNoOrdersYet" : "floorNoOrders")}</p>
        ) : null}
        <Button variant="neutral" className="mt-3" onClick={() => setStep({ kind: "options" })} data-testid="floor-details-back">
          {t("floorBack")}
        </Button>
      </section>
      ) : null}

      {/* What can be done here. Hidden while Details is open, so the menu stays short. */}
      {step.kind === "details" || bar ? null : (
      <section className="px-3 pb-3" data-testid="floor-menu-options" aria-label={t("floorOptions")}>
        {step.kind === "options" && bookings.length > 0 ? (
          <div className="mt-1 border-b border-rule-faint pb-2" data-testid="floor-menu-bookings">
            <p className="px-2 type-tag text-ink-soft">{t("floorBookingsToday")}</p>
            <ul className="mt-1 grid">
              {bookings.map((booking) => (
                <li key={booking.id}>
                  <button type="button" onClick={() => onBooking(booking.id)} className={listRow} data-testid="floor-menu-booking" data-id={booking.id} data-state={booking.state}>
                    <CalendarDays aria-hidden className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">
                      <span className="tabular-nums">{londonTime(booking.start)}</span> · {booking.forgotten ? t("bookingsForgotten") : booking.name} · <span className="tabular-nums">{booking.party}</span>
                    </span>
                    {booking.state === "seated" ? <Pill tone="ok">{t(STATE_WORDS.seated)}</Pill> : null}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {step.kind === "options" && !visitor && tableId && table.session && table.allPaid ? (
          <p className="mx-1 mt-1 mb-2 notice type-hint" role="status" data-testid="floor-menu-all-paid">
            {t("floorAllPaid")}
          </p>
        ) : null}
        {step.kind === "options" ? (
          <div className="mt-1 grid gap-1.5">
            {!visitor && tile.table ? (
              <Link href={`${CREATE_ORDER_ROUTE}?table=${encodeURIComponent(table.name)}`} className={row} data-testid="floor-new-order">
                <Plus aria-hidden className="size-4 shrink-0" />
                {t("floorNewOrder")}
              </Link>
            ) : null}
            {party.toPayPence > 0 ? (
              <button type="button" disabled={busy} onClick={() => setStep({ kind: "pay" })} className={row} data-testid="floor-mark-paid">
                <span className="grid size-4 place-items-center text-sm" aria-hidden>
                  £
                </span>
                {t("floorMarkPaid")} · {formatPence(party.toPayPence)}
              </button>
            ) : null}
            {party.beforePence > 0 ? (
              <button type="button" disabled={busy} onClick={() => setStep({ kind: "pay", before: true })} className={row} data-testid="floor-mark-before-paid">
                <span className="grid size-4 place-items-center text-sm" aria-hidden>
                  £
                </span>
                {t("floorBefore").replace("{total}", formatPence(party.beforePence))} · {t("floorMarkPaid")}
              </button>
            ) : null}
            {/* A party with phones at the table and no order yet can be moved too (DAN-211, text 52). */}
            {!visitor && (hasOrders || table.session) ? (
              <button type="button" disabled={busy} onClick={() => setStep({ kind: "move" })} className={row} data-testid="floor-move">
                <ArrowLeftRight aria-hidden className="size-4 shrink-0" />
                {t("floorMove")}
              </button>
            ) : null}
            {hasOrders ? (
              <button type="button" disabled={busy} onClick={() => void choosePrinter()} className={row} data-testid="floor-print-bill">
                <Printer aria-hidden className="size-4 shrink-0" />
                {t("floorPrintBill")}
              </button>
            ) : null}
            {!visitor && tableId && !table.session ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await openTable(cloud, tableId);
                    return t("floorOpened").replace("{table}", table.name);
                  })
                }
                className={row}
                data-testid="floor-open-table"
              >
                <DoorOpen aria-hidden className="size-4 shrink-0" />
                {t("floorOpenTable")}
              </button>
            ) : null}
            {!visitor && tableId && table.session?.status === "paying" ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await setTablePaying(cloud, tableId, false);
                    return t("floorReopened").replace("{table}", table.name);
                  })
                }
                className={row}
                data-testid="floor-reopen"
              >
                <RotateCcw aria-hidden className="size-4 shrink-0" />
                {t("floorReopen")}
              </button>
            ) : null}
            {!visitor && tableId && table.session ? (
              <button type="button" disabled={busy} onClick={() => setStep({ kind: "close" })} className={row} data-testid="floor-close-table">
                <DoorClosed aria-hidden className="size-4 shrink-0" />
                {t("floorCloseTable")}
              </button>
            ) : null}
            {!visitor && tableId ? (
              <button type="button" disabled={busy} onClick={() => void chooseKey(tableId)} className={row} data-testid="floor-new-key">
                <KeyRound aria-hidden className="size-4 shrink-0" />
                {t("floorNewKey")}
              </button>
            ) : null}
            <button type="button" onClick={() => setStep({ kind: "details" })} className={row} data-testid="floor-details">
              <List aria-hidden className="size-4 shrink-0" />
              {t("floorDetails")}
            </button>
          </div>
        ) : null}

        {step.kind === "pay" ? (
          <div className="mt-2" data-testid="floor-pay-confirm">
            {step.before ? <p className="font-medium">{t("floorBefore").replace("{total}", formatPence(paying.pence))}</p> : null}
            <p>{t("floorMarkPaidConfirm").replace("{table}", table.name).replace("{total}", formatPence(paying.pence))}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="ok"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await markTablePaid(cloud, table.name, paying.pence, paying.part);
                    return t("floorMarkedPaid").replace("{table}", table.name);
                  })
                }
                data-testid="floor-pay-yes"
              >
                {t("floorMarkPaidYes").replace("{total}", formatPence(paying.pence))}
              </Button>
              <Button variant="neutral" disabled={busy} onClick={() => setStep({ kind: "options" })}>
                {t("cancel")}
              </Button>
            </div>
          </div>
        ) : null}

        {step.kind === "move" ? (
          <div className="mt-2" data-testid="floor-move-to">
            {moveTargets(plan, now, table.name).length === 0 ? (
              <p className="text-ink-soft">{t("floorNoOtherTables")}</p>
            ) : (
              <p data-testid="floor-tap-move">{t("floorTapMove")}</p>
            )}
            <Button variant="neutral" className="mt-2" disabled={busy} onClick={() => setStep({ kind: "options" })}>
              {t("cancel")}
            </Button>
          </div>
        ) : null}

        {step.kind === "print" ? (
          <div className="mt-2" data-testid="floor-print-where">
            <p>{t("floorPrintWhere").replace("{table}", table.name)}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                variant="neutral"
                disabled={busy} why={partyOrders.length === 0 && t("whyNothingToPrint")}
                onClick={() => {
                  printBill({ table: table.name, orders: partyOrders });
                  setStep({ kind: "options" });
                  // The bill is out: the table's phones order nothing new until staff let them (DAN-130).
                  if (tableId && table.session?.status === "open") {
                    void setTablePaying(cloud, tableId, true)
                      .then(() => {
                        // A browser does not say whether the bill was printed: the print window alone stops the table, so that is said, with the way back (DAN-211, text 51).
                        setStopped(true);
                        onDone();
                      })
                      .catch((caught: unknown) => setError(cloudMessage(caught, t)));
                  }
                }}
                data-testid="floor-print-here"
              >
                {t("floorPrintHere")}
              </Button>
              {step.printers === null && !step.failed ? <span className="self-center text-ink-soft">…</span> : null}
              {(step.printers ?? []).map((printer) => (
                <Button
                  key={printer.printerId}
                  variant="neutral"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      await printTableBill(cloud, table.name, printer.printerId, party.part);
                      return t("floorPrintSent").replace("{printer}", printer.name);
                    })
                  }
                  data-testid="floor-print-on"
                  data-printer={printer.printerId}
                >
                  {printer.name}
                  {/* How it is, in the words of Settings (DAN-211, text 38). Every printer can still be chosen: one that takes no orders prints a bill well. */}
                  {printer.state !== "online" ? (
                    <span className="type-tag text-ink-soft" data-testid="floor-printer-state">
                      {t(PRINTER_WORDS[printer.state])}
                    </span>
                  ) : null}
                  {!printer.enabled ? <span className="type-tag text-ink-soft">{t("floorPrinterOff")}</span> : null}
                </Button>
              ))}
            </div>
            {step.failed ? <CouldNotLoad className="mt-2" message={t("floorPrintersFailed")} again={listAsking.again} testId="floor-printers-failed" /> : null}
            <Button variant="neutral" className="mt-2" disabled={busy} onClick={() => setStep({ kind: "options" })}>
              {t("cancel")}
            </Button>
          </div>
        ) : null}

        {step.kind === "close" && tableId ? (
          <div className="mt-2" data-testid="floor-close-confirm">
            {/* A table that owes is not closed without a word about the money (DAN-211, text 71): everything due there, an earlier party's too. */}
            <p data-testid={table.toPayPence > 0 ? "floor-close-owes" : undefined}>
              {table.toPayPence > 0 ? t("floorCloseOwes").replace("{table}", table.name).replace("{total}", formatPence(table.toPayPence)) : t("floorCloseConfirm").replace("{table}", table.name)}
            </p>
            {/* Closing ends the payment under the guest's hands (DAN-274): said before it is closed. */}
            {table.session?.cardPayment ? (
              <p className="mt-1 font-medium" data-testid="floor-close-card">
                {t("floorCloseCard")}
              </p>
            ) : null}
            {transfers.map((entry) => (
              <p key={entry.id} className="mt-1 font-medium" data-testid="floor-close-transfer">
                {t("floorCloseTransfer").replace("{total}", formatPence(entry.totalPence))}
              </p>
            ))}
            <div className="mt-3 flex flex-wrap gap-2">
              {table.toPayPence > 0 ? (
                <Button
                  variant="ok"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      // Everything due at the table, then closed. Mark paid closes the table itself at the end of the meal: closing one that is closed is no error here.
                      await markTablePaid(cloud, table.name, table.toPayPence);
                      await closeTable(cloud, tableId).catch((caught: unknown) => {
                        if (!isDanError(caught) || caught.code !== "table_not_open") throw caught;
                      });
                      return t("floorClosed").replace("{table}", table.name);
                    })
                  }
                  data-testid="floor-close-paid"
                >
                  {t("floorCloseMarkPaid")}
                </Button>
              ) : null}
              <Button
                variant={table.toPayPence > 0 ? "neutral" : undefined}
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    // Closed on another tablet meanwhile: one question answered is enough.
                    await closeTable(cloud, tableId).catch((caught: unknown) => {
                      if (!isDanError(caught) || caught.code !== "table_not_open") throw caught;
                    });
                    return t("floorClosed").replace("{table}", table.name);
                  })
                }
                data-testid="floor-close-yes"
              >
                {table.toPayPence > 0 ? t("floorCloseUnpaid") : t("floorCloseTable")}
              </Button>
              <Button variant="neutral" disabled={busy} onClick={() => setStep({ kind: "options" })}>
                {t("cancel")}
              </Button>
            </div>
          </div>
        ) : null}

        {step.kind === "key" && tableId ? (
          <div className="mt-2" data-testid="floor-key-confirm">
            <p>{t("floorNewKeyConfirm").replace("{table}", table.name)}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await reissueTableKey(cloud, tableId);
                    return t("floorNewKeyDone").replace("{table}", table.name);
                  })
                }
                data-testid="floor-key-yes"
              >
                {t("floorNewKeyYes")}
              </Button>
              <Button variant="neutral" disabled={busy} onClick={() => setStep({ kind: "options" })}>
                {t("cancel")}
              </Button>
            </div>
            <h4 className="mt-4 type-label text-ink-soft">{t("floorKeyLog")}</h4>
            {step.failed ? (
              <CouldNotLoad className="mt-1" message={t("floorKeyLogFailed")} again={listAsking.again} testId="floor-key-log-failed" />
            ) : step.log === null ? (
              <p className="text-ink-soft">…</p>
            ) : null}
            <ul className="mt-1 divide-y divide-rule-faint" data-testid="floor-key-log">
              {(step.log ?? []).map((entry) => (
                <li key={entry.generation} className="flex items-center gap-2 py-1.5 type-hint tabular-nums" data-testid="floor-key-entry" data-current={entry.current ? "true" : "false"}>
                  <span className="min-w-0 flex-1">
                    {t("floorKeyLine").replace("{n}", String(entry.generation)).replace("{date}", keyDate(entry.issuedAt, locale)).replace("{by}", entry.byName)}
                  </span>
                  {entry.current ? <Pill tone="ok">{t("floorKeyNow")}</Pill> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {stopped && tableId && table.session?.status === "paying" ? (
          <div className="mt-3 notice" role="status" data-testid="floor-print-stopped">
            <p>{t("floorPrintStopped").replace("{table}", () => table.name)}</p>
            <Button
              variant="neutral"
              className="mt-2"
              disabled={busy}
              onClick={() => {
                setStopped(false);
                void act(async () => {
                  await setTablePaying(cloud, tableId, false);
                  return t("floorReopened").replace("{table}", table.name);
                });
              }}
              data-testid="floor-print-reopen"
            >
              {t("floorReopen")}
            </Button>
          </div>
        ) : null}
        {note ? (
          <p className="mt-3 text-ink-soft" role="status" data-testid="floor-menu-note">
            {note}
          </p>
        ) : null}
        {error ? (
          <p className="mt-3 text-accent-ink" role="alert" data-testid="floor-menu-error">
            {error}
          </p>
        ) : null}
      </section>
      )}
    </div>
  );
}

/** The collection orders going now, beside the tables: each opens its own page. */
function CollectionAside({ orders, clock }: { orders: Order[]; clock: number }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const board = shop.snapshot?.board ?? DEFAULT_BOARD;
  const going = openCollection(orders);
  return (
    <aside className="px-4 pt-2 pb-4 sm:px-5 sm:pb-5" aria-label={t("floorCollection")} data-testid="floor-collection">
      <h2 className="mb-2 flex items-baseline justify-between type-label text-ink-soft">
        <span>{t("floorCollection")}</span>
        <span className="tabular-nums" data-testid="floor-collection-count">
          {going.length}
        </span>
      </h2>
      {going.length === 0 ? <p className="text-ink-soft">{t("floorCollectionNone")}</p> : null}
      <ul className="space-y-2">
        {going.map((order) => {
          const column = columnOf(board, order);
          const minutes = minutesSince(order.createdAt, clock) ?? 0;
          return (
            <li key={order.id}>
              <Link
                href={`/shop/orders/${order.id}`}
                className="block rounded-row bg-tint-1 px-4 py-2.5 transition-colors duration-150 hover:bg-tint-2 active:bg-tint-3"
                data-testid="floor-collection-order"
                data-order={order.id}
              >
                <span className="flex items-baseline gap-2">
                  <span className="type-sub tabular-nums">{orderLabel(order.number)}</span>
                  <span className="min-w-0 flex-1 truncate">{order.customerName}</span>
                  <span className="tabular-nums">{formatPence(order.totalPence)}</span>
                </span>
                <span className="mt-0.5 flex items-center gap-2 type-hint text-ink-soft">
                  {column ? <span>{primaryName(column.nameEn, column.nameZh, locale)}</span> : null}
                  <span className="tabular-nums">{sinceLabel(minutes, locale)}</span>
                  {isToPay(order) ? (
                    <Pill tone="warn" className="ml-auto">
                      {t("floorToPay")}
                    </Pill>
                  ) : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

/** Along the bottom: the board's columns, the tables and the collection orders, live. */
function LiveBar({ plan, now, orders, locale }: { plan: FloorPlan; now: TableNow[]; orders: Order[]; locale: string }) {
  const { t } = useI18n();
  const dock = useDock<HTMLElement>();
  const shop = useShop();
  const board = shop.snapshot?.board ?? DEFAULT_BOARD;
  const live = liveNow(plan, now, orders);
  const name = (role: "incoming" | "in_progress" | "ready") => {
    const column = board.columns.find((entry) => entry.role === role);
    return column ? primaryName(column.nameEn, column.nameZh, locale) : role;
  };
  const items: { key: string; text: string; strong?: boolean }[] = [
    { key: "new", text: `${name("incoming")} ${live.newOrders}`, strong: live.newOrders > 0 },
    { key: "preparing", text: `${name("in_progress")} ${live.preparing}` },
    { key: "ready", text: `${name("ready")} ${live.ready}`, strong: live.ready > 0 },
    { key: "tables", text: t("floorLiveTables").replace("{busy}", String(live.busy)).replace("{all}", String(live.tables)) },
    { key: "to-pay", text: t("floorLiveToPay").replace("{amount}", formatPence(live.toPayPence)), strong: live.toPayPence > 0 },
    { key: "collection", text: t("floorLiveCollection").replace("{n}", String(live.collection)) },
  ];
  return (
    // Along the bottom of the screen, beside the side menu; on a phone the floating buttons ride above it (DAN-152).
    <section
      ref={dock}
      className="no-print fixed inset-x-0 bottom-0 z-20 bg-bar px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] shadow-dock md:left-[var(--menu,13.75rem)] md:px-8 md:pb-2.5 md:transition-[left] md:duration-200 md:ease-(--ease-open) md:motion-reduce:transition-none"
      aria-label={t("floorLive")}
      data-testid="floor-live"
    >
      <Link href="/shop/orders" className="-my-2.5 flex min-h-control items-center gap-x-4 overflow-x-auto whitespace-nowrap md:flex-wrap md:gap-y-1">
        <span className="flex items-center gap-1.5 type-tag text-ok-ink">
          <span aria-hidden className="size-2 rounded-full bg-ok motion-safe:animate-pulse" />
          {t("floorLive")}
        </span>
        {items.map((item) => (
          <span key={item.key} className={`tabular-nums ${item.strong ? "font-semibold text-ink" : "text-ink-soft"}`} data-testid="floor-live-item" data-item={item.key}>
            {item.text}
          </span>
        ))}
      </Link>
    </section>
  );
}

/**
 * The owner's editor: areas, if any, and the tables, each with a name and
 * an area. Tables are added the way the QR codes take them ("1-12, A1").
 * Saved whole; a table with open orders keeps its name and place (the
 * cloud says so).
 */
function FloorEditor({
  plan,
  now,
  cloud,
  onSaved,
  onCancel,
}: {
  plan: FloorPlan;
  now: TableNow[];
  cloud: { url: string; token: string };
  onSaved: (plan: FloorPlan) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const dock = useDock<HTMLDivElement>();
  const [draft, setDraft] = useState<FloorPlan>(plan);
  // The plan this editor began from (DAN-211, text 35): while nothing is changed here it follows the shop's plan, and a save says which version it changed.
  const [began, setBegan] = useState<FloorPlan>(plan);
  if (plan !== began && same(draft, began)) {
    setBegan(plan);
    if (!same(plan, began)) setDraft(plan);
  }
  const [adding, setAdding] = useState("");
  // Tables added, or typed and not added yet, are asked about before they are left (DAN-211, text 25). The browser's Back closes the editor.
  const dirty = !same(draft, began) || adding.trim() !== "";
  useUnsaved(dirty, onCancel);
  const [addTo, setAddTo] = useState<string>(plan.areas[0]?.id ?? "");
  const [addError, setAddError] = useState<string | null>(null);
  const [addNote, setAddNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busyIds = new Set(now.filter((entry) => entry.busy && entry.tableId).map((entry) => entry.tableId));
  const areaNames = (id: string | null) => (id ? (draft.areas.find((area) => area.id === id)?.name ?? "") : t("floorNoAreaOption"));

  const add = () => {
    setAddError(null);
    setAddNote(null);
    try {
      const result = addTables(draft, adding, addTo || null);
      setDraft(result.plan);
      setAdding("");
      if (result.already.length > 0) setAddNote(t("floorAlready").replace("{names}", result.already.join(", ")));
    } catch (caught) {
      setAddError(messageForError(isDanError(caught) ? caught.code : undefined, t, isDanError(caught) ? caught.message : undefined));
    }
  };
  const save = async () => {
    if (draft.areas.some((area) => !area.name.trim())) {
      setError(t("floorNeedAreaName"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      onSaved(await saveFloorPlan(cloud, { ...draft, version: began.version }));
    } catch (caught) {
      setError(cloudMessage(caught, t));
    } finally {
      setSaving(false);
    }
  };
  const groups: { key: string; areaId: string | null }[] = [...draft.areas.map((area) => ({ key: area.id, areaId: area.id as string | null })), { key: "none", areaId: null }];

  return (
    // What stands in rows goes by the room its card has, not the window's width (DAN-190): the menu and the reading size take some of that.
    <div className="*:max-w-list" data-testid="floor-editor">
      <section className="section-card" aria-labelledby="floor-areas">
        <h2 id="floor-areas" className="type-section">
          {t("floorAreas")}
        </h2>
        <p className="mt-1 text-ink-soft">{t("floorAreasHint")}</p>
        <ul className="mt-3 space-y-2">
          {draft.areas.map((area, index) => (
            <li key={area.id} className="flex flex-wrap items-center gap-2" data-testid="floor-area-row">
              <input
                className="field min-w-0 grow basis-32"
                aria-label={t("floorAreaName")}
                value={area.name}
                maxLength={MAX_AREA_CHARS}
                placeholder={t("floorAreaName")}
                onChange={(event) => setDraft((current) => ({ ...current, areas: current.areas.map((entry, at) => (at === index ? { ...entry, name: event.target.value } : entry)) }))}
                data-testid="floor-area-name"
              />
              <Button
                variant="neutral"
                onClick={() => {
                  setDraft((current) => removeArea(current, area.id));
                  if (addTo === area.id) setAddTo("");
                }}
                data-testid="floor-area-remove"
              >
                {t("floorRemoveArea")}
              </Button>
            </li>
          ))}
        </ul>
        <Button
          variant="neutral"
          className="mt-2"
          why={draft.areas.length >= MAX_AREAS && t("whyMost").replace("{n}", String(MAX_AREAS))}
          onClick={() => {
            const id = newId("a");
            setDraft((current) => ({ ...current, areas: [...current.areas, { id, name: "" }] }));
            setAddTo(id);
          }}
          data-testid="floor-add-area"
        >
          {t("floorAddArea")}
        </Button>
      </section>

      <section className="@container mt-4 section-card" aria-labelledby="floor-add-tables">
        <h2 id="floor-add-tables" className="type-section">
          {t("floorAddTables")}
        </h2>
        <p className="mt-1 text-ink-soft">{t("floorAddTablesHint")}</p>
        <div className="mt-3 grid gap-3 @min-[28rem]:grid-cols-[minmax(0,1fr)_12rem_auto] @min-[28rem]:items-start">
          <TextField
            name="floor-tables"
            label={t("qrTables")}
            value={adding}
            placeholder="1-12, 20, A1"
            autoComplete="off"
            error={addError ?? undefined}
            onChange={(event) => setAdding(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              }
            }}
            data-testid="floor-tables-input"
          />
          <SelectField name="floor-tables-area" label={t("floorInArea")} value={addTo} onChange={(event) => setAddTo(event.target.value)} data-testid="floor-tables-area">
            <option value="">{t("floorNoAreaOption")}</option>
            {draft.areas.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name || t("floorAreaName")}
              </option>
            ))}
          </SelectField>
          <Button variant="neutral" why={!adding.trim() && t("whyTables")} onClick={add} className="@min-[28rem]:self-end" data-testid="floor-tables-add">
            {t("floorAdd")}
          </Button>
        </div>
        {addNote ? (
          <p className="mt-2 text-ink-soft" data-testid="floor-tables-note">
            {addNote}
          </p>
        ) : null}
      </section>

      <section className="@container mt-4 section-card" aria-label={t("floorTablesCount").replace("{n}", String(draft.tables.length))}>
        <h2 className="type-section">{t("floorTablesCount").replace("{n}", String(draft.tables.length))}</h2>
        {groups.map((group) => {
          const tables = draft.tables.filter((table) => (table.areaId ?? null) === group.areaId);
          if (tables.length === 0) return null;
          return (
            <div key={group.key} className="mt-4">
              <h3 className="type-label text-ink-soft">{areaNames(group.areaId) || t("floorAreaName")}</h3>
              {/* A table's name and its area share the row, so a name like "Window" shows whole; two tables side by side only where both still do. */}
              <ul className="mt-2 grid gap-2 @min-[36rem]:grid-cols-2">
                {tables.map((table) => (
                  <li key={table.id} className="flex flex-wrap items-center gap-2 rounded-tile bg-tint-1 p-2" data-testid="floor-table-row" data-table={table.name} data-busy={busyIds.has(table.id) ? "true" : "false"}>
                    <input
                      className="field min-w-0 grow basis-full @min-[18.5rem]:basis-0"
                      aria-label={t("table")}
                      value={table.name}
                      maxLength={10}
                      onChange={(event) => setDraft((current) => ({ ...current, tables: current.tables.map((entry) => (entry.id === table.id ? { ...entry, name: event.target.value } : entry)) }))}
                      data-testid="floor-table-row-name"
                    />
                    {/* Seats, on every screen (DAN-211, text 24): a phone has no layout editor, and without seats nobody can book online. */}
                    <input
                      className="field w-20 shrink-0 tabular-nums"
                      aria-label={t("floorLayoutSeats")}
                      placeholder={t("floorLayoutSeats")}
                      title={t("floorLayoutSeatsHint")}
                      inputMode="numeric"
                      maxLength={2}
                      value={table.seats ? String(table.seats) : ""}
                      onChange={(event) => setDraft((current) => ({ ...current, tables: current.tables.map((entry) => (entry.id === table.id ? { ...entry, seats: seatsTyped(event.target.value) } : entry)) }))}
                      data-testid="floor-table-row-seats"
                    />
                    <select
                      className="field min-w-0 flex-1"
                      aria-label={t("floorInArea")}
                      value={table.areaId ?? ""}
                      onChange={(event) => setDraft((current) => ({ ...current, tables: current.tables.map((entry) => (entry.id === table.id ? { ...entry, areaId: event.target.value || null } : entry)) }))}
                      data-testid="floor-table-row-area"
                    >
                      <option value="">{t("floorNoAreaOption")}</option>
                      {draft.areas.map((area) => (
                        <option key={area.id} value={area.id}>
                          {area.name || t("floorAreaName")}
                        </option>
                      ))}
                    </select>
                    <Button
                      variant="neutral"
                      aria-label={t("floorRemoveTable").replace("{name}", table.name)}
                      onClick={() => setDraft((current) => ({ ...current, tables: current.tables.filter((entry) => entry.id !== table.id) }))}
                      data-testid="floor-table-row-remove"
                    >
                      ×
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      {error ? (
        <p className="mt-6 notice-bad" role="alert" data-testid="floor-editor-error">
          {error}
        </p>
      ) : null}
      {/* Save and Cancel: fixed along a phone's foot, under the floating buttons (DAN-152); at the foot of the column on a tablet. */}
      <div
        ref={dock}
        className="fixed inset-x-0 bottom-0 z-20 flex gap-2 bg-bar px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-dock max-md:max-w-none md:sticky md:inset-x-auto md:z-10 md:-mx-8 md:mt-8 md:max-w-none md:px-8 md:pb-3"
      >
        <Button busy={saving} onClick={() => void save()} data-testid="floor-save">
          {saving ? t("floorSaving") : t("floorSave")}
        </Button>
        <Button
          variant="neutral"
          disabled={saving}
          onClick={() =>
            void askLeave(dirty).then((yes) => {
              if (yes) onCancel();
            })
          }
          data-testid="floor-cancel"
        >
          {t("cancel")}
        </Button>
      </div>
    </div>
  );
}
