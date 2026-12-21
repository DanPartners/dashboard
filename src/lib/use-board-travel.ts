"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/**
 * How tickets move on a board (RK, 30 Nov 2026, DAN-57), after the website's
 * hero demo, at its pace since DAN-113 (the wiki's UI and motion standard).
 * Nothing pops:
 *
 * - A ticket that changes column is one object on one trip of about 0.9s:
 *   lifted a little off the board with a warm shadow, set down again before
 *   it lands. The tickets it leaves close up and the ones it joins make room
 *   over 0.5s, so its space is open before it arrives.
 * - A new order opens its space first (0.5s) and then is simply there,
 *   dropping the last few pixels as it fades in.
 * - A ticket that leaves for a column not on show moves off that way as its
 *   neighbours close the gap.
 * - A column shown for the first time (the page opening, a column picked on a
 *   phone) brings its tickets in reading order, a short step apart.
 *
 * Works on what is drawn, not on the orders: every element marked
 * `data-travel="<id>"` inside `root` is followed from one render to the next
 * (its place before, its place now), so the board's own code stays a plain
 * list. `root` must be positioned; the boxes between it and a ticket may be too
 * (`placeOn`). Sections marked `data-column` say which tickets are newly on show.
 * With reduced motion nothing travels: every change is simply there.
 */
const TRAVEL = "cubic-bezier(0.45, 0, 0.1, 1)";
const ARRIVE = "cubic-bezier(0.25, 0.8, 0.25, 1)";
/** A space opening or closing in a column, as the demo's Collapse. */
const OPEN = "cubic-bezier(0.45, 0, 0.2, 1)";
const OPEN_MS = 500;
/** A new order shows once its space is mostly open: 0.36s in, over 0.18s. */
const ARRIVAL_MS = 540;
const ARRIVAL_SHOWS = 0.36 / 0.54;
const LEAVE_MS = 320;
const STEP_MS = 50;
const MAX_STAGGER_MS = 300;
/** The lift while a ticket is carried: the demo's, warm, gone before it lands. */
const LIFT = "drop-shadow(0 14px 18px rgb(74 52 28 / 0.22))";

type Seen = { x: number; y: number; width: number; height: number; column: string | null; clone: HTMLElement };

function reduced(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** How long a trip to another column takes: the next column 0.75s, across the board up to the demo's 0.9s. */
export function travelMs(distance: number): number {
  const far = Math.min(Math.max(distance, 0), 900) / 900;
  return Math.round(750 + far * 150);
}

/**
 * Where a ticket is laid out on the board, whatever is moving it at this
 * moment: offsets ignore every running animation. Added up through every
 * positioned box between the two, so it does not matter which of them is the
 * ticket's offset parent. A column is one since DAN-175, and a place measured
 * inside its column says nothing of a move to the next column (DAN-181).
 */
export function placeOn(board: HTMLElement, el: HTMLElement): { x: number; y: number } {
  let x = el.offsetLeft;
  let y = el.offsetTop;
  for (let box = el.offsetParent as HTMLElement | null; box && box !== board && board.contains(box); box = box.offsetParent as HTMLElement | null) {
    x += box.offsetLeft + box.clientLeft;
    y += box.offsetTop + box.clientTop;
  }
  return { x, y };
}

/** A copy of a ticket, to fade out where it stood or to follow a pointer (DAN-186): no ids, no test hooks, not for assistive tech. */
export function ghostOf(clone: HTMLElement): HTMLElement {
  for (const node of [clone, ...Array.from(clone.querySelectorAll<HTMLElement>("*"))]) {
    for (const name of node.getAttributeNames()) {
      if (name === "id" || name.startsWith("data-") || name === "aria-live" || name === "role") node.removeAttribute(name);
    }
    // A copy made while the page was changing would carry the ticket's name for that change (DAN-179): one name, one thing.
    node.style.removeProperty("view-transition-name");
    node.style.removeProperty("view-transition-class");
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
    const laidOut = (el: HTMLElement) => placeOn(board, el);
    // Where it is drawn right now, in the same terms: by its centre, so a lift (a slight scale) does not shift it.
    const drawn = (el: HTMLElement) => {
      const rect = el.getBoundingClientRect();
      const left = rect.left + rect.width / 2 - el.offsetWidth / 2;
      const top = rect.top + rect.height / 2 - el.offsetHeight / 2;
      return { x: left - origin.left - board.clientLeft + board.scrollLeft, y: top - origin.top - board.clientTop + board.scrollTop };
    };

    const shownColumns = new Set<string>();
    for (const section of board.querySelectorAll<HTMLElement>("[data-column]")) {
      // A column put away as a slim strip is on the page, but its tickets are not on show (DAN-175).
      if (section.offsetParent !== null && section.dataset.shown !== "false") shownColumns.add(section.dataset.column ?? "");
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
        // Still in its column and not mid-trip, a step sideways is the column itself moving (Completed put away or
        // brought back, the window resized): the columns ease that themselves, and the ticket goes with its column.
        const dx = !visual && before?.column === column ? 0 : from.x - at.x;
        const dy = from.y - at.y;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        // Crossing to another column, it passes over the tickets on its way.
        const crossing = Math.abs(dx) > 24;
        if (crossing) el.style.zIndex = "2";
        let trip: Animation;
        if (crossing) {
          // Lifted off the board while it is carried, and set down again before it lands.
          const resting = getComputedStyle(el).filter;
          const base = resting === "none" ? "drop-shadow(0 0 0 rgb(0 0 0 / 0))" : resting;
          const lift = el.animate(
            [
              { scale: "1", filter: base },
              { scale: "1.03", filter: `${base} ${LIFT}`, offset: 0.35 },
              { scale: "1", filter: base, offset: 0.9 },
              { scale: "1", filter: base },
            ],
            { duration: travelMs(Math.hypot(dx, dy)), easing: "ease-in-out" },
          );
          lift.id = "dan-travel";
          trip = el.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], { duration: travelMs(Math.hypot(dx, dy)), easing: TRAVEL });
        } else {
          // Making room, or closing up: the space opens or closes over half a second.
          trip = el.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], { duration: OPEN_MS, easing: OPEN });
        }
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
        // A new order: its space opens as the others make room, then it is there, whole, from just above.
        el.style.zIndex = "2";
        const drop = el.animate(
          [
            { opacity: 0, transform: "translateY(-8px)" },
            { opacity: 0, transform: "translateY(-8px)", offset: ARRIVAL_SHOWS },
            { opacity: 1, transform: "translateY(0)" },
          ],
          { duration: ARRIVAL_MS, easing: ARRIVE },
        );
        const settle = () => {
          el.style.zIndex = "";
        };
        drop.onfinish = settle;
        drop.oncancel = settle;
      }
    }

    // Gone from a column still on show (to one that is not, or off the board):
    // it moves off sideways, the way the columns run, as the gap closes.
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
            { opacity: 1, transform: "translateX(0)" },
            { opacity: 1, transform: "translateX(12px)", offset: 0.4 },
            { opacity: 0, transform: "translateX(32px)" },
          ],
          { duration: LEAVE_MS, easing: TRAVEL, fill: "forwards" },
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
  // window resized, a ticket opening a panel, the columns easing wider as
  // Completed is put away): keep each ticket's place up to date, so the next
  // change starts from where it really is, not from a stale place that would
  // make everything drift.
  const watched = useRef<{ observer: ResizeObserver; columns: WeakSet<Element> } | null>(null);
  useEffect(() => {
    const board = root.current;
    if (!board || typeof ResizeObserver === "undefined") return;
    const refresh = () => {
      for (const el of board.querySelectorAll<HTMLElement>("[data-travel]")) {
        const before = el.dataset.travel ? seen.current.get(el.dataset.travel) : undefined;
        if (!before || el.offsetParent === null) continue;
        Object.assign(before, placeOn(board, el));
        before.width = el.offsetWidth;
        before.height = el.offsetHeight;
      }
    };
    const observer = new ResizeObserver(refresh);
    observer.observe(board);
    watched.current = { observer, columns: new WeakSet() };
    void document.fonts?.ready.then(refresh);
    return () => {
      observer.disconnect();
      watched.current = null;
    };
  }, [root]);
  // A column changing width moves its tickets, and the ones in the columns after it: watch every column the board has now.
  useEffect(() => {
    const board = root.current;
    const watching = watched.current;
    if (!board || !watching) return;
    for (const section of board.querySelectorAll<HTMLElement>("[data-column]")) {
      if (watching.columns.has(section)) continue;
      watching.columns.add(section);
      watching.observer.observe(section);
    }
  });
}
