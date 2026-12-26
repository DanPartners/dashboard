"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { lostCall } from "./ask-again";
import { featureState } from "./plans";
import { useShop } from "./shop-context";
import { getTimedMenus, onTimedMenus, readAgainIn, type TimedMenus } from "./timed-menus";
import { useAskAgain } from "./use-ask-again";
import type { ShopPlan } from "./plans";

/** The last menus read, per sign-in, so a page does not flash its marks each time it opens. */
let cached: { key: string; menus: TimedMenus } | null = null;

/** Whether the cloud has menus by time of day at all: one from before them says nothing of the feature. */
export function timedMenusBuilt(plan: ShopPlan): boolean {
  return plan.features.some((entry) => entry.feature === "TIMED_MENUS" && entry.built);
}

/**
 * The shop's menus by time of day, and what is served now (DAN-166). Null
 * until known, without the Dan cloud, or on a cloud from before them.
 *
 * Read again when the menu changes on any device, at the moment what is
 * served changes (the cloud says when), when the tab is looked at again, and
 * every five minutes besides. `set` takes the cloud's answer to a save.
 *
 * `failed` while there is nothing to show because the read failed (DAN-211,
 * text 72): a call that was lost is asked again by itself, and `again` is for
 * the button.
 */
export function useTimedMenus(plan: ShopPlan): { menus: TimedMenus | null; state: ReturnType<typeof featureState>; set: (next: TimedMenus) => void; failed: boolean; again: () => void } {
  const shop = useShop();
  const session = shop.persisted.session;
  const url = session?.serverUrl ?? null;
  const token = session?.token ?? null;
  const built = timedMenusBuilt(plan);
  const key = built && url && token ? `${url}:${token}` : "";
  const [menus, setMenus] = useState<TimedMenus | null>(() => (cached && cached.key === key ? cached.menus : null));
  const set = useCallback(
    (next: TimedMenus) => {
      if (key) cached = { key, menus: next };
      setMenus(next);
    },
    [key],
  );
  const [failure, setFailure] = useState<{ key: string; lost: object | null } | null>(null);
  const failed = Boolean(key) && menus === null && failure?.key === key;
  const asking = useAskAgain(failed ? (failure?.lost ?? null) : null);
  const changesAt = menus?.changesAt ?? null;
  // The moment the menus were last read again for: see `readAgainIn`.
  const readFor = useRef<string | null>(null);
  useEffect(() => {
    if (!key || !url || !token) return;
    let live = true;
    const load = () =>
      void getTimedMenus({ url, token })
        .then((next) => {
          cached = { key, menus: next };
          if (!live) return;
          setMenus(next);
          setFailure(null);
        })
        // Not known: the page keeps what it had, and says so when it had nothing.
        .catch((error: unknown) => {
          if (live) setFailure({ key, lost: lostCall(error) ? {} : null });
        });
    load();
    const stop = onTimedMenus(load);
    const seen = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", seen);
    return () => {
      live = false;
      stop();
      document.removeEventListener("visibilitychange", seen);
    };
  }, [key, url, token, asking.turn]);
  useEffect(() => {
    if (!key || !url || !token) return;
    let live = true;
    const timer = window.setTimeout(
      () => {
        readFor.current = changesAt;
        void getTimedMenus({ url, token })
          .then((next) => {
            cached = { key, menus: next };
            if (live) setMenus(next);
          })
          .catch(() => undefined);
      },
      readAgainIn(changesAt, Date.now(), readFor.current),
    );
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // `menus` too: each read sets the next one, even when the moment has not changed.
  }, [key, url, token, changesAt, menus]);
  return { menus: key ? menus : null, state: featureState(plan, "TIMED_MENUS"), set, failed, again: asking.again };
}
