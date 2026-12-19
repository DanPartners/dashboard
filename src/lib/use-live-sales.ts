"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_BOARD } from "./board";
import { coversRange, fetchRangeOrders, liveSales, mergeOrders, rangeDays, type LiveSales } from "./sales";
import { useShop } from "./shop-context";
import type { Order, SalesRange } from "./types";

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

type Fetched = { days: string; orders: Order[] | null };

/**
 * The Sales page's figures, live. The board's orders are kept current by the
 * shop's live channel (a new order, a move, a payment, from any device and
 * from the cloud itself), and a demo's visitor has the tab's sample orders
 * among them, so every change shows here at once with nothing to poll. A
 * shop with more orders in the range than the board's newest 200 has the
 * rest from the order list once, with the live copies on top.
 */
export function useLiveSales(range: SalesRange): { sales: LiveSales | null; failed: boolean; updatedAt: Date | null } {
  const shop = useShop();
  const now = useNow();
  const boardOrders = shop.snapshot?.orders ?? null;
  const board = shop.snapshot?.board ?? DEFAULT_BOARD;
  const ready = boardOrders !== null;
  const covered = boardOrders ? coversRange(boardOrders, range, now) : true;
  const days = rangeDays(range, now).join(",");

  const load = useRef(shop.loadOrderHistory);
  useEffect(() => {
    load.current = shop.loadOrderHistory;
  }, [shop.loadOrderHistory]);

  const [fetched, setFetched] = useState<Fetched | null>(null);
  useEffect(() => {
    if (!ready || covered) return;
    let cancelled = false;
    fetchRangeOrders(days.split(","), (filter, before) => load.current(filter, before))
      .then((orders) => {
        if (!cancelled) setFetched({ days, orders });
      })
      .catch(() => {
        if (!cancelled) setFetched({ days, orders: null });
      });
    return () => {
      cancelled = true;
    };
  }, [ready, covered, days]);

  const fetchedHere = fetched?.days === days ? fetched : null;
  const failed = !covered && fetchedHere !== null && fetchedHere.orders === null;
  const orders = useMemo(() => {
    if (!boardOrders) return null;
    if (covered) return boardOrders;
    return fetchedHere?.orders ? mergeOrders(fetchedHere.orders, boardOrders) : null;
  }, [boardOrders, covered, fetchedHere]);

  const sales = useMemo(() => (orders ? liveSales(orders, range, now, board) : null), [orders, range, now, board]);

  // When the figures last changed, said beside the live light.
  const signature = sales ? JSON.stringify([sales.summary.totalPence, sales.summary.orderCount, sales.status, sales.payment]) : null;
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  useEffect(() => {
    if (signature === null) return;
    const timer = window.setTimeout(() => setUpdatedAt(new Date()), 0);
    return () => window.clearTimeout(timer);
  }, [signature]);

  return { sales, failed, updatedAt };
}
