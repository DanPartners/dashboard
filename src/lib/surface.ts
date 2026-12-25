"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

/*
 * Where a dialog, a menu or a panel opens from, and what it closes back to
 * (DAN-302): the button that was pressed for it. The CSS that moves it is in
 * globals.css (`dialog.sheet`, `.grows`, `.leaving`).
 */

/** The last thing pressed, by a finger, a mouse or a key, and where it stood: some buttons are gone once their panel is open. */
let last: { on: HTMLElement; box: DOMRect; at: number } | null = null;
/** A press this long ago is not what opens a panel now. */
const RECENT_MS = 1000;

if (typeof window !== "undefined") {
  window.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const on = event.target.closest<HTMLElement>("a, button, summary, label, [role=button]");
      // An Enter in a field presses the form's button: the press is where the person sees it either way.
      if (on) last = { on, box: on.getBoundingClientRect(), at: event.timeStamp };
    },
    true,
  );
}

export type Opener = { on: HTMLElement; box: DOMRect };

/** What was pressed for the panel that opens now, or null: a panel nobody pressed for opens from its own middle. */
export function openerNow(): Opener | null {
  if (last && performance.now() - last.at < RECENT_MS) return { on: last.on, box: last.on.isConnected ? last.on.getBoundingClientRect() : last.box };
  // Opened once the cloud had answered: a keyboard and most browsers have kept the focus on the button.
  const held = document.activeElement;
  if (held instanceof HTMLElement && held !== document.body) return { on: held, box: held.getBoundingClientRect() };
  return null;
}

/**
 * Tells `surface` where it grows from: the middle of its button, in its own
 * pixels. Called before the surface is painted, so its first frame is already
 * right. Read from its layout and not from its box, which its own opening has
 * already made smaller.
 */
export function growFrom(surface: HTMLElement, from: DOMRect | null, at: { left: number; top: number } = { left: surface.offsetLeft, top: surface.offsetTop }) {
  if (!from || from.width === 0) surface.style.removeProperty("--from");
  else surface.style.setProperty("--from", `${Math.round(from.left + from.width / 2 - at.left)}px ${Math.round(from.top + from.height / 2 - at.top)}px`);
}

/**
 * Shows a surface that React has just taken away as it closes back to its
 * button. What moves is a picture of it: it takes no press, no focus, and no
 * screen reader or test finds it. Called while the surface is still on the
 * page; the picture goes up only if it does leave.
 */
export function leaveBehind(surface: HTMLElement, { shade = false }: { shade?: boolean } = {}) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const picture = document.createElement("div");
  picture.className = `${surface.className} leaving`;
  picture.setAttribute("aria-hidden", "true");
  picture.inert = true;
  picture.style.cssText = surface.style.cssText;
  Object.assign(picture.style, { left: `${surface.offsetLeft}px`, top: `${surface.offsetTop}px`, width: `${surface.offsetWidth}px`, height: `${surface.offsetHeight}px` });
  // Shut while it is still opening, it turns round where it is.
  const now = getComputedStyle(surface);
  picture.style.opacity = now.opacity;
  if (now.transform !== "none") picture.style.transform = now.transform;
  picture.append(...surface.cloneNode(true).childNodes);
  for (const node of picture.querySelectorAll("[id], [name], [data-testid]")) for (const name of ["id", "name", "data-testid"]) node.removeAttribute(name);
  // What was typed is not in the copy.
  const typed = surface.querySelectorAll<HTMLSelectElement | HTMLTextAreaElement>("select, textarea");
  picture.querySelectorAll<HTMLSelectElement | HTMLTextAreaElement>("select, textarea").forEach((field, index) => (field.value = typed[index]?.value ?? ""));
  const scrolled = surface.scrollTop;
  const dark = shade ? getComputedStyle(surface, "::backdrop").backgroundColor : "";
  queueMicrotask(() => {
    if (surface.isConnected) return;
    const shadow = shade ? document.createElement("div") : null;
    if (shadow) {
      shadow.className = "leaving-shade no-print";
      shadow.style.background = dark;
      document.body.append(shadow);
    }
    document.body.append(picture);
    picture.scrollTop = scrolled;
    const done = () => {
      picture.remove();
      shadow?.remove();
    };
    picture.addEventListener("animationend", (event) => event.target === picture && done());
    // A page behind another tab plays nothing: it does not stay for ever.
    window.setTimeout(done, 600);
  });
}

/**
 * A panel that is not a dialog of the browser's: it takes the focus as it
 * opens, gives it back to its button as it closes, and closes back to it.
 * `ref` is the panel, which has the class `grows` and a tabIndex of -1. Used
 * by the component that draws the panel, so that it goes when the panel goes.
 * `back` finds the button to go back to, where the one pressed is gone or is
 * not it.
 */
export function useSurface(ref: RefObject<HTMLElement | null>, back?: () => HTMLElement | null) {
  const backTo = useRef(back);
  useLayoutEffect(() => {
    backTo.current = back;
  });
  useLayoutEffect(() => {
    const surface = ref.current;
    if (!surface) return;
    const opener = openerNow();
    // One that has been placed beside something already knows where it grows from.
    if (opener && !surface.style.getPropertyValue("--from")) growFrom(surface, opener.box);
    const frame = requestAnimationFrame(() => {
      if (!surface.contains(document.activeElement)) surface.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      leaveBehind(surface);
      if (!surface.contains(document.activeElement)) return;
      // Its button may only come back with this very change.
      requestAnimationFrame(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        const button = backTo.current?.() ?? opener?.on;
        if (button?.isConnected) button.focus({ preventScroll: true });
      });
    };
  }, [ref]);
}
