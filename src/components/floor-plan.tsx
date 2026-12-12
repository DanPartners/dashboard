"use client";

import { BellRing, CreditCard, Smartphone } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_BOARD, columnOf } from "@/lib/board";
import { isDanError } from "@/lib/errors";
import {
  CALL_WORDS,
  CHECK_EVERY_MS,
  EMPTY_PLAN,
  MAX_AREA_CHARS,
  MAX_AREAS,
  addTables,
  closeTable,
  counts,
  getFloorPlan,
  getTableCalls,
  getTableKeyLog,
  getTablesNow,
  guestName,
  liveNow,
  markTablePaid,
  minutesSince,
  moveTable,
  moveTargets,
  newCalls,
  newId,
  onFloorPlan,
  openCollection,
  openTable,
  payingByCard,
  printTableBill,
  reissueTableKey,
  removeArea,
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
} from "@/lib/floor";
import { tableFeatures } from "@/lib/flows";
import { CREATE_ORDER_ROUTE } from "@/lib/focus";
import { formatClock, formatPence, orderLabel, primaryName } from "@/lib/format";
import { cloudMessage, useI18n } from "@/lib/i18n";
import { isToPay } from "@/lib/paying";
import { getPrinting, type PrinterStatus } from "@/lib/printers";
import { useShop } from "@/lib/shop-context";
import { queueSound } from "@/lib/sound-queue";
import type { Order } from "@/lib/types";
import { useSoundAllowed } from "./new-order-sound";
import { printBill } from "./print-ticket";
import { useVisitor } from "./visitor-view";
import { Button, PageTitle, Pill, Segment, Segmented, SelectField, TextField } from "./ui";
import { useDock } from "@/lib/use-dock";

const NO_ORDERS: Order[] = [];

