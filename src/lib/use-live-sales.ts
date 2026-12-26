"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { lostCall } from "./ask-again";
import { DEFAULT_BOARD } from "./board";
import { dayKey } from "./format";
import { coversRange, fetchRangeOrders, mergeOrders, periodSales, periodWindow, rangeDays, type LiveSales, type SalesPeriod } from "./sales";
import { useShop } from "./shop-context";
import type { Order, SalesLastWeek, SalesRange } from "./types";
import { useAskAgain } from "./use-ask-again";
import { isVisitor } from "./visitor";

/** How often the page's clock moves on: the current hour's bar, and today at midnight. */
const TICK_MS = 30_000;

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** `error` and `lost` when the orders could not be fetched: a call that was lost is asked again (DAN-211, text 72). */
type Fetched = { days: string; orders: Order[] | null; error?: unknown; lost?: object | null };

/**
 * The Sales page's figures, live. The board's orders are kept current by the
 * shop's live channel (a new order, a move, a payment, from any device and
 * from the cloud itself), and a demo's visitor has the tab's sample orders
 * among them, so every change shows here at once with nothing to poll. A
 * shop with more orders in the range than the board's newest 200 has the
 * rest from the order list once, with the live copies on top.
 */
export function useLiveSales(period: SalesPeriod): { sales: LiveSales | null; failed: boolean; error: unknown; again: () => void; updatedAt: Date | null; now: Date } {
  const shop = useShop();
  const now = useNow();
  // Yesterday and last week are seen from their last second (DAN-211, text 58): the same rules then give the whole of them.
  const { range, at } = periodWindow(period, now);
  const boardOrders = shop.snapshot?.orders ?? null;
  const board = shop.snapshot?.board ?? DEFAULT_BOARD;
  const tablesPayAtEnd = shop.snapshot?.ordering.tablePaysAtEnd ?? false;
  const ready = boardOrders !== null;
  const covered = boardOrders ? coversRange(boardOrders, range, at) : true;
  const days = rangeDays(range, at).join(",");

  const load = useRef(shop.loadOrderHistory);
  useEffect(() => {
    load.current = shop.loadOrderHistory;
  }, [shop.loadOrderHistory]);

  const [fetched, setFetched] = useState<Fetched | null>(null);
  const asking = useAskAgain(fetched?.days === days && !covered ? (fetched.lost ?? null) : null);
  useEffect(() => {
    if (!ready || covered) return;
    let cancelled = false;
    fetchRangeOrders(days.split(","), (filter, before) => load.current(filter, before))
      .then((orders) => {
        if (!cancelled) setFetched({ days, orders });
      })
      .catch((error: unknown) => {
        if (!cancelled) setFetched({ days, orders: null, error, lost: lostCall(error) ? {} : null });
      });
    return () => {
      cancelled = true;
    };
  }, [ready, covered, days, asking.turn]);

  const fetchedHere = fetched?.days === days ? fetched : null;
  const failed = !covered && fetchedHere !== null && fetchedHere.orders === null;
  const orders = useMemo(() => {
    if (!boardOrders) return null;
    if (covered) return boardOrders;
    return fetchedHere?.orders ? mergeOrders(fetchedHere.orders, boardOrders) : null;
  }, [boardOrders, covered, fetchedHere]);

  const sales = useMemo(() => (orders ? periodSales(orders, period, now, board, tablesPayAtEnd) : null), [orders, period, now, board, tablesPayAtEnd]);

  // When the figures last changed, said beside the live light.
  const signature = sales ? JSON.stringify([sales.summary.totalPence, sales.summary.orderCount, sales.status, sales.payment]) : null;
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  useEffect(() => {
    if (signature === null) return;
    const timer = window.setTimeout(() => setUpdatedAt(new Date()), 0);
    return () => window.clearTimeout(timer);
  }, [signature]);

  return { sales, failed, error: failed ? fetchedHere?.error : null, again: asking.again, updatedAt, now };
}

/** How often last week's figures are asked for again: they grow through the day, as today's do. */
const LAST_WEEK_MS = 5 * 60_000;

type LastWeekAnswer = Record<SalesRange, SalesLastWeek | null>;

/** The last answer, per sign-in and day, so the page has its comparison at once when it is opened again. */
let kept: { key: string; answer: LastWeekAnswer } | null = null;

/**
 * What last week had taken by this time (DAN-224), from the cloud: those
 * orders are not among the board's. Asked for as the page opens, every five
 * minutes, on a new day, when the cloud is back, and when the tab is looked
 * at again. Undefined while it is not known. Null is the cloud's: the shop had
 * taken no order by then.
 * Never asked for a demo's visitor: a demo's orders go after two hours, so it
 * has no last week.
 */
export function useLastWeek(range: SalesRange): SalesLastWeek | null | undefined {
  const shop = useShop();
  const now = useNow();
  const session = shop.persisted.session;
  const wanted = Boolean(session?.token) && !isVisitor(session);
  const key = wanted ? `${session?.token} ${dayKey(now)}` : "";
  const down = shop.cloud === "offline";

  const load = useRef(shop.loadLastWeek);
  useEffect(() => {
    load.current = shop.loadLastWeek;
  }, [shop.loadLastWeek]);

  const [asked, setAsked] = useState<{ key: string; answer: LastWeekAnswer | null } | null>(() => (kept?.key === key ? kept : null));
  useEffect(() => {
    if (!key || down) return;
    let live = true;
    const ask = () => {
      if (document.visibilityState !== "visible") return;
      load
        .current()
        .then((answer) => {
          kept = { key, answer };
          if (live) setAsked(kept);
        })
        // Not known: an earlier answer stays, and with none the page says nothing of last week.
        .catch(() => {
          if (live) setAsked((before) => (before?.key === key ? before : { key, answer: null }));
        });
    };
    ask();
    const timer = window.setInterval(ask, LAST_WEEK_MS);
    document.addEventListener("visibilitychange", ask);
    return () => {
      live = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [key, down]);

  return asked?.key === key ? asked.answer?.[range] : undefined;
}
