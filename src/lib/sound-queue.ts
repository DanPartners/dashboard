import { isNewOrder, type Arrival } from "./arrivals";
import { audioUnlocked, playCallSound, playSound } from "./sounds";

/*
 * One sound per new order, at least 400 ms apart so a rush does not smear
 * into one noise, and once per device: a tablet with two Dan tabs open plays
 * it in one of them only. Nothing loops.
 */

export const MIN_GAP_MS = 400;
const PLAYED_KEY = "dan.sounds.played";
const KEEP_MS = 10 * 60_000;

let lastAt = 0;
let chain: Promise<void> = Promise.resolve();

/**
 * Claims an event for this device, across tabs. False: another tab has it.
 * Each event is a lock of its own, held for a while: the browser gives a lock
 * to one tab only, where what one tab stores can reach another a moment late.
 */
function claim(key: string): Promise<boolean> {
  const take = () => {
    const now = Date.now();
    let played: Record<string, number> = {};
    try {
      played = JSON.parse(localStorage.getItem(PLAYED_KEY) ?? "{}") as Record<string, number>;
    } catch {
      played = {};
    }
    if (played[key]) return false;
    for (const [entry, at] of Object.entries(played)) if (now - at > KEEP_MS) delete played[entry];
    played[key] = now;
    try {
      localStorage.setItem(PLAYED_KEY, JSON.stringify(played));
    } catch {
      // Storage off: this tab plays it.
    }
    return true;
  };
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  // No locks: the storage check alone.
  if (!locks) return Promise.resolve(take());
  return new Promise<boolean>((answer) => {
    try {
      locks
        .request(`dan-sound:${key}`, { ifAvailable: true }, (lock) => {
          const mine = lock !== null && take();
          answer(mine);
          // Kept while another tab could still be told of the same event; let go with the page.
          return mine ? new Promise<void>((release) => setTimeout(release, KEEP_MS)) : undefined;
        })
        .catch(() => answer(take()));
    } catch {
      // Locks refused: the storage check alone.
      answer(take());
    }
  });
}

/** What played, for the tests and for anyone checking a tablet by ear. */
export type Played = { key: string; at: number };

function record(played: Played) {
  const w = window as unknown as { __danSounds?: Played[] };
  (w.__danSounds ??= []).push(played);
}

/** Queues the 叮 for an order event (the arrival's key), or the call sound for a call from a table (DAN-132). */
export function queueSound(key: string, sound: "order" | "call" = "order") {
  chain = chain.then(async () => {
    if (!audioUnlocked() || !(await claim(key))) return;
    const wait = lastAt + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    if ((sound === "call" ? playCallSound : playSound)()) {
      lastAt = Date.now();
      record({ key, at: lastAt });
    }
  });
}

/** The new-order sound for an arrival: queued for a new order, unless this device has muted it. Says whether it was. */
export function soundForArrival(arrival: Arrival, muted: boolean): boolean {
  if (muted || !isNewOrder(arrival)) return false;
  queueSound(arrival.key);
  return true;
}
