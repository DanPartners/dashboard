"use client";

import { useEffect, useRef, useState } from "react";
import { CHECK_EVERY_MS, getBookingsAhead, getBookingsUnseen, onBookings, unseenSound } from "@/lib/bookings";
import { featureState } from "@/lib/plans";
import { useShop } from "@/lib/shop-context";
import { queueSound } from "@/lib/sound-queue";
import { usePlan } from "./pro-feature";

/**
 * Online bookings staff have not seen (DAN-157) and bookings a guest has
 * cancelled (DAN-211, text 43, without a sound), for the count beside
 * Bookings in the menu. Asked when the live channel says a booking changed
 * and every half minute, on Dan Pro. When a newer one comes the 叮 plays,
 * once per device, unless this device muted it; what is already there when
 * the dashboard opens makes no sound. Opening the Bookings page marks them seen.
 */
export function useBookingsUnseen(): number {
  const shop = useShop();
  const plan = usePlan();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const open = featureState(plan, "BOOKINGS") === "open";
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
    // The newest unseen booking's number at the last answer; undefined before the first.
    let last: number | null | undefined = undefined;
    const check = () => {
      const ask = ++asked;
      getBookingsUnseen(cloud)
        .then(({ count, newest }) => {
          if (cancelled || ask !== asked) return;
          const sound = unseenSound(last, newest);
          if (sound && !mutedRef.current) queueSound(sound, "order");
          last = newest;
          setAnswer({ key, count });
        })
        .catch(() => undefined);
    };
    check();
    const stop = onBookings(check);
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      stop();
      window.clearInterval(timer);
    };
  }, [open, cloudUrl, cloudToken, key]);

  return open && answer?.key === key ? answer.count : 0;
}

/**
 * Whether a booking is still to come (DAN-211, text 43): asked only while
 * `wanted` (table service is off), when the live channel says a booking
 * changed and every half minute, so Bookings stays in the menu until the
 * last one is over.
 */
export function useBookingsAhead(wanted: boolean): boolean {
  const shop = useShop();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const key = `${cloudUrl} ${cloudToken}`;
  const [answer, setAnswer] = useState<{ key: string; ahead: boolean } | null>(null);

  useEffect(() => {
    if (!wanted || !cloudUrl || !cloudToken) return;
    const cloud = { url: cloudUrl, token: cloudToken };
    let cancelled = false;
    let asked = 0;
    const check = () => {
      const ask = ++asked;
      getBookingsAhead(cloud)
        .then((count) => {
          if (!cancelled && ask === asked) setAnswer({ key, ahead: count > 0 });
        })
        .catch(() => undefined);
    };
    check();
    const stop = onBookings(check);
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      stop();
      window.clearInterval(timer);
    };
  }, [wanted, cloudUrl, cloudToken, key]);

  return wanted && answer?.key === key ? answer.ahead : false;
}
