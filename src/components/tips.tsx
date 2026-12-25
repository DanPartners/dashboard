"use client";

import { useEffect, useRef } from "react";

/** How far a tip stands from what it is about, and from the edge of the screen. */
const GAP = 8;
/** How long a pointer rests on a button before its first tip comes: one that only crosses it shows nothing. */
const REST_MS = 500;
/** After a tip has gone, for how long the next button's comes at once. */
const NEXT_MS = 300;
/** How long a reason stays after a press, where there is no pointer to leave and no focus to move. */
const READ_MS = 4000;

/**
 * The dashboard's one tip (DAN-302): a line beside a button, in the browser's
 * top layer, so that no card cuts it off and a dialog does not cover it. It
 * is only for the eye: a screen reader has the same words from the button
 * itself (its name, or `aria-description`).
 *
 * `data-tip`: what a button with only an icon does. A mouse that rests on it
 * for half a second shows it, and then the buttons beside it show theirs at
 * once. A keyboard's focus shows it at once, a finger never does, and a press
 * puts it away. What is inside a `data-tip-words` within the button takes the
 * place of its words, and `data-tip-side="right"` puts it beside a rail.
 *
 * `data-why`: why a button cannot be pressed now. The same, and also at once
 * when it is pressed all the same, by a finger too.
 */
export function Tips() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tip = ref.current;
    if (!tip || typeof tip.showPopover !== "function") return;
    let on: HTMLElement | null = null;
    /** What the pointer is on, waiting or shown. */
    let under: HTMLElement | null = null;
    let timer = 0;
    let hiddenAt = -Infinity;

    const wordsOf = (target: HTMLElement) => target.dataset.why || target.dataset.tip || "";
    const fill = (target: HTMLElement) => {
      const rich = target.dataset.why ? null : target.querySelector("[data-tip-words]");
      if (!rich) {
        tip.textContent = wordsOf(target);
        return;
      }
      tip.replaceChildren(...rich.cloneNode(true).childNodes);
      for (const node of tip.querySelectorAll("[data-testid]")) node.removeAttribute("data-testid");
    };
    const place = () => {
      if (!on) return;
      const at = on.getBoundingClientRect();
      const width = tip.offsetWidth;
      const height = tip.offsetHeight;
      if (on.dataset.tipSide === "right") {
        tip.style.left = `${Math.round(at.right + GAP)}px`;
        tip.style.top = `${Math.round(at.top + at.height / 2 - height / 2)}px`;
        return;
      }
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
      hiddenAt = performance.now();
      if (tip.matches(":popover-open")) tip.hidePopover();
    };
    const show = (target: HTMLElement, forMs = 0) => {
      window.clearTimeout(timer);
      if (!target.isConnected || !wordsOf(target)) return;
      on = target;
      fill(target);
      tip.dataset.side = target.dataset.tipSide ?? "top";
      if (!tip.matches(":popover-open")) tip.showPopover();
      place();
      if (forMs) timer = window.setTimeout(hide, forMs);
    };
    const ownerOf = (event: Event) => (event.target instanceof Element ? event.target.closest<HTMLElement>("[data-why], [data-tip]") : null);

    const over = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const target = ownerOf(event);
      if (target === under) return;
      under = target;
      const next = on !== null || performance.now() - hiddenAt < NEXT_MS;
      if (on !== target) hide();
      window.clearTimeout(timer);
      if (!target) return;
      if (next) show(target);
      else timer = window.setTimeout(() => show(target), REST_MS);
    };
    /** Off the page altogether: nothing is under the pointer. */
    const out = (event: PointerEvent) => {
      if (event.relatedTarget !== null) return;
      under = null;
      hide();
    };
    const focused = (event: FocusEvent) => {
      const target = ownerOf(event);
      if (target?.matches(":focus-visible")) show(target);
    };
    const left = (event: FocusEvent) => {
      if (on && event.target === on) hide();
    };
    const pressed = (event: MouseEvent) => {
      const target = ownerOf(event);
      if (target?.dataset.why) show(target, READ_MS);
      // Pressed, it has done what the tip says: the tip stays away until the pointer comes back.
      else if (target) hide();
    };
    const down = (event: PointerEvent) => {
      if (on && ownerOf(event) !== on) hide();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    // Its button may be gone, or may say something else now.
    const watch = new MutationObserver(() => {
      if (!on) return;
      if (!on.isConnected || !wordsOf(on)) return hide();
      if (on.querySelector("[data-tip-words]") || tip.textContent === wordsOf(on)) return;
      fill(on);
      place();
    });

    document.addEventListener("pointerover", over, true);
    document.addEventListener("pointerout", out, true);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("focusin", focused, true);
    document.addEventListener("focusout", left, true);
    document.addEventListener("click", pressed, true);
    document.addEventListener("keydown", key, true);
    document.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-why", "data-tip"] });
    return () => {
      hide();
      watch.disconnect();
      document.removeEventListener("pointerover", over, true);
      document.removeEventListener("pointerout", out, true);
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
