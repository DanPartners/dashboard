"use client";

import { useCallback } from "react";

/** Every bar docked at the foot of the screen now, with its height. */
const docked = new Map<HTMLElement, number>();

function publish() {
  const tallest = Math.max(0, ...docked.values());
  if (tallest > 0) document.documentElement.style.setProperty("--dock", `${tallest}px`);
  else document.documentElement.style.removeProperty("--dock");
}

/**
 * For a bar along the bottom of a phone's screen (DAN-152): while it is on the
 * page, `--dock` holds its height, so the floating buttons (the menu, the
 * chat, Create order) ride just above it instead of covering it. A ref for
 * the bar, so a bar that comes and goes with a step is counted while shown.
 */
export function useDock<T extends HTMLElement>() {
  return useCallback((el: T | null) => {
    if (!el) return;
    const measure = () => {
      docked.set(el, el.offsetHeight);
      publish();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      docked.delete(el);
      publish();
    };
  }, []);
}
