"use client";

import { useSyncExternalStore } from "react";

/** From a tablet up: the width Dan's side menu appears at. */
const TABLET = "(min-width: 48rem)";

/**
 * Whether the screen is as wide as a tablet or more. For a page that is laid
 * out differently there, not merely styled differently: new order is one
 * till screen on a tablet and two pages on a phone (DAN-82). It follows the
 * window, so turning a tablet or resizing a browser changes it.
 */
export function useWide(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia(TABLET);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    () => window.matchMedia(TABLET).matches,
    () => false,
  );
}
