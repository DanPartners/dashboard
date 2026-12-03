"use client";

import { useEffect, useState } from "react";

/** How long a row that has left stays, folding its space shut, before it is gone: the Collapse's 0.5s and a little more. */
export const LEAVE_MS = 600;

/** A row that has left, and the row it stood before (null: it was last). */
export type Gone<T> = { item: T; before: string | null };

/** A row as shown: just arrived (it opens its space), or leaving (it folds its space), or neither. */
export type Present<T> = { item: T; id: string; arriving: boolean; leaving: boolean };

/** The rows in `previous` that are not in `next`, each with the row it stood before. */
export function leftFrom<T>(previous: readonly T[], next: readonly T[], idOf: (item: T) => string): Gone<T>[] {
  const staying = new Set(next.map(idOf));
  const gone: Gone<T>[] = [];
  let waiting: T[] = [];
  for (const item of previous) {
    const id = idOf(item);
    if (staying.has(id)) {
      for (const left of waiting) gone.push({ item: left, before: id });
      waiting = [];
    } else {
      waiting.push(item);
    }
  }
  for (const left of waiting) gone.push({ item: left, before: null });
  return gone;
}

/** The rows to show: `next` in its order, each row that left back where it stood, marked leaving. */
export function present<T>(next: readonly T[], gone: readonly Gone<T>[], arrivals: ReadonlySet<string>, idOf: (item: T) => string): Present<T>[] {
  const ids = new Set(next.map(idOf));
  const leaving = gone.filter((entry) => !ids.has(idOf(entry.item)));
  const shown: Present<T>[] = [];
  const leave = (entry: Gone<T>) => shown.push({ item: entry.item, id: idOf(entry.item), arriving: false, leaving: true });
  for (const item of next) {
    const id = idOf(item);
    leaving.filter((entry) => entry.before === id).forEach(leave);
    shown.push({ item, id, arriving: arrivals.has(id), leaving: false });
  }
  leaving.filter((entry) => entry.before === null || !ids.has(entry.before)).forEach(leave);
  return shown;
}

/**
 * Rows that come and go without popping (DAN-113, the standard's "nothing
 * pops"): a row that arrives in a list already on show opens its space, and
 * one that leaves stays where it was while its space folds shut. A new list
 * (another `key`, such as a new search) or one still loading (`ready` false)
 * simply shows: nothing arrives or leaves when the whole list changes.
 */
export function usePresence<T>(items: readonly T[], idOf: (item: T) => string, key: string, ready: boolean): Present<T>[] {
  const [seen, setSeen] = useState({ items, key, ready });
  const [gone, setGone] = useState<Gone<T>[]>([]);
  const [arrivals, setArrivals] = useState<ReadonlySet<string>>(() => new Set());

  // Worked out while rendering, so a leaving row is never unmounted in between (React's "adjusting state when a prop changes").
  if (seen.items !== items || seen.key !== key || seen.ready !== ready) {
    const same = seen.key === key && seen.ready && ready;
    setSeen({ items, key, ready });
    if (same) {
      const before = present(seen.items, gone, arrivals, idOf).map((row) => row.item);
      const had = new Set(before.map(idOf));
      setGone(leftFrom(before, items, idOf));
      setArrivals(new Set(items.map(idOf).filter((id) => !had.has(id))));
    } else {
      setGone([]);
      setArrivals(new Set());
    }
  }

  useEffect(() => {
    if (gone.length === 0) return;
    const timer = window.setTimeout(() => setGone([]), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [gone]);

  return present(items, gone, arrivals, idOf);
}
