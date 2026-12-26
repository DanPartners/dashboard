"use client";

import { useEffect, useRef, useState } from "react";
import { CHECK_EVERY_MS, getTablesNow, newCalls, onFloorPlan, waitingCalls } from "@/lib/floor";
import { tableFeatures } from "@/lib/flows";
import { featureState } from "@/lib/plans";
import { useShop } from "@/lib/shop-context";
import { queueSound } from "@/lib/sound-queue";
import { usePlan } from "./pro-feature";

/**
 * Calls from tables that nobody has marked as seen (DAN-132), for the count
 * beside Floor plan in the menu, on every page (DAN-211, text 54, which
 * changes the decision that calls show on the floor plan only). Asked when the
 * live channel says a table changed and every half minute, on Dan Pro with
 * table service on. A call that is new since the dashboard opened plays the
 * two notes, once per device and once for each call, unless this device muted
 * the sound: here and nowhere else, so the Floor plan page does not ring a
 * second time. One that came while the line was down rings when it is back.
 */
export function useTableCalls(): number {
  const shop = useShop();
  const plan = usePlan();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const tables = tableFeatures(shop.snapshot?.ordering.settings ?? { table: false });
  const open = tables && featureState(plan, "TABLE_CALLS") === "open";
  const muted = shop.persisted.soundMuted;
  const mutedRef = useRef(muted);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);
  const key = `${cloudUrl} ${cloudToken}`;
  const [answer, setAnswer] = useState<{ key: string; count: number } | null>(null);

  useEffect(() => {
    if (!open || !cloudUrl || !cloudToken) return;
    const cloud = { url: cloudUrl, token: cloudToken };
    let cancelled = false;
    // Answers can cross on a slow line: only the latest one counts.
    let asked = 0;
    // The calls known at the last answer; null before the first, which rings for nothing.
    let heard: Set<string> | null = null;
    const check = () => {
      const ask = ++asked;
      getTablesNow(cloud)
        .then((now) => {
          if (cancelled || ask !== asked) return;
          const calls = waitingCalls(now);
          if (heard === null) heard = new Set(calls.map((call) => call.id));
          for (const call of newCalls(heard, calls)) {
            heard.add(call.id);
            if (!mutedRef.current) queueSound(`call:${call.id}`, "call");
          }
          setAnswer({ key, count: calls.length });
        })
        .catch(() => undefined);
    };
    check();
    const stop = onFloorPlan(check);
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      stop();
      window.clearInterval(timer);
    };
  }, [open, cloudUrl, cloudToken, key]);

  return open && answer?.key === key ? answer.count : 0;
}
