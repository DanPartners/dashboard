"use client";

import { useEffect } from "react";

/**
 * Asks the browser to keep the screen on while `on` (DAN-211, text 41): the
 * shop is open and Orders or the Floor plan is in view. Let go when the page
 * is hidden, the shop closes or the page is left. A browser that cannot or
 * will not (low battery, an older tablet) says nothing, and the shop closes
 * as before when no dashboard has been open for 5 minutes.
 */
export function useScreenOn(on: boolean) {
  useEffect(() => {
    if (!on || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let asking = false;
    let gone = false;
    const letGo = () => {
      const held = lock;
      lock = null;
      void held?.release().catch(() => undefined);
    };
    const take = () => {
      if (gone || lock || asking || document.visibilityState !== "visible") return;
      asking = true;
      navigator.wakeLock
        .request("screen")
        .then((next) => {
          lock = next;
          // The browser lets go by itself when the page is hidden: it is asked again when the page is back.
          next.addEventListener("release", () => {
            if (lock === next) lock = null;
          });
          if (gone || document.visibilityState !== "visible") letGo();
        })
        .catch(() => undefined)
        .finally(() => {
          asking = false;
        });
    };
    const seen = () => (document.visibilityState === "visible" ? take() : letGo());
    take();
    document.addEventListener("visibilitychange", seen);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", seen);
      letGo();
    };
  }, [on]);
}
