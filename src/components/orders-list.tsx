"use client";

import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { columnName, columnOf, DEFAULT_BOARD, type Board } from "@/lib/board";
import { lostCall } from "@/lib/ask-again";
import { isDanError } from "@/lib/errors";
import { dayKey, formatPence, fulfilmentLabel, orderLabel, paymentWords, primaryName } from "@/lib/format";
import { discountLines } from "@/lib/ticket";
import { choiceFilter, listTime, mergeRows, onOrderChanged, STATUS_CHOICES, takenByName, withChanged, withLive, type OrderHistoryFilter, type StatusChoice } from "@/lib/history";
import { isToPay } from "@/lib/paying";
import { messageForError, useI18n, type CopyKey } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { useStill, type Still } from "@/lib/still";
import { useTapGuard } from "@/lib/tap-guard";
import { useAskAgain } from "@/lib/use-ask-again";
import { useBoardColour } from "@/lib/use-board-colour";
import { usePresence } from "@/lib/use-presence";
import { Collapse } from "@/stageshow/kit/motion/Collapse";
import type { Order } from "@/lib/types";
import { CouldNotLoad } from "./could-not-load";
import { Docket } from "./orders-board";
import { Button, Toggle } from "./ui";

const WHICH_LABEL: Record<StatusChoice, CopyKey> = { all: "listAll", open: "listOpen", completed: "statusCompleted", cancelled: "statusCancelled", to_pay: "toPay" };
/*
 * The room the list itself has decides its shape, not the window (DAN-190): the menu open or put away, the reading size
 * and the screen all change it. A table where every column's words fit; with less, each order on two lines (its number,
 * customer and total, then when, where, what and how it is paid); on a phone, a line for each.
 * Where the order came from (Online, Counter) is left out while the second of two lines has no room for the whole word.
 */
const TABLE = "@min-[60.5rem]:grid-cols-[4.5rem_6.5rem_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.74fr)_minmax(0,1fr)_5rem] @min-[60.5rem]:gap-x-3";
const TWO_LINES = "@min-[30rem]:grid-cols-[5.75rem_5.75rem_minmax(0,1fr)_auto] @min-[30rem]:gap-x-2 @min-[30rem]:gap-y-1";

type Loaded = { key: string; rows: Order[]; next: string | null; pages: number; error: string | null; /** The call was lost, not refused: asked again by itself (DAN-211, text 72). */ lost: object | null };

/** A value that settles a moment after the last change: the search box, so each letter is not a request. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * Orders as a list: newest first, back through every order the shop has.
 * Search by number, name or phone; narrow to a day and to open, completed
 * or cancelled orders, or the ones still to pay (To pay, DAN-91). A row
 * opens the order's docket.
 */
