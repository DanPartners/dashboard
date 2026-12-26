import { useEffect, useRef, useState, type MouseEvent } from "react";

/**
 * A tap counts only on what has stood still (DAN-211, text 62). A new order
 * pushes the tickets down, and a ticket that leaves lets the next one slide
 * up: a finger that was on its way then lands on another order. So a ticket
 * takes a tap only when it has been in its place for half a second and did
 * not move while the finger was down. Its place is measured on the page, not
 * on the screen, so scrolling does not count as moving.
 */

/** How long a ticket must have stood in its place before a tap on it counts. */
export const STILL_MS = 500;

/** How often the places are looked at. A tap also looks itself, so nothing slips through between two looks. */
const LOOK_MS = 100;

/** Further than this, in CSS px, is a move. */
const SLACK = 2;

type Place = { x: number; y: number };

export type Still = {
  /** Starts watching a ticket; the function it returns stops. A ticket that has just come has just moved. */
  watch(el: Element): () => void;
  /** Looks at every watched ticket's place, and marks the ones that moved less than half a second ago (`data-unsettled`), so their buttons look pale. */
  look(): void;
  /** The finger came down on this ticket. */
  pressed(el: Element): void;
  /** Whether a tap on this ticket counts now: still for half a second, and not moved since the finger came down. */
  counts(el: Element): boolean;
};

const moved = (a: Place, b: Place) => Math.abs(a.x - b.x) > SLACK || Math.abs(a.y - b.y) > SLACK;

/** Where an element is on its page: its place on the screen, with the scrolling of everything around it taken out. The page's own is the html element's, the last of its parents. */
export function placeOnPage(el: Element): Place {
  const rect = el.getBoundingClientRect();
  let x = rect.left;
  let y = rect.top;
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    x += parent.scrollLeft;
    y += parent.scrollTop;
  }
  return { x, y };
}

export function createStill(place: (el: Element) => Place = placeOnPage, now: () => number = Date.now, ms: number = STILL_MS): Still {
  const seen = new Map<Element, { place: Place; at: number }>();
  const down = new Map<Element, Place>();
  /** Notes a move, if there was one since the last look. */
  const see = (el: Element): { place: Place; at: number } | null => {
    const last = seen.get(el);
    if (!last) return null;
    const here = place(el);
    if (!moved(here, last.place)) return last;
    const next = { place: here, at: now() };
    seen.set(el, next);
    return next;
  };
  const mark = (el: Element, at: number) => {
    if (now() - at < ms) el.setAttribute("data-unsettled", "true");
    else el.removeAttribute("data-unsettled");
  };
  return {
    watch(el) {
      seen.set(el, { place: place(el), at: now() });
      mark(el, now());
      return () => {
        seen.delete(el);
        down.delete(el);
      };
    },
    look() {
      for (const el of [...seen.keys()]) {
        const last = see(el);
        if (last) mark(el, last.at);
      }
    },
    pressed(el) {
      const last = see(el);
      if (last) down.set(el, last.place);
    },
    counts(el) {
      const last = see(el);
      // Not watched: nothing is known against it.
      if (!last) return true;
      mark(el, last.at);
      const from = down.get(el);
      down.delete(el);
      if (now() - last.at < ms) return false;
      return !from || !moved(from, last.place);
    },
  };
}

/** One for a board: its tickets are looked at ten times a second while the board is shown. */
export function useStill(): Still {
  const [still] = useState(() => createStill());
  useEffect(() => {
    const timer = window.setInterval(() => still.look(), LOOK_MS);
    return () => window.clearInterval(timer);
  }, [still]);
  return still;
}

/**
 * What a ticket or a row puts on its outermost element. A tap on it that does not count is stopped before it
 * reaches a button, a link or the ticket itself; a press with the keyboard (a click without a pointer) always counts.
 */
export function useStillRow<T extends HTMLElement>(still: Still | undefined) {
  const root = useRef<T | null>(null);
  useEffect(() => (still && root.current ? still.watch(root.current) : undefined), [still]);
  return {
    ref: root,
    onPointerDownCapture: () => {
      if (still && root.current) still.pressed(root.current);
    },
    onClickCapture: (event: MouseEvent) => {
      if (!still || !root.current || event.detail === 0) return;
      if (still.counts(root.current)) return;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
