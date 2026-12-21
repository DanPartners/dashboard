"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { columnAt, pressBecomes, HOLD_MS, type PressInput } from "./board-drag";
import { ghostOf } from "./use-board-travel";

/** The lift under a carried ticket: the board's own, as when a ticket travels. */
const LIFT = "drop-shadow(0 14px 18px rgb(74 52 28 / 0.22))";
/** What a press on a ticket never carries it from: its buttons and links stay buttons and links. */
const CONTROLS = "a, button, input, select, textarea, label";

export type TicketDrag = {
  /** The order being carried, by its id. */
  carried: string | null;
  /** The column it would go to if let go now: only one it may move to. */
  over: string | null;
};

type Press = {
  pointer: number;
  input: PressInput;
  x: number;
  y: number;
  at: number;
  card: HTMLElement;
  order: string;
  /** Where on the ticket it was picked up. */
  gripX: number;
  gripY: number;
  state: "waiting" | "carrying" | "dropped";
  ghost: HTMLElement | null;
  hold: number | null;
};

/**
 * Carrying a ticket to another column of the board (RK, 21 Dec 2026,
 * DAN-186). Works on what is drawn, as the board's travel does: a press on
 * any element marked `data-travel="<order id>"` inside `root` that is not on
 * one of its buttons or links. A mouse carries it once pulled a few pixels;
 * a finger after a press and hold, so a swipe still scrolls (`pressBecomes`).
 *
 * Carried, a copy of the ticket follows the pointer and the ticket itself
 * stays where it is: nothing has moved yet. The column under the pointer is
 * `over` when `allows` says the order may go there. Let go, `onDrop` is told
 * the order and the column under it (any column, or none); the board asks
 * before anything moves. Escape, or the browser taking the touch back, drops
 * nothing. The click that would follow a carry is swallowed, so letting go
 * never opens the order.
 */
