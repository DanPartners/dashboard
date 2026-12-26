"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { withoutHold } from "./unsaved";

/**
 * A flow shown one section at a time, each the whole page (RK, 30 Nov 2026,
 * DAN-77). The step is kept in the page's address after the `#`, so the
 * browser's own back button goes to the step before, with everything typed
 * still there: the page itself is never left.
 */

/** The step after this one, or null at the last. */
export function stepAfter<T>(steps: readonly T[], current: T): T | null {
  const index = steps.indexOf(current);
  return index === -1 ? (steps[0] ?? null) : (steps[index + 1] ?? null);
}

/** The step before this one, or null at the first. */
export function stepBefore<T>(steps: readonly T[], current: T): T | null {
  const index = steps.indexOf(current);
  return index <= 0 ? null : steps[index - 1];
}

/** Where a step stands: "2 of 3". A step that is not in the list counts as the first. */
export function stepPlace<T>(steps: readonly T[], current: T): { n: number; total: number } {
  return { n: Math.max(0, steps.indexOf(current)) + 1, total: steps.length };
}

/** The step a page's address names, if it is one of the flow's. */
export function stepInHash<T extends string>(steps: readonly T[], hash: string): T | null {
  const named = hash.replace(/^#/, "");
  return (steps as readonly string[]).includes(named) ? (named as T) : null;
}

/**
 * The step on screen, a way to go to another, and a way back to the first
 * that leaves no step in the history. Going to a step adds it to the
 * browser's history; the back button returns to the one before. A flow
 * always opens at its first step, whatever the address says: what was typed
 * does not outlive the page.
 */
export function useSteps<T extends string>(steps: readonly T[]): [T, (next: T) => void, () => void] {
  const first = steps[0];
  const [step, setStep] = useState<T>(first);
  const known = useRef(steps);
  useEffect(() => {
    known.current = steps;
  });

  useEffect(() => {
    // Opened afresh: the first step, with nothing after the #.
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    const onPop = () => setStep(stepInHash(known.current, window.location.hash) ?? known.current[0]);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const go = useCallback((next: T) => {
    const hash = next === known.current[0] ? "" : `#${next}`;
    // Without the mark of a step held for "Leave without saving?" (DAN-211, text 25): the new step is the flow's own.
    window.history.pushState(withoutHold(window.history.state), "", window.location.pathname + window.location.search + hash);
    setStep(next);
    window.scrollTo({ top: 0 });
  }, []);

  const restart = useCallback(() => {
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    setStep(known.current[0]);
  }, []);

  // A step that has left the flow (the order no longer needs it): the first one.
  return [steps.includes(step) ? step : first, go, restart];
}
