"use client";

import { useSyncExternalStore } from "react";

/** From a tablet up: the width Dan's side menu appears at. */
const WIDE = "(min-width: 48rem)";
/** A tablet: as wide as one, and worked with a finger alone. A computer, a till with a touch screen among them, has a mouse. */
const TABLET = `${WIDE} and (hover: none) and (pointer: coarse)`;

/** Whether a media query matches now, following the window. False on the server. */
function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/**
 * Whether the screen is as wide as a tablet or more. For a page that is laid
 * out differently there, not merely styled differently: new order is one
 * till screen on a tablet and two pages on a phone (DAN-82). It follows the
 * window, so turning a tablet or resizing a browser changes it.
 */
export function useWide(): boolean {
  return useMedia(WIDE);
}

/**
 * Whether this is a tablet. Four columns of tickets are tight on one, so it
 * starts with the side menu folded and Completed put away, until someone
 * chooses otherwise on that device (DAN-225).
 */
export function useTablet(): boolean {
  return useMedia(TABLET);
}