export function useTicketDrag(
  root: RefObject<HTMLElement | null>,
  options: { enabled: boolean; allows: (order: string, column: string) => boolean; onDrop: (order: string, column: string | null) => void },
): TicketDrag {
  const [drag, setDrag] = useState<TicketDrag>({ carried: null, over: null });
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const { enabled } = options;

  useEffect(() => {
    const board = root.current;
    if (!enabled || !board) return;
    let press: Press | null = null;
    let swallow = false;

    const columnUnder = (x: number): string | null => {
      const columns = Array.from(board.querySelectorAll<HTMLElement>("section[data-column]"))
        .filter((section) => section.offsetParent !== null)
        .map((section) => {
          const rect = section.getBoundingClientRect();
          return { id: section.dataset.column ?? "", left: rect.left, right: rect.right };
        });
      return columnAt(columns, x);
    };
    const place = (now: Press, x: number, y: number) => {
      if (now.ghost) now.ghost.style.transform = `translate(${x - now.gripX}px, ${y - now.gripY}px) rotate(1.5deg) scale(1.02)`;
    };
    const lookUnder = (now: Press, x: number) => {
      const column = columnUnder(x);
      const over = column && latest.current.allows(now.order, column) ? column : null;
      setDrag((before) => (before.carried === now.order && before.over === over ? before : { carried: now.order, over }));
    };

    const begin = (now: Press, x: number, y: number) => {
      const rect = now.card.getBoundingClientRect();
      now.gripX = now.x - rect.left;
      now.gripY = now.y - rect.top;
      const ghost = ghostOf(now.card.cloneNode(true) as HTMLElement);
      ghost.dataset.testid = "drag-ghost";
      Object.assign(ghost.style, {
        position: "fixed",
        left: "0",
        top: "0",
        width: `${rect.width}px`,
        margin: "0",
        zIndex: "60",
        pointerEvents: "none",
        filter: LIFT,
        transformOrigin: `${now.gripX}px ${now.gripY}px`,
        willChange: "transform",
      });
      document.body.appendChild(ghost);
      now.ghost = ghost;
      now.state = "carrying";
      // Nothing on the page is picked out while a ticket is carried.
      document.documentElement.dataset.ticketDrag = "true";
      window.getSelection()?.removeAllRanges();
      place(now, x, y);
      lookUnder(now, x);
    };

    const end = () => {
      if (!press) return;
      if (press.hold !== null) window.clearTimeout(press.hold);
      press.ghost?.remove();
      delete document.documentElement.dataset.ticketDrag;
      press = null;
      setDrag((before) => (before.carried === null && before.over === null ? before : { carried: null, over: null }));
    };

    const down = (event: PointerEvent) => {
      if (press || !event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
      const target = event.target as HTMLElement | null;
      const card = target?.closest<HTMLElement>("[data-travel]");
      if (!card || !board.contains(card) || target?.closest(CONTROLS)) return;
      const order = card.dataset.travel;
      if (!order) return;
      const input: PressInput = event.pointerType === "touch" ? "touch" : event.pointerType === "pen" ? "pen" : "mouse";
      const now: Press = { pointer: event.pointerId, input, x: event.clientX, y: event.clientY, at: performance.now(), card, order, gripX: 0, gripY: 0, state: "waiting", ghost: null, hold: null };
      press = now;
      // A finger that rests on the ticket picks it up, without having to move first.
      if (input === "touch") {
        now.hold = window.setTimeout(() => {
          now.hold = null;
          if (press === now && now.state === "waiting") begin(now, now.x, now.y);
        }, HOLD_MS);
      }
    };

    const move = (event: PointerEvent) => {
      const now = press;
      if (!now || event.pointerId !== now.pointer) return;
      if (now.state === "waiting") {
        const became = pressBecomes(now.input, Math.hypot(event.clientX - now.x, event.clientY - now.y), performance.now() - now.at);
        if (became === "scroll") end();
        else if (became === "drag") begin(now, event.clientX, event.clientY);
        return;
      }
      if (now.state !== "carrying") return;
      place(now, event.clientX, event.clientY);
      lookUnder(now, event.clientX);
    };

    const up = (event: PointerEvent) => {
      const now = press;
      if (!now || event.pointerId !== now.pointer) return;
      const carried = now.state === "carrying";
      // Carried, or dropped on the way with Escape: the click that follows is not a tap on the ticket.
      if (now.state !== "waiting") {
        swallow = true;
        window.setTimeout(() => {
          swallow = false;
        }, 80);
      }
      const column = carried ? columnUnder(event.clientX) : null;
      end();
      if (carried) latest.current.onDrop(now.order, column);
    };

    const cancel = (event: PointerEvent) => {
      if (press && event.pointerId === press.pointer) end();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || press?.state !== "carrying") return;
      // Put down where it was: the button or finger is still down, so the press lives on until it lifts.
      press.ghost?.remove();
      press.ghost = null;
      press.state = "dropped";
      delete document.documentElement.dataset.ticketDrag;
      setDrag({ carried: null, over: null });
    };
    const click = (event: MouseEvent) => {
      if (!swallow) return;
      swallow = false;
      event.preventDefault();
      event.stopPropagation();
    };
    // A carried ticket is not the page scrolling, the browser's own drag, or a long press's menu.
    const touchMove = (event: TouchEvent) => {
      if (press?.state === "carrying" && event.cancelable) event.preventDefault();
    };
    const native = (event: Event) => {
      if (press) event.preventDefault();
    };

    board.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key);
    window.addEventListener("click", click, true);
    window.addEventListener("touchmove", touchMove, { passive: false });
    window.addEventListener("dragstart", native);
    window.addEventListener("contextmenu", native);
    return () => {
      end();
      board.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key);
      window.removeEventListener("click", click, true);
      window.removeEventListener("touchmove", touchMove);
      window.removeEventListener("dragstart", native);
      window.removeEventListener("contextmenu", native);
    };
  }, [root, enabled]);

  return drag;
}
