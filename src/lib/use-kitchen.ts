"use client";

import { useEffect, useState } from "react";
import { CHECK_EVERY_MS, getKitchen, getKitchenProgress, onKitchen, type Kitchen, type KitchenPart } from "./kitchen";
import { useShop } from "./shop-context";
import { isVisitor } from "./visitor";

/** The last kitchen read, per sign-in, so the menu does not flash its Kitchen link on each page. */
let cached: { key: string; kitchen: Kitchen } | null = null;

/**
 * The shop's kitchen screens (DAN-133): its stations, the delay, and whether
 * they are in use (Dan Pro with a station set up). Null until known, or
 * without the Dan cloud. Loads again when the settings change on any device.
 * A demo's visitor has none: the demo is the board.
 */
export function useKitchen(): Kitchen | null {
  const shop = useShop();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const visitor = isVisitor(session);
  const key = cloudUrl && cloudToken && !visitor ? `${cloudUrl}:${cloudToken}` : "";
  const [kitchen, setKitchen] = useState<Kitchen | null>(() => (cached && cached.key === key ? cached.kitchen : null));
  useEffect(() => {
    if (!key || !cloudUrl || !cloudToken) return;
    let live = true;
    const load = () =>
      void getKitchen({ url: cloudUrl, token: cloudToken })
        .then((next) => {
          cached = { key, kitchen: next };
          if (live) setKitchen(next);
        })
        // Not known: the page keeps what it had.
        .catch(() => undefined);
    load();
    const stop = onKitchen(load);
    return () => {
      live = false;
      stop();
    };
  }, [key, cloudUrl, cloudToken]);
  return key ? kitchen : null;
}

/**
 * Which stations are done, by order (DAN-133), for the board's dockets.
 * Loads again when an order changes, when the settings do, and every half
 * minute. Empty while the screens are not in use.
 */
export function useKitchenProgress(on: boolean): Map<string, KitchenPart[]> {
  const shop = useShop();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const orders = shop.snapshot?.orders;
  const [progress, setProgress] = useState<Map<string, KitchenPart[]>>(() => new Map());
  useEffect(() => {
    if (!on || !cloudUrl || !cloudToken) return;
    let live = true;
    const load = () =>
      void getKitchenProgress({ url: cloudUrl, token: cloudToken })
        .then((list) => {
          if (live) setProgress(new Map(list.map((entry) => [entry.orderId, entry.stations])));
        })
        .catch(() => undefined);
    load();
    const stop = onKitchen(load);
    const timer = window.setInterval(load, CHECK_EVERY_MS);
    return () => {
      live = false;
      stop();
      window.clearInterval(timer);
    };
  }, [on, cloudUrl, cloudToken, orders]);
  return on ? progress : EMPTY;
}

const EMPTY = new Map<string, KitchenPart[]>();
