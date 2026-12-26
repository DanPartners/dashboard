"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { waitBeforeAsking } from "./ask-again";
import { useShop } from "./shop-context";

/**
 * The one way a page asks the cloud again after its load was lost (DAN-211,
 * text 72), as the board does (DAN-266): at once when the light in the corner
 * is green again, and every three seconds while it is green and the page has
 * nothing yet. One question for each failure, never more than one in three
 * seconds, none while the light is not green.
 *
 * `lost` is the failure the page keeps: a new object for each call that was
 * lost (see `lostCall`), null when the page has its answer or the cloud
 * refused. The page puts `turn` among what its loading effect follows, and
 * gives `again` to its "Try again" button.
 */
export function useAskAgain(lost: object | null): { turn: number; again: () => void } {
  const green = useShop().cloud === "connected";
  const [turn, setTurn] = useState(0);
  const askedAt = useRef(0);
  useEffect(() => {
    // The page's first question went out as it opened.
    askedAt.current = Date.now();
  }, []);
  const again = useCallback(() => {
    askedAt.current = Date.now();
    setTurn((current) => current + 1);
  }, []);
  useEffect(() => {
    if (!lost || !green) return;
    const timer = window.setTimeout(again, waitBeforeAsking(askedAt.current, Date.now()));
    return () => window.clearTimeout(timer);
  }, [lost, green, again]);
  return { turn, again };
}