export function OrdersList() {
  const { t } = useI18n();
  const shop = useShop();
  const board = shop.snapshot?.board ?? DEFAULT_BOARD;
  const live = useMemo(() => shop.snapshot?.orders ?? [], [shop.snapshot?.orders]);
  const guard = useTapGuard();
  // Rows move here too, as new orders come in (DAN-211, text 62).
  const still = useStill();
  const [search, setSearch] = useState("");
  const [day, setDay] = useState("");
  const [which, setWhich] = useState<StatusChoice>("all");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [cardError, setCardError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const settledSearch = useSettled(search, 300);
  const filter: OrderHistoryFilter = useMemo(() => ({ search: settledSearch.trim(), day, ...choiceFilter(which) }), [settledSearch, day, which]);
  const key = JSON.stringify(filter);
  // A new order on the board is a new first row here too.
  const newest = live[0]?.id ?? "";

  const fail = (error: unknown) => messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined);
  const loadFirst = useEffectEvent(() => shop.loadOrderHistory(filter));
  const asking = useAskAgain(loaded?.key === key ? loaded.lost : null);

  useEffect(() => {
    let stale = false;
    loadFirst().then(
      (page) => {
        if (stale) return;
        setLoaded((current) =>
          // The same list, refreshed: keep the older pages already shown.
          current && current.key === key && !current.error
            ? { ...current, rows: mergeRows(current.rows, page.orders), next: current.pages > 1 ? current.next : page.next }
            : { key, rows: page.orders, next: page.next, pages: 1, error: null, lost: null },
        );
      },
      (error: unknown) => {
        if (stale) return;
        // A list that has loaded keeps what it shows when a later call is lost (DAN-211, text 72).
        setLoaded((current) => (current && current.key === key && !current.error ? current : { key, rows: [], next: null, pages: 1, error: fail(error), lost: lostCall(error) ? {} : null }));
      },
    );
    return () => {
      stale = true;
    };
    // `fail` only words the error; the list follows the filter and the newest order.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, newest, asking.turn]);

  // A button that gives back the changed order puts it into its row (DAN-211, text 67).
  useEffect(() => onOrderChanged((order) => setLoaded((latest) => (latest ? { ...latest, rows: withChanged(latest.rows, order) } : latest))), []);

  const current = loaded?.key === key ? loaded : null;
  // To pay lists what is still to pay: one marked Paid meanwhile leaves the list at once.
  const rows = useMemo(() => {
    const shown = withLive(current?.rows ?? [], live);
    return which === "to_pay" ? shown.filter(isToPay) : shown;
  }, [current?.rows, live, which]);

  // A new order opens its row's space, and one that leaves the list folds its space shut (DAN-113).
  const shownRows = usePresence(rows, orderId, key, Boolean(current));

  const more = () => {
    if (!current?.next || loadingMore) return;
    setLoadingMore(true);
    shop
      .loadOrderHistory(filter, current.next)
      .then((page) => setLoaded((latest) => (latest && latest.key === key ? { ...latest, rows: mergeRows(latest.rows, page.orders), next: page.next, pages: latest.pages + 1 } : latest)))
      .catch((error: unknown) => setCardError(fail(error)))
      .finally(() => setLoadingMore(false));
  };

  const label = "block type-label text-ink-soft";
  const today = dayKey(now);

  return (
    <div className="@container" data-testid="orders-list">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 basis-64">
          <span className={label}>{t("listSearch")}</span>
          <input type="search" value={search} maxLength={60} onChange={(event) => setSearch(event.target.value)} className="mt-1 field" data-testid="list-search" />
        </label>
        <label>
          <span className={label}>{t("listDay")}</span>
          <input type="date" value={day} max={today} onChange={(event) => setDay(event.target.value)} className="mt-1 field w-auto" data-testid="list-day" />
        </label>
        <div className="flex gap-2">
          <Toggle pressed={day === today} onClick={() => setDay(day === today ? "" : today)}>
            {t("listToday")}
          </Toggle>
          {day ? (
            <Button variant="neutral" onClick={() => setDay("")}>
              {t("listAnyDay")}
            </Button>
          ) : null}
        </div>
        <label>
          <span className={label}>{t("listWhich")}</span>
          <select value={which} onChange={(event) => setWhich(event.target.value as StatusChoice)} className="mt-1 field w-auto" data-testid="list-which">
            {(Object.keys(STATUS_CHOICES) as StatusChoice[]).map((choice) => (
              <option key={choice} value={choice}>
                {t(WHICH_LABEL[choice])}
              </option>
            ))}
          </select>
        </label>
      </div>

      {cardError ? (
        <p className="mb-4 notice-bad text-sm" role="alert">
          {cardError}
        </p>
      ) : null}
      {current?.error ? (
        current.lost ? (
          <CouldNotLoad className="mb-4" message={current.error} again={asking.again} testId="list-error" />
        ) : (
          <p className="mb-4 notice-bad" role="alert" data-testid="list-error">
            {current.error}
          </p>
        )
      ) : null}

      <div className={`hidden px-5 pb-2 type-label text-ink-soft @min-[60.5rem]:grid ${TABLE}`} aria-hidden="true" data-testid="list-headings">
        <span>{t("listColNumber")}</span>
        <span>{t("listColTime")}</span>
        <span>{t("listColCustomer")}</span>
        <span>{t("listColType")}</span>
        <span>{t("listColWhere")}</span>
        <span>{t("listColPayment")}</span>
        <span className="text-right">{t("listColTotal")}</span>
      </div>
      {/* One card (DAN-191). Each row draws its own faint line over it, so a row folding away takes its line with it. */}
      <ul className="card px-card py-2 empty:hidden" aria-busy={!current} data-testid="list-rows">
        {shownRows.map(({ item: order, arriving, leaving }) => (
          <Row
            key={order.id}
            order={order}
            board={board}
            now={now}
            open={!leaving && open === order.id}
            arriving={arriving}
            leaving={leaving}
            onToggle={() => setOpen(open === order.id ? null : order.id)}
            guard={guard}
            still={still}
            onError={setCardError}
          />
        ))}
      </ul>
      {!current ? (
        <p className="py-6 text-ink-soft" data-testid="list-loading">
          {t("listLoading")}
        </p>
      ) : rows.length === 0 && !current.error ? (
        <p className="py-6 text-ink-soft" data-testid="list-none">
          {t("listNone")}
        </p>
      ) : null}
      {current && rows.length > 0 ? (
        <div className="mt-4">
          {current.next ? (
            <Button variant="neutral" busy={loadingMore} onClick={more} data-testid="list-more">
              {t("listMore")}
            </Button>
          ) : (
            <p className="type-hint text-ink-soft" data-testid="list-end">
              {t("listEnd")}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );

}

const orderId = (order: Order) => order.id;

function Row({
  order,
  board,
  now,
  open,
  arriving,
  leaving,
  onToggle,
  guard,
  still,
  onError,
}: {
  order: Order;
  board: Board;
  now: Date;
  open: boolean;
  /** New to a list already on show: it opens its space as it comes in. */
  arriving: boolean;
  /** Gone from the list: it stays where it was while its space folds shut. */
  leaving: boolean;
  onToggle: () => void;
  guard: ReturnType<typeof useTapGuard>;
  still: Still;
  onError: (message: string | null) => void;
}) {
  // An arriving row is drawn shut first, then opens on the next frames.
  const [entered, setEntered] = useState(!arriving);
  useEffect(() => {
    if (entered) return;
    let second = 0;
    const first = window.requestAnimationFrame(() => {
      second = window.requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      window.cancelAnimationFrame(first);
      window.cancelAnimationFrame(second);
    };
  }, [entered]);
  const { t, locale } = useI18n();
  const shop = useShop();
  const shown = useBoardColour();
  const column = order.status === "cancelled" ? null : columnOf(board, order);
  const where = order.status === "cancelled" ? t(order.rejected ? "statusRejected" : "statusCancelled") : column ? columnName(column, locale) : t("statusCompleted");
  const colour = column ? shown(column.colour) : "transparent";
  const customer = [order.customerName, order.phone].filter(Boolean).join(" · ");
  const type = fulfilmentLabel(order, t);
  const source = t(order.source === "online" ? "sourceOnline" : order.source === "phone" ? "sourcePhone" : "sourceCounter");
  const paying = paymentWords(order, t);
  const payment = paying?.text ?? "";
  // Still to pay stands out from the rest (DAN-191); a cancelled order has nothing to collect.
  const paid = paying?.paid !== false || order.status === "cancelled";
  const time = listTime(order.createdAt, now, locale);
  const discounts = discountLines(order);
  const number = orderLabel(order.number, t("numberWaiting"));
  const takenBy = takenByName(order, shop.persisted.session?.staff);

  return (
    <li className="group/row" data-testid={leaving ? "list-row-leaving" : "list-row"} data-order={order.id} data-status={order.status} inert={leaving || undefined}>
      <Collapse open={entered && !leaving}>
        <div className="border-t border-rule-faint group-first/row:border-t-0">
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className={`list-row grid min-h-control cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 py-3 text-left ${TWO_LINES} ${TABLE} ${order.status === "cancelled" ? "text-ink-soft" : ""}`}
          >
            <span className={`type-sub leading-none ${order.status === "cancelled" ? "line-through" : ""}`} data-testid="list-number">
              {number}
            </span>
            <span className="order-4 col-span-3 text-sm text-ink-soft @min-[30rem]:order-3 @min-[30rem]:col-span-1 @min-[60.5rem]:order-none @min-[60.5rem]:text-base @min-[60.5rem]:text-ink" data-testid="list-time">
              {time}
            </span>
            <span className="order-5 col-span-3 min-w-0 truncate text-sm @min-[30rem]:order-1 @min-[30rem]:col-span-2 @min-[30rem]:text-base @min-[60.5rem]:order-none @min-[60.5rem]:col-span-1" data-testid="list-customer">
              {customer || <span className="text-ink-soft">{t("listNoCustomer")}</span>}
            </span>
            <span className="order-6 col-span-3 min-w-0 truncate text-sm text-ink-soft @min-[30rem]:order-5 @min-[30rem]:col-span-1 @min-[60.5rem]:order-none @min-[60.5rem]:text-base @min-[60.5rem]:text-ink">
              {type}
              <span className="ml-2 text-sm text-ink-soft @min-[30rem]:hidden @min-[37rem]:inline" data-testid="list-source">
                {source}
              </span>
              {/* Who took it, unless it was whoever is signed in (DAN-94). */}
              {takenBy ? (
                <span className="ml-2 text-sm text-ink-soft" data-testid="list-taken-by">
                  · {takenBy}
                </span>
              ) : null}
            </span>
            <span className="order-2 min-w-0 truncate @min-[30rem]:order-4 @min-[30rem]:text-sm @min-[60.5rem]:order-none @min-[60.5rem]:text-base" data-testid="list-where">
              <span className="stage-dot mr-2 align-[0.0625rem]" style={{ "--stage": colour } as React.CSSProperties} aria-hidden="true" />
              {where}
            </span>
            <span className={`order-7 col-span-3 min-w-0 truncate text-sm @min-[30rem]:order-6 @min-[30rem]:col-span-1 @min-[30rem]:text-right @min-[60.5rem]:order-none @min-[60.5rem]:text-left ${paid ? "text-ink-soft" : "font-medium text-warn-ink"}`}>{payment}</span>
            <span className="order-3 text-right font-display tabular-nums @min-[30rem]:order-2 @min-[60.5rem]:order-none" data-testid="list-total">
              {formatPence(order.totalPence)}
            </span>
            {/* Every discount on the bill that is not a promo code, with what it took off (DAN-211, text 88). */}
            {discounts.length > 0 ? (
              <span className="order-last col-span-full min-w-0 truncate text-left text-sm text-ink-soft" data-testid="list-discounts">
                {discounts.map((line) => `${primaryName(line.nameEn, line.nameZh, locale)} ${line.amount}`).join(" · ")}
              </span>
            ) : null}
          </button>
          {/* The docket arrives whole from just above, and the rows below move down for it. */}
          <Collapse open={open} reveal="drop">
            {open ? (
              <div className="-mx-3 mb-3 tile p-3 sm:p-4" data-testid="list-docket">
                <div className="max-w-md">
                <Docket order={order} board={board} colour={colour === "transparent" ? "var(--color-rule)" : colour} now={now.getTime()} rewardReady={false} locked={false} guard={guard} still={still} onError={onError} />
                </div>
              </div>
            ) : null}
          </Collapse>
        </div>
      </Collapse>
    </li>
  );
}
