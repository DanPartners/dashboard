"use client";

import { useEffect, useRef, useState } from "react";

/** How long a figure takes to count to its new value. */
export const COUNT_MS = 700;
/** How long a figure that went up keeps its highlight and its "+" note. */
export const RISE_MS = 2400;

/** Fast at first, settling gently: the "arrive" curve of the board's motion. */
export function easeOut(progress: number): number {
  const t = Math.min(1, Math.max(0, progress));
  return 1 - Math.pow(1 - t, 3);
}

/** A whole number on its way from `from` to `to`, `elapsed` ms into a count of `duration` ms. */
export function tweenAt(from: number, to: number, elapsed: number, duration = COUNT_MS): number {
  if (duration <= 0 || elapsed >= duration) return to;
  return Math.round(from + (to - from) * easeOut(elapsed / duration));
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * A figure that counts to each new value rather than jumping. It starts at
 * its first value, so a page opening does not count up from nothing, and a
 * change while it is counting carries on from where it is. With reduced
 * motion it simply changes.
 */
export function useCountUp(target: number, duration = COUNT_MS): number {
  const [shown, setShown] = useState(target);
  const at = useRef(target);
  useEffect(() => {
    const from = at.current;
    if (from === target) return;
    let frame = 0;
    if (prefersReducedMotion()) {
      frame = requestAnimationFrame(() => {
        at.current = target;
        setShown(target);
      });
      return () => cancelAnimationFrame(frame);
    }
    let began: number | null = null;
    const step = (time: number) => {
      began ??= time;
      const value = tweenAt(from, target, time - began, duration);
      at.current = value;
      setShown(value);
      if (value !== target) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return shown;
}

/**
 * Whether a figure has just gone up, and by how much, for a short highlight.
 * A change of `scope` (another range) is a different figure, not a rise.
 */
export function useRise(value: number, scope: string): { delta: number; id: number } | null {
  const [seen, setSeen] = useState({ value, scope });
  const [rise, setRise] = useState<{ delta: number; id: number } | null>(null);
  if (seen.value !== value || seen.scope !== scope) {
    setSeen({ value, scope });
    if (seen.scope === scope && value > seen.value) setRise({ delta: value - seen.value, id: (rise?.id ?? 0) + 1 });
    else if (seen.scope !== scope) setRise(null);
  }
  useEffect(() => {
    if (!rise) return;
    const timer = window.setTimeout(() => setRise(null), RISE_MS);
    return () => window.clearTimeout(timer);
  }, [rise]);
  return rise;
}
