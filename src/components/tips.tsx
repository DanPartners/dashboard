"use client";

import { useEffect, useRef } from "react";

/** How far a tip stands from what it is about, and from the edge of the screen. */
const GAP = 8;
/** How long a reason stays after a press, where there is no pointer to leave and no focus to move. */
const READ_MS = 4000;

/**
 * The dashboard's one tip (DAN-302): a line beside a button, in the browser's
 * top layer, so that no card cuts it off and a dialog does not cover it. It
 * is only for the eye: a screen reader has the same words from the button
 * itself (`aria-description`).
 *
 * `data-why`: why a button cannot be pressed now. Shown under a mouse, on a
 * keyboard's focus, and at once when it is pressed all the same, by a finger
 * too.
 */
export function Tips() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tip = ref.current;
    if (!tip || typeof tip.showPopover !== "function") return;
    let on: HTMLElement | null = null;
    let timer = 0;

    const place = () => {
      if (!on) return;
      const at = on.getBoundingClientRect();
      const width = tip.offsetWidth;
      const height = tip.offsetHeight;
      const left = Math.min(Math.max(GAP, at.left + at.width / 2 - width / 2), Math.max(GAP, document.documentElement.clientWidth - width - GAP));
      const above = at.top - height - GAP;
      const over = above >= GAP;
      tip.dataset.side = over ? "top" : "bottom";
      tip.style.left = `${Math.round(left)}px`;
      tip.style.top = `${Math.round(over ? above : at.bottom + GAP)}px`;
    };
    const hide = () => {
      window.clearTimeout(timer);
      if (!on) return;
      on = null;
      if (tip.matches(":popover-open")) tip.hidePopover();
    };
    const show = (target: HTMLElement, words: string, forMs = 0) => {
      window.clearTimeout(timer);
      on = target;
      tip.textContent = words;
      if (!tip.matches(":popover-open")) tip.showPopover();
      place();
      if (forMs) timer = window.setTimeout(hide, forMs);
    };
    const reasonOf = (event: Event) => (event.target instanceof Element ? event.target.closest<HTMLElement>("[data-why]") : null);

    const over = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const target = reasonOf(event);
      if (target) show(target, target.dataset.why ?? "");
      else if (on) hide();
    };
    const focused = (event: FocusEvent) => {
      const target = reasonOf(event);
      if (target?.matches(":focus-visible")) show(target, target.dataset.why ?? "");
    };
    const left = (event: FocusEvent) => {
      if (on && event.target === on) hide();
    };
    const pressed = (event: MouseEvent) => {
      const target = reasonOf(event);
      if (target) show(target, target.dataset.why ?? "", READ_MS);
    };
    const down = (event: PointerEvent) => {
      if (on && reasonOf(event) !== on) hide();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    // Its button may be gone, or may have become one that can be pressed.
    const watch = new MutationObserver(() => {
      if (!on) return;
      if (!on.isConnected || !on.dataset.why) hide();
    });

    document.addEventListener("pointerover", over, true);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("focusin", focused, true);
    document.addEventListener("focusout", left, true);
    document.addEventListener("click", pressed, true);
    document.addEventListener("keydown", key, true);
    document.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-why"] });
    return () => {
      hide();
      watch.disconnect();
      document.removeEventListener("pointerover", over, true);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("focusin", focused, true);
      document.removeEventListener("focusout", left, true);
      document.removeEventListener("click", pressed, true);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, []);
  return <div ref={ref} popover="manual" aria-hidden className="tip no-print" data-testid="tip" />;
}
