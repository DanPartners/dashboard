"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Something about the shop that several parts of one page ask the cloud for
 * (DAN-211, text 41): asked once for all of them, again when `watch` says so
 * and each time the page comes back into view, and dropped when nobody shows
 * it any more. `known` is false until the first answer. An answer that could
 * not be had is `value` null with `known` true: the page then says what it
 * said before it could ask.
 */
type Fact<T> = { known: boolean; value: T | null };
type Entry = {
  fact: Fact<unknown>;
  listeners: Set<() => void>;
  load: () => Promise<unknown>;
  stop: (() => void) | null;
};

const UNKNOWN: Fact<unknown> = { known: false, value: null };
const entries = new Map<string, Entry>();

function ask(key: string) {
  const entry = entries.get(key);
  if (!entry) return;
  entry.load().then(
    (value) => tell(key, entry, { known: true, value }),
    // Not had: what was known stays, and nothing known becomes "cannot say".
    () => tell(key, entry, entry.fact.known ? entry.fact : { known: true, value: null }),
  );
}

function tell(key: string, entry: Entry, fact: Fact<unknown>) {
  if (entries.get(key) !== entry || entry.fact === fact) return;
  entry.fact = fact;
  for (const listener of entry.listeners) listener();
}

export function useSharedFact<T>(key: string | null, load: () => Promise<T>, watch?: (again: () => void) => () => void): Fact<T> {
  const subscribe = useCallback(
    (listener: () => void) => {
      if (!key) return () => undefined;
      let entry = entries.get(key);
      if (!entry) {
        entry = { fact: UNKNOWN, listeners: new Set(), load, stop: null };
        entries.set(key, entry);
      }
      const mine = entry;
      mine.load = load;
      mine.listeners.add(listener);
      if (!mine.stop) {
        const again = () => ask(key);
        const seen = () => {
          if (document.visibilityState === "visible") again();
        };
        const stopWatch = watch?.(again);
        document.addEventListener("visibilitychange", seen);
        mine.stop = () => {
          stopWatch?.();
          document.removeEventListener("visibilitychange", seen);
        };
        again();
      }
      return () => {
        mine.listeners.delete(listener);
        if (mine.listeners.size > 0) return;
        mine.stop?.();
        mine.stop = null;
        if (entries.get(key) === mine) entries.delete(key);
      };
    },
    // `load` and `watch` are new functions on every render: the key says what is asked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  const read = useCallback(() => (key ? (entries.get(key)?.fact ?? UNKNOWN) : UNKNOWN), [key]);
  return useSyncExternalStore(subscribe, read, () => UNKNOWN) as Fact<T>;
}