/**
 * The floor plan (RK, 6 and 7 Dec 2026, DAN-81): the shop's tables as tiles
 * in their areas, each with how it is doing now; the collection orders at the
 * side; and a live bar along the bottom. The owner edits the plan here.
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
  const orders = shop.snapshot?.orders ?? NO_ORDERS;
  const [plan, setPlan] = useState<FloorPlan | null>(null);
  const [now, setNow] = useState<TableNow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [clock, setClock] = useState(() => Date.now());
  const [offered, setOffered] = useState(false);
  const [seeing, setSeeing] = useState<string | null>(null);
  const muted = shop.persisted.soundMuted;
  const [soundAllowed] = useSoundAllowed(muted);
  // Answers can cross on a slow line: only the latest one counts.
  const asked = useRef(0);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const load = useCallback(async () => {
    if (!cloudUrl || !cloudToken) return;
    const ask = ++asked.current;
    try {
      const cloud = { url: cloudUrl, token: cloudToken };
      const [nextPlan, nextNow] = await Promise.all([getFloorPlan(cloud), getTablesNow(cloud)]);
      if (ask !== asked.current) return;
      setPlan(nextPlan);
      setNow(nextNow);
      setError(null);
    } catch (caught) {
      if (ask === asked.current) setError(cloudMessage(caught, tRef.current));
    }
  }, [cloudUrl, cloudToken]);

  // Again when the plan changes on any device and every half minute; the effect below loads it first, and whenever an order changes.
  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    const tick = () => {
      if (!cancelled) void load();
    };
    const stop = onFloorPlan(tick);
    const timer = window.setInterval(tick, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      stop();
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

  // A call new since the page loaded rings, once per device, unless this device muted the sound.
  const calls = useMemo(() => waitingCalls(now), [now]);
  const heard = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (plan === null) return;
    if (heard.current === null) {
      heard.current = new Set(calls.map((call) => call.id));
      return;
    }
    for (const call of newCalls(heard.current, calls)) {
      heard.current.add(call.id);
      if (!muted) queueSound(`call:${call.id}`, "call");
    }
  }, [plan, calls, muted]);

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
  const parts = useMemo(() => sections(shown, now, tab), [shown, now, tab]);
  const tally = useMemo(() => counts(shown, now), [shown, now]);
  const allTiles = useMemo(() => sections(shown, now).flatMap((section) => section.tiles), [shown, now]);
  const tileKey = (tile: Tile) => tile.table?.id ?? `off:${tile.now.name}`;
  const chosen = selected ? (allTiles.find((tile) => tileKey(tile) === selected) ?? null) : null;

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
          {t("floorNeedTableService")}
        </p>
      </section>
    );
  }
  if (editing && plan) {
    return (
      <section data-testid="floor-page">
        {title}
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

  const empty = plan !== null && plan.tables.length === 0 && allTiles.length === 0;
  return (
    <section data-testid="floor-page">
      {title}
      {offered && !muted && soundAllowed === false ? (
        <p className="mb-4 notice type-hint" role="status" data-testid="floor-calls-sound">
          {t("floorCallsSound")}
        </p>
      ) : null}
      <CallsPanel calls={calls} clock={clock} seeing={seeing} canSee={!visitor} onSee={(call) => void see(call)} />
      <div className="md:grid md:grid-cols-[minmax(0,1fr)_17rem] md:gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Segmented label={t("navFloor")} data-testid="floor-tabs">
              {(["all", "busy", "free"] as const).map((key) => (
                <Segment key={key} pressed={tab === key} onClick={() => setTab(key)} data-testid="floor-tab" data-tab={key}>
                  {t(key === "all" ? "floorAll" : key === "busy" ? "floorBusy" : "floorFree")} <span className="tabular-nums text-ink-soft">{tally[key]}</span>
                </Segment>
              ))}
            </Segmented>
            {!visitor && plan ? (
              <Button variant="line" onClick={() => setEditing(true)} data-testid="floor-edit">
                {t("floorEdit")}
              </Button>
            ) : null}
          </div>
          {error ? (
            <p className="mb-4 notice" role="alert" data-testid="floor-error">
              {error}
            </p>
          ) : null}
          {plan === null && !error ? <p className="text-ink-soft">…</p> : null}
          {empty ? (
            <div className="rounded-panel border border-dashed border-rule p-6 text-center" data-testid="floor-empty">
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
          <div className="space-y-6">
            {parts.map((section) => (
              <section key={section.key} data-testid="floor-area" data-area={section.area?.id ?? section.key} aria-label={section.area?.name ?? t(section.offPlan ? "floorOffPlan" : "floorNoArea")}>
                {section.area || section.offPlan || shown.areas.length > 0 ? (
                  <div className="mb-2">
                    <h2 className="type-label text-ink-soft">{section.area?.name ?? t(section.offPlan ? "floorOffPlan" : "floorNoArea")}</h2>
                    {section.offPlan ? <p className="type-hint text-ink-soft">{t("floorOffPlanHint")}</p> : null}
                  </div>
                ) : null}
                <div className="grid grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-2 md:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] md:gap-2.5">
                  {section.tiles.map((tile) => (
                    <TableTile
                      key={tileKey(tile)}
                      tile={tile}
                      clock={clock}
                      selected={selected === tileKey(tile)}
                      dim={selected !== null && selected !== tileKey(tile)}
                      onSelect={() => setSelected((current) => (current === tileKey(tile) ? null : tileKey(tile)))}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
        <CollectionAside orders={orders} clock={clock} />
      </div>
      {/* Room for the live bar, so the last tables are not under it. */}
      <div aria-hidden className="h-14" />
      <LiveBar plan={shown} now={now} orders={orders} locale={locale} />
      {chosen ? <TableMenu key={tileKey(chosen)} tile={chosen} plan={shown} now={now} orders={orders} clock={clock} onDone={() => void load()} onClose={() => setSelected(null)} /> : null}
    </section>
  );
}

/**
 * One table: its name, free or busy, what its open orders come to, how long,
 * To pay, and whether it is open to phones (how many) or paying (DAN-130).
 * While a guest pays for the table's cart by card it says so instead of the
 * phones (DAN-146).
 */
