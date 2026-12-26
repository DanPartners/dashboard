import { useState } from "react";

/** How long a screen ignores action taps after one, so a double tap counts once. */
export const TAP_GUARD_MS = 700;

export type TapGuard = {
  /**
   * Runs the action unless another ran in the last moment; returns null when ignored. With a `key` (a ticket's
   * order), the quiet moment is that ticket's own: quick taps on different tickets all count (DAN-211, text 62).
   */
  run<T>(action: () => Promise<T>, key?: string): Promise<T> | null;
};

/**
 * One per screen. A board gives each ticket its own quiet moment, and takes
 * a tap only on a ticket that stands still (src/lib/still.ts), so the next
 * ticket that slides under the finger is not pressed. After a tap on Start, the Ready button appears in the same
 * place; after Served, the next ticket slides under the finger. The quiet
 * moment starts at the tap and starts again when the change lands, so the
 * second tap of a double tap is dropped however quick the server is.
 */
export function createTapGuard(now: () => number = Date.now, ms: number = TAP_GUARD_MS): TapGuard {
  // "" is the screen's own moment, for a tap that names no ticket.
  const quietUntil = new Map<string, number>();
  return {
    run(action, key = "") {
      if (now() < (quietUntil.get(key) ?? 0)) return null;
      quietUntil.set(key, now() + ms);
      return action().finally(() => {
        quietUntil.set(key, Math.max(quietUntil.get(key) ?? 0, now() + ms));
      });
    },
  };
}

export function useTapGuard(): TapGuard {
  const [guard] = useState(() => createTapGuard());
  return guard;
}
