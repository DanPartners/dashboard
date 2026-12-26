import { isDanError } from "./errors";
import { newSendKey } from "./send-key";

/**
 * One press, sent until it is answered (DAN-211, text 38). The answer to
 * "Accept" can be lost on a bad line: the order has moved, no ticket prints
 * and the page shows an error, though the button was pressed once. Each press
 * gets a key of its own. When the cloud could not be reached the same key is
 * sent again as soon as the line is back, and the cloud answers it with the
 * order as it stands, not with a refusal. A refusal is an answer: it is not
 * tried again.
 */

/** Tries after the first, and the longest the page waits for the line before each. */
export const TRIES_AGAIN = 6;
export const WAIT_MS = 10_000;

const lost = (error: unknown) => isDanError(error) && (error.code === "unreachable" || error.code === "timeout");

/** Waits until the browser says the line is back, at most `ms`, and at least a moment. */
export function lineBack(ms: number = WAIT_MS): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") return resolve();
    const done = () => {
      window.removeEventListener("online", done);
      window.clearTimeout(timer);
      // The line is back a moment before requests get through.
      window.setTimeout(resolve, 500);
    };
    const timer = window.setTimeout(done, typeof navigator !== "undefined" && navigator.onLine === false ? ms : 2000);
    window.addEventListener("online", done);
  });
}

export async function pressOnce<T>(send: (key: string) => Promise<T>, wait: () => Promise<void> = lineBack, makeKey: () => string = newSendKey): Promise<T> {
  const key = makeKey();
  for (let tried = 0; ; tried += 1) {
    try {
      return await send(key);
    } catch (error) {
      if (!lost(error) || tried >= TRIES_AGAIN) throw error;
      await wait();
    }
  }
}