function TableTile({ tile, clock, selected, dim, onSelect }: { tile: Tile; clock: number; selected: boolean; dim: boolean; onSelect: () => void }) {
  const { t } = useI18n();
  const { now } = tile;
  const minutes = minutesSince(now.since, clock);
  const calling = now.session?.calls?.length ?? 0;
  const card = payingByCard(now.session, clock);
  return (
    <button
      type="button"
      data-floor-keep
      onClick={onSelect}
      aria-pressed={selected}
      className={`relative flex min-h-24 cursor-pointer flex-col items-start rounded-panel border p-3 text-left md:min-h-28 transition-[opacity,filter,box-shadow,background-color] duration-150 ${
        now.busy ? "border-accent bg-accent-soft" : "border-rule bg-paper-raised hover:bg-paper-raised-tint"
      } ${selected ? "shadow-float ring-2 ring-accent" : ""} ${dim ? "opacity-35 grayscale" : ""}`}
      data-testid="floor-table"
      data-table={now.name}
      data-busy={now.busy ? "true" : "false"}
      data-selected={selected ? "true" : "false"}
      data-dim={dim ? "true" : "false"}
      data-to-pay={now.toPayPence > 0 ? "true" : "false"}
      data-session={now.session?.status ?? "none"}
      data-calls={calling}
      data-card-payment={card ? "true" : "false"}
    >
      <span className="font-display text-2xl leading-none tabular-nums md:text-3xl" data-testid="floor-table-name">
        {now.name}
      </span>
      <span className={`mt-1 type-tag ${now.busy ? "text-accent-ink" : "text-ink-soft"}`} data-testid="floor-table-state">
        {now.busy && minutes !== null ? (
          // On a phone's narrow tile the colour says busy, and the time stays on one line.
          <>
            <span className="max-md:sr-only">{t("floorBusy")} · </span>
            {sinceLabel(minutes)}
          </>
        ) : (
          t(now.busy ? "floorBusy" : "floorFree")
        )}
      </span>
      {card && now.session?.status !== "paying" ? (
        // A guest paying by card (DAN-146): a line of its own, the tile's full width, so the words are never cut.
        <span className="mt-1 flex items-start gap-1 type-tag text-accent-ink" data-testid="floor-table-card-payment">
          <CreditCard aria-hidden className="mt-px size-3.5 shrink-0" />
          <span>{t("floorPayingByCard")}</span>
        </span>
      ) : null}
      {now.busy ? (
        <span className="mt-auto flex w-full items-end justify-between gap-1 pt-2">
          {now.orderIds.length > 0 ? (
            <span className="type-sub tabular-nums" data-testid="floor-table-total">
              {formatPence(now.totalPence)}
            </span>
          ) : (
            <span />
          )}
          {now.session?.status === "paying" ? (
            <span className="type-tag text-accent-ink" data-testid="floor-table-session">
              {t("floorPaying")}
            </span>
          ) : card ? null : now.session ? (
            <span className="inline-flex items-center gap-0.5 type-tag text-ink-soft tabular-nums" data-testid="floor-table-session">
              <Smartphone aria-hidden className="size-3.5" />
              <span aria-hidden>{now.session.phones}</span>
              <span className="sr-only">{phonesLabel(now.session.phones, t)}</span>
            </span>
          ) : null}
        </span>
      ) : null}
      {now.toPayPence > 0 ? (
        <Pill tone="accent" className="absolute top-2 right-2" data-testid="floor-table-to-pay">
          {t("floorToPay")}
        </Pill>
      ) : null}
      {calling > 0 ? (
        // A call waiting (DAN-132): a badge on the corner, clear of the name and To pay.
        <Pill tone="strong" className="absolute -top-2 -right-2 gap-0.5 px-2 shadow-float" data-testid="floor-table-calls">
          <BellRing aria-hidden className="size-3.5" />
          <span aria-hidden className="tabular-nums">
            {calling}
          </span>
          <span className="sr-only">{callsLabel(calling, t)}</span>
        </Pill>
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
  const { t } = useI18n();
  return (
    <section aria-labelledby="floor-calls-title" aria-live="polite" className={calls.length > 0 ? "mb-4 rounded-panel border border-accent bg-accent-soft px-4 py-3" : "sr-only"} data-testid="floor-calls" data-count={calls.length}>
      <h2 id="floor-calls-title" className="flex items-center gap-2 type-sub text-accent-ink">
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
                <span className={call.kind === "bill" ? "font-medium text-accent-ink" : ""}>{t(CALL_WORDS[call.kind])}</span>
                <span className="ml-auto text-ink-soft tabular-nums">{sinceLabel(minutesSince(call.at, clock) ?? 0)}</span>
                {canSee ? (
                  <Button variant="line" disabled={seeing === call.id} onClick={() => onSee(call)} data-testid="floor-call-seen">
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

/** When a table's card was given a key: "8 Dec 2026, 19:05", London time. */
function keyDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

type Step =
  | { kind: "options" }
  | { kind: "pay" }
  | { kind: "move" }
  | { kind: "print"; printers: PrinterStatus[] | null }
  | { kind: "close" }
  | { kind: "key"; log: TableKeyIssue[] | null };

/**
 * A table's menu, in two parts: the table now (whether it is open to phones,
 * its open orders, each opening its own page, the total and how long), and
 * what can be done there. Opening, closing and taking orders again are for
 * anyone signed in; a new key for the card is the owner's (DAN-130).
 */
function TableMenu({
  tile,
  plan,
  now,
  orders,
  clock,
  onDone,
  onClose,
}: {
  tile: Tile;
  plan: FloorPlan;
  now: TableNow[];
  orders: Order[];
  clock: number;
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
  const minutes = minutesSince(table.since, clock);
  const tableId = tile.table?.id ?? null;
  const hasOrders = table.orderIds.length > 0;
  const area = tile.table?.areaId ? plan.areas.find((entry) => entry.id === tile.table?.areaId)?.name : null;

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
  const choosePrinter = async () => {
    setStep({ kind: "print", printers: null });
    try {
      const printing = await getPrinting(cloud.url, cloud.token);
      setStep({ kind: "print", printers: printing.printers });
    } catch {
      setStep({ kind: "print", printers: [] });
    }
  };
  const chooseKey = async (id: string) => {
    setStep({ kind: "key", log: null });
    try {
      const log = await getTableKeyLog(cloud, id);
      setStep((current) => (current.kind === "key" ? { kind: "key", log } : current));
    } catch {
      setStep((current) => (current.kind === "key" ? { kind: "key", log: [] } : current));
    }
  };

  return (
    <div
      data-floor-keep
      role="dialog"
      aria-label={`${t("table")} ${table.name}`}
      className="fixed inset-x-2 bottom-[calc(var(--float-top)+0.5rem)] z-30 max-h-[62dvh] overflow-y-auto rounded-panel border border-rule bg-paper-raised shadow-float md:inset-x-auto md:right-8 md:bottom-20 md:w-[25rem]"
      data-testid="floor-menu"
      data-table={table.name}
    >
      <div className="flex items-start justify-between gap-3 border-b border-rule px-4 py-3">
        <div>
          <p className="type-section">
            {t("table")} {table.name}
          </p>
          {area ? <p className="type-hint text-ink-soft">{area}</p> : null}
        </div>
        <Button variant="ghost" onClick={onClose} data-testid="floor-menu-close">
          {t("floorClose")}
        </Button>
      </div>

      {/* The table now. */}
      <section className="border-b border-rule px-4 py-3" data-testid="floor-menu-now" aria-label={t("floorNow")}>
        <h3 className="type-label text-ink-soft">{t("floorNow")}</h3>
        {tile.table ? (
          <p className={`mt-1 type-hint ${table.session?.status === "paying" ? "text-accent-ink" : "text-ink-soft"}`} data-testid="floor-menu-session" data-status={table.session?.status ?? "none"}>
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
            <p className="mt-1 flex items-start gap-1.5 type-hint text-accent-ink" data-testid="floor-menu-card-payment">
              <CreditCard aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{t("floorCardPayment").replace("{name}", guestName(card.by, t("floorGuestN"))).replace("{time}", formatClock(new Date(card.since)))}</span>
            </p>
          ) : null;
        })()}
        {tableId && (table.session?.calls?.length ?? 0) > 0 ? (
          <ul className="mt-2 divide-y divide-rule-faint rounded-control bg-accent-soft px-3" data-testid="floor-menu-calls">
            {table.session!.calls.map((call) => (
              <li key={call.id} className="flex min-h-control items-center gap-2 py-1" data-testid="floor-menu-call" data-kind={call.kind}>
                <BellRing aria-hidden className="size-4 shrink-0 text-accent-ink" />
                <span className="type-sub">{t(CALL_WORDS[call.kind])}</span>
                <span className="text-ink-soft tabular-nums">{sinceLabel(minutesSince(call.at, clock) ?? 0)}</span>
                {!visitor ? (
                  <Button
                    variant="line"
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
        {hasOrders ? (
          <>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-3">
              <span className="type-sub text-accent-ink">{t("floorBusy")}</span>
              <span className="text-ink-soft">{table.orderIds.length === 1 ? t("floorOneOrder") : t("floorOrders").replace("{n}", String(table.orderIds.length))}</span>
              {table.since && minutes !== null ? (
                <span className="text-ink-soft" data-testid="floor-menu-since">
                  {t("floorFirstOrder").replace("{time}", formatClock(new Date(table.since)))} · {sinceLabel(minutes)}
                </span>
              ) : null}
            </p>
            <ul className="mt-2 divide-y divide-rule-faint">
              {table.orderIds.map((id) => {
                const order = open.find((entry) => entry.id === id);
                const column = order ? columnOf(board, order) : null;
                return (
                  <li key={id}>
                    <Link href={`/shop/orders/${id}`} className="flex min-h-control items-center gap-2 py-1.5 hover:bg-tint-1" data-testid="floor-menu-order" data-order={id}>
                      <span className="type-sub tabular-nums">{order ? orderLabel(order.number) : "…"}</span>
                      {order ? <span className="text-ink-soft tabular-nums">{formatClock(new Date(order.createdAt))}</span> : null}
                      {column ? <span className="text-ink-soft">{primaryName(column.nameEn, column.nameZh, locale)}</span> : null}
                      {order && isToPay(order) ? (
                        <Pill tone="accent" className="ml-auto">
                          {t("floorToPay")}
                        </Pill>
                      ) : (
                        <span className="ml-auto" />
                      )}
                      {order ? <span className="tabular-nums">{formatPence(order.totalPence)}</span> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 flex justify-between border-t border-rule pt-2 type-sub tabular-nums">
              <span>{t("tillTotal")}</span>
              <span data-testid="floor-menu-total">{formatPence(table.totalPence)}</span>
            </p>
            {table.toPayPence > 0 ? (
              <p className="flex justify-between text-accent-ink tabular-nums">
                <span>{t("floorToPay")}</span>
                <span data-testid="floor-menu-to-pay">{formatPence(table.toPayPence)}</span>
              </p>
            ) : null}
          </>
        ) : (
          <p className="mt-1 text-ink-soft">{t(table.session ? "floorNoOrdersYet" : "floorNoOrders")}</p>
        )}
      </section>

      {/* What can be done here. */}
      <section className="px-4 py-3" data-testid="floor-menu-options" aria-label={t("floorOptions")}>
        <h3 className="type-label text-ink-soft">{t("floorOptions")}</h3>
        {step.kind === "options" ? (
          <div className="mt-2 grid gap-2">
            {!visitor && tile.table ? (
              <Link href={`${CREATE_ORDER_ROUTE}?table=${encodeURIComponent(table.name)}`} className="inline-flex min-h-control items-center justify-center rounded-control bg-accent px-3.5 font-medium text-on-accent hover:bg-accent-deep" data-testid="floor-new-order">
                {t("floorNewOrder")}
              </Link>
            ) : null}
            {table.toPayPence > 0 ? (
              <Button variant="line" disabled={busy} onClick={() => setStep({ kind: "pay" })} data-testid="floor-mark-paid">
                {t("floorMarkPaid")} · {formatPence(table.toPayPence)}
              </Button>
            ) : null}
            {!visitor && hasOrders ? (
              <Button variant="line" disabled={busy} onClick={() => setStep({ kind: "move" })} data-testid="floor-move">
                {t("floorMove")}
              </Button>
            ) : null}
            {hasOrders ? (
              <Button variant="line" disabled={busy} onClick={() => void choosePrinter()} data-testid="floor-print-bill">
                {t("floorPrintBill")}
              </Button>
            ) : null}
            {!visitor && tableId && !table.session ? (
              <Button
                variant="line"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await openTable(cloud, tableId);
                    return t("floorOpened").replace("{table}", table.name);
                  })
                }
                data-testid="floor-open-table"
              >
                {t("floorOpenTable")}
              </Button>
            ) : null}
            {!visitor && tableId && table.session?.status === "paying" ? (
              <Button
                variant="line"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await setTablePaying(cloud, tableId, false);
                    return t("floorReopened").replace("{table}", table.name);
                  })
                }
                data-testid="floor-reopen"
              >
                {t("floorReopen")}
              </Button>
            ) : null}
            {!visitor && tableId && table.session ? (
              <Button variant="line" disabled={busy} onClick={() => setStep({ kind: "close" })} data-testid="floor-close-table">
                {t("floorCloseTable")}
              </Button>
            ) : null}
            {!visitor && tableId ? (
              <Button variant="ghost" disabled={busy} onClick={() => void chooseKey(tableId)} data-testid="floor-new-key">
                {t("floorNewKey")}
              </Button>
            ) : null}
          </div>
        ) : null}

        {step.kind === "pay" ? (
          <div className="mt-2" data-testid="floor-pay-confirm">
            <p>{t("floorMarkPaidConfirm").replace("{table}", table.name).replace("{total}", formatPence(table.toPayPence))}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await markTablePaid(cloud, table.name, table.toPayPence);
                    return t("floorMarkedPaid").replace("{table}", table.name);
                  })
                }
                data-testid="floor-pay-yes"
              >
                {t("floorMarkPaidYes").replace("{total}", formatPence(table.toPayPence))}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => setStep({ kind: "options" })}>
                {t("cancel")}
              </Button>
            </div>
          </div>
        ) : null}

        {step.kind === "move" ? (
          <div className="mt-2" data-testid="floor-move-to">
            <p>{t("floorMoveTo").replace("{table}", table.name)}</p>
            {moveTargets(plan, now, table.name).length === 0 ? <p className="mt-2 text-ink-soft">{t("floorNoOtherTables")}</p> : null}
            <div className="mt-2 flex flex-wrap gap-2">
              {moveTargets(plan, now, table.name).map(({ table: target, busy: taken }) => (
                <Button
                  key={target.id}
                  variant="line"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      await moveTable(cloud, table.name, target.name);
                      return t("floorMoved").replace("{table}", target.name);
                    })
                  }
                  data-testid="floor-move-target"
                  data-table={target.name}
                  data-busy={taken ? "true" : "false"}
                >
                  {target.name}
                  {taken ? <span className="type-tag text-accent-ink">{t("floorBusy")}</span> : null}
                </Button>
              ))}
            </div>
            <Button variant="ghost" className="mt-2" disabled={busy} onClick={() => setStep({ kind: "options" })}>
              {t("cancel")}
            </Button>
          </div>
        ) : null}

        {step.kind === "print" ? (
          <div className="mt-2" data-testid="floor-print-where">
            <p>{t("floorPrintWhere").replace("{table}", table.name)}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                variant="line"
                disabled={busy || open.length === 0}
                onClick={() => {
                  printBill({ table: table.name, orders: open });
                  setStep({ kind: "options" });
                  // The bill is out: the table's phones order nothing new until staff let them (DAN-130).
                  if (tableId && table.session?.status === "open") {
                    void setTablePaying(cloud, tableId, true)
                      .then(onDone)
                      .catch((caught: unknown) => setError(cloudMessage(caught, t)));
                  }
                }}
                data-testid="floor-print-here"
              >
                {t("floorPrintHere")}
              </Button>
              {step.printers === null ? <span className="self-center text-ink-soft">…</span> : null}
              {(step.printers ?? []).map((printer) => (
                <Button
                  key={printer.printerId}
                  variant="line"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      await printTableBill(cloud, table.name, printer.printerId);
                      return t("floorPrintSent").replace("{printer}", printer.name);
                    })
                  }
                  data-testid="floor-print-on"
                  data-printer={printer.printerId}
                >
                  {printer.name}
                  {!printer.enabled ? <span className="type-tag text-ink-soft">{t("floorPrinterOff")}</span> : null}
                </Button>
              ))}
            </div>
            <Button variant="ghost" className="mt-2" disabled={busy} onClick={() => setStep({ kind: "options" })}>
              {t("cancel")}
            </Button>
          </div>
        ) : null}

        {step.kind === "close" && tableId ? (
          <div className="mt-2" data-testid="floor-close-confirm">
            <p>{t("floorCloseConfirm").replace("{table}", table.name)}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await closeTable(cloud, tableId);
                    return t("floorClosed").replace("{table}", table.name);
                  })
                }
                data-testid="floor-close-yes"
              >
                {t("floorCloseTable")}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => setStep({ kind: "options" })}>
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
              <Button variant="ghost" disabled={busy} onClick={() => setStep({ kind: "options" })}>
                {t("cancel")}
              </Button>
            </div>
            <h4 className="mt-4 type-label text-ink-soft">{t("floorKeyLog")}</h4>
            {step.log === null ? <p className="text-ink-soft">…</p> : null}
            <ul className="mt-1 divide-y divide-rule-faint" data-testid="floor-key-log">
              {(step.log ?? []).map((entry) => (
                <li key={entry.generation} className="flex items-center gap-2 py-1.5 type-hint tabular-nums" data-testid="floor-key-entry" data-current={entry.current ? "true" : "false"}>
                  <span className="min-w-0 flex-1">
                    {t("floorKeyLine").replace("{n}", String(entry.generation)).replace("{date}", keyDate(entry.issuedAt)).replace("{by}", entry.byName)}
                  </span>
                  {entry.current ? <Pill tone="accent">{t("floorKeyNow")}</Pill> : null}
                </li>
              ))}
            </ul>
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
    <aside className="mt-8 md:mt-0" aria-label={t("floorCollection")} data-testid="floor-collection">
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
                className="block rounded-row border border-rule bg-paper-raised px-3 py-2 hover:bg-paper-raised-tint"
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
                  <span className="tabular-nums">{sinceLabel(minutes)}</span>
                  {isToPay(order) ? (
                    <Pill tone="accent" className="ml-auto">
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
      className="no-print fixed inset-x-0 bottom-0 z-20 border-t border-rule bg-bar px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:left-[13.75rem] md:px-8 md:pb-2"
      aria-label={t("floorLive")}
      data-testid="floor-live"
    >
      <Link href="/shop/orders" className="flex items-center gap-x-4 overflow-x-auto whitespace-nowrap md:flex-wrap md:gap-y-1">
        <span className="flex items-center gap-1.5 type-tag text-accent-ink">
          <span aria-hidden className="size-2 rounded-full bg-accent motion-safe:animate-pulse" />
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
  const [adding, setAdding] = useState("");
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
      setAddError(isDanError(caught) ? caught.message : String(caught));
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
      onSaved(await saveFloorPlan(cloud, draft));
    } catch (caught) {
      setError(cloudMessage(caught, t));
    } finally {
      setSaving(false);
    }
  };
  const groups: { key: string; areaId: string | null }[] = [...draft.areas.map((area) => ({ key: area.id, areaId: area.id as string | null })), { key: "none", areaId: null }];

  return (
    <div className="max-w-list" data-testid="floor-editor">
      <section aria-labelledby="floor-areas">
        <h2 id="floor-areas" className="type-section">
          {t("floorAreas")}
        </h2>
        <p className="mt-1 text-ink-soft">{t("floorAreasHint")}</p>
        <ul className="mt-3 space-y-2">
          {draft.areas.map((area, index) => (
            <li key={area.id} className="flex items-center gap-2" data-testid="floor-area-row">
              <input
                className="field flex-1"
                aria-label={t("floorAreaName")}
                value={area.name}
                maxLength={MAX_AREA_CHARS}
                placeholder={t("floorAreaName")}
                onChange={(event) => setDraft((current) => ({ ...current, areas: current.areas.map((entry, at) => (at === index ? { ...entry, name: event.target.value } : entry)) }))}
                data-testid="floor-area-name"
              />
              <Button
                variant="ghost"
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
          variant="line"
          className="mt-2"
          disabled={draft.areas.length >= MAX_AREAS}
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

      <section className="mt-8" aria-labelledby="floor-add-tables">
        <h2 id="floor-add-tables" className="type-section">
          {t("floorAddTables")}
        </h2>
        <p className="mt-1 text-ink-soft">{t("floorAddTablesHint")}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-start">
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
          <Button variant="line" disabled={!adding.trim()} onClick={add} className="sm:self-end" data-testid="floor-tables-add">
            {t("floorAdd")}
          </Button>
        </div>
        {addNote ? (
          <p className="mt-2 text-ink-soft" data-testid="floor-tables-note">
            {addNote}
          </p>
        ) : null}
      </section>

      <section className="mt-8" aria-label={t("floorTablesCount").replace("{n}", String(draft.tables.length))}>
        <h2 className="type-section">{t("floorTablesCount").replace("{n}", String(draft.tables.length))}</h2>
        {groups.map((group) => {
          const tables = draft.tables.filter((table) => (table.areaId ?? null) === group.areaId);
          if (tables.length === 0) return null;
          return (
            <div key={group.key} className="mt-4">
              <h3 className="type-label text-ink-soft">{areaNames(group.areaId) || t("floorAreaName")}</h3>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {tables.map((table) => (
                  <li key={table.id} className="flex items-center gap-2 rounded-row border border-rule bg-paper-raised p-2" data-testid="floor-table-row" data-table={table.name} data-busy={busyIds.has(table.id) ? "true" : "false"}>
                    <input
                      className="field w-20"
                      aria-label={t("table")}
                      value={table.name}
                      maxLength={10}
                      onChange={(event) => setDraft((current) => ({ ...current, tables: current.tables.map((entry) => (entry.id === table.id ? { ...entry, name: event.target.value } : entry)) }))}
                      data-testid="floor-table-row-name"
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
                      variant="ghost"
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
        <p className="mt-6 notice" role="alert" data-testid="floor-editor-error">
          {error}
        </p>
      ) : null}
      {/* Save and Cancel: fixed along a phone's foot, under the floating buttons (DAN-152); at the foot of the column on a tablet. */}
      <div
        ref={dock}
        className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t border-rule bg-bar px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:sticky md:inset-x-auto md:z-10 md:-mx-8 md:mt-8 md:px-8 md:pb-3"
      >
        <Button disabled={saving} onClick={() => void save()} data-testid="floor-save">
          {saving ? t("floorSaving") : t("floorSave")}
        </Button>
        <Button variant="ghost" disabled={saving} onClick={onCancel} data-testid="floor-cancel">
          {t("cancel")}
        </Button>
      </div>
    </div>
  );
}
