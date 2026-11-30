"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/**
 * How tickets move on a board (RK, 30 Nov 2026, DAN-57), after the website's
 * hero demo. Nothing pops:
 *
 * - A ticket that changes column is one object on one trip: it travels from
 *   where it was to where it lands, while the tickets it leaves close up and
 *   the ones it joins make room, all in one motion.
 * - A new order drops in from just above as the tickets below move down.
 * - A ticket that leaves fades where it was as its neighbours close the gap.
 * - A column shown for the first time (the page opening, a column picked on a
 *   phone) brings its tickets in reading order, a short step apart.
 *
 * Works on what is drawn, not on the orders: every element marked
 * `data-travel="<id>"` inside `root` is followed from one render to the next
 * (its place before, its place now), so the board's own code stays a plain
 * list. `root` must be positioned (the tickets' offset parent). Sections marked `data-column` say which tickets are newly on show.
 * With reduced motion nothing travels: every change is simply there.
 */
const TRAVEL = "cubic-bezier(0.45, 0, 0.1, 1)";
const ARRIVE = "cubic-bezier(0.25, 0.8, 0.25, 1)";
const STEP_MS = 50;
const MAX_STAGGER_MS = 300;

type Seen = { x: number; y: number; width: number; height: number; column: string | null; clone: HTMLElement };

function reduced(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** How long a trip takes: a nudge is quick, a trip across the board a little longer. */
export function travelMs(distance: number): number {
  const far = Math.min(Math.max(distance, 0), 600) / 600;
  return Math.round(220 + far * 130);
}

/** A copy of a ticket to fade out where it stood: no ids, no test hooks, not for assistive tech. */
function ghostOf(clone: HTMLElement): HTMLElement {
  for (const node of [clone, ...Array.from(clone.querySelectorAll<HTMLElement>("*"))]) {
    for (const name of node.getAttributeNames()) {
      if (name === "id" || name.startsWith("data-") || name === "aria-live" || name === "role") node.removeAttribute(name);
    }
  }
  clone.setAttribute("aria-hidden", "true");
  clone.inert = true;
  return clone;
}

export function useBoardTravel(root: RefObject<HTMLElement | null>): void {
  const seen = useRef<Map<string, Seen>>(new Map());
  const columns = useRef<Set<string>>(new Set());
  const first = useRef(true);

  // After every render: the board is small, and measuring it is cheap.
  useLayoutEffect(() => {
    const board = root.current;
    if (!board) return;
    const still = reduced();
    const origin = board.getBoundingClientRect();
    // Where the ticket is laid out, whatever is moving it at this moment: the
    // board is its offset parent, so these ignore every running animation.
    const laidOut = (el: HTMLElement) => ({ x: el.offsetLeft, y: el.offsetTop });
    // Where it is drawn right now, in the same terms.
    const drawn = (el: HTMLElement) => {
      const rect = el.getBoundingClientRect();
      return { x: rect.left - origin.left - board.clientLeft + board.scrollLeft, y: rect.top - origin.top - board.clientTop + board.scrollTop };
    };

    const shownColumns = new Set<string>();
    for (const section of board.querySelectorAll<HTMLElement>("[data-column]")) {
      if (section.offsetParent !== null) shownColumns.add(section.dataset.column ?? "");
    }

    const now = new Map<string, Seen>();
    let entering = 0;
    for (const el of board.querySelectorAll<HTMLElement>("[data-travel]")) {
      const id = el.dataset.travel;
      if (!id || el.offsetParent === null) continue;
      const column = el.closest<HTMLElement>("[data-column]")?.dataset.column ?? null;

      const at = laidOut(el);
      const before = seen.current.get(id);
      now.set(id, { ...at, width: el.offsetWidth, height: el.offsetHeight, column, clone: el.cloneNode(true) as HTMLElement });
      if (still) continue;

      // Mid-trip already: carry on from where it is now, not from where it began.
      const running = el.getAnimations().filter((animation) => animation.id === "dan-travel");
      const visual = running.length ? drawn(el) : null;
      for (const animation of running) animation.cancel();

      const from = visual ?? (before ? { x: before.x, y: before.y } : null);
      if (from) {
        const dx = from.x - at.x;
        const dy = from.y - at.y;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        // Crossing to another column, it passes over the tickets on its way.
        const crossing = Math.abs(dx) > 24;
        if (crossing) el.style.zIndex = "2";
        const frames: Keyframe[] = [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }];
        if (crossing) {
          // Lifted off the board while it is carried, and set down again by the time it lands.
          const resting = getComputedStyle(el).filter;
          const base = resting === "none" ? "drop-shadow(0 0 0 rgb(0 0 0 / 0))" : resting;
          frames[0].filter = base;
          frames[1].filter = base;
          frames.splice(1, 0, { filter: `${base} drop-shadow(0 10px 18px rgb(0 0 0 / 0.16))`, offset: 0.45 });
        }
        const trip = el.animate(frames, {
          duration: travelMs(Math.hypot(dx, dy)),
          easing: TRAVEL,
        });
        trip.id = "dan-travel";
        const settle = () => {
          if (crossing) el.style.zIndex = "";
        };
        trip.onfinish = settle;
        trip.oncancel = settle;
      } else if (first.current || seen.current.size === 0 || (column !== null && !columns.current.has(column))) {
        // A column newly on show: its tickets rise in, in reading order.
        const delay = Math.min(entering++ * STEP_MS, MAX_STAGGER_MS);
        el.animate(
          [
            { opacity: 0, transform: "translateY(8px)" },
            { opacity: 1, transform: "translateY(0)" },
          ],
          { duration: 220, delay, easing: ARRIVE, fill: "backwards" },
        );
      } else {
        // A new order: whole, from just above and over the others, as they make room.
        el.style.zIndex = "2";
        const drop = el.animate(
          [
            { opacity: 0, transform: "translateY(-14px)" },
            { opacity: 1, transform: "translateY(-8px)", offset: 0.35 },
            { opacity: 1, transform: "translateY(0)" },
          ],
          { duration: 280, easing: ARRIVE },
        );
        const settle = () => {
          el.style.zIndex = "";
        };
        drop.onfinish = settle;
        drop.oncancel = settle;
      }
    }

    // Gone from a column still on show: fade where it stood, as the gap closes.
    if (!still && !first.current) {
      for (const [id, before] of seen.current) {
        if (now.has(id) || before.column === null || !shownColumns.has(before.column)) continue;
        const ghost = ghostOf(before.clone);
        Object.assign(ghost.style, {
          position: "absolute",
          left: `${before.x}px`,
          top: `${before.y}px`,
          width: `${before.width}px`,
          height: `${before.height}px`,
          margin: "0",
          pointerEvents: "none",
          zIndex: "1",
        });
        board.appendChild(ghost);
        const leave = ghost.animate(
          [
            { opacity: 1, transform: "translateY(0)" },
            { opacity: 0, transform: "translateY(-6px)" },
          ],
          { duration: 180, easing: "ease-out", fill: "forwards" },
        );
        const remove = () => ghost.remove();
        leave.onfinish = remove;
        leave.oncancel = remove;
      }
    }

    seen.current = now;
    columns.current = shownColumns;
    first.current = false;
  });

  // The board can shift with no render of its own (the fonts arriving, the
  // window resized, a ticket opening a panel): keep each ticket's place up to
  // date, so the next change starts from where it really is, not from a stale
  // place that would make everything drift.
  useEffect(() => {
    const board = root.current;
    if (!board || typeof ResizeObserver === "undefined") return;
    const refresh = () => {
      for (const el of board.querySelectorAll<HTMLElement>("[data-travel]")) {
        const before = el.dataset.travel ? seen.current.get(el.dataset.travel) : undefined;
        if (!before || el.offsetParent === null) continue;
        before.x = el.offsetLeft;
        before.y = el.offsetTop;
        before.width = el.offsetWidth;
        before.height = el.offsetHeight;
      }
    };
    const observer = new ResizeObserver(refresh);
    observer.observe(board);
    void document.fonts?.ready.then(refresh);
    return () => observer.disconnect();
  }, [root]);
}
