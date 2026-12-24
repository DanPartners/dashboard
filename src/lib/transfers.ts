import type { AwaitingPayment } from "./types";

/*
 * Bank transfers the shop has still to see arrive, and the late ones: those
 * whose time ran out, or that were marked not received, which the cloud
 * lists until the end of the next day so that Paid can still be pressed
 * (DAN-272). What every page that shows them agrees on.
 */

/** Its time ran out, or it was marked not received. A cloud from before late transfers lists only those that wait, and does not say. */
export const isLate = (entry: AwaitingPayment): boolean => entry.state === "expired" || entry.state === "rejected";

/** The transfers that wait at a table, for the floor plan: a late one is nothing the table still waits for. */
export const atTable = (list: AwaitingPayment[], table: string): AwaitingPayment[] => list.filter((entry) => !isLate(entry) && entry.table === table);

/** Those that have started to wait since the last answer. `known`: every transfer listed before; null before the first answer, which is no news. */
export const startedToWait = (known: ReadonlySet<string> | null, list: AwaitingPayment[]): AwaitingPayment[] =>
  known ? list.filter((entry) => !isLate(entry) && !known.has(entry.id)) : [];

/**
 * The looks at the list, numbered as they are asked. Several can be on their
 * way at once: the regular one, one the live channel asked for and the one
 * after a press. An answer counts unless a later one has been used already,
 * or somebody here has pressed Paid or Not received since it was asked
 * (DAN-211). One that is only overtaken by the next look still counts: on a
 * line where every answer takes longer than the time between two looks, none
 * would ever be shown otherwise (DAN-272).
 */
export function createLooks() {
  let asked = 0;
  let used = 0;
  return {
    /** A look begins: its number. */
    ask: () => (asked += 1),
    /** Its answer has come: whether it counts. */
    use(look: number): boolean {
      if (look <= used) return false;
      used = look;
      return true;
    },
    /** For a look that failed: whether a later one, or a press, has overtaken it. It uses nothing up: one asked before it may still answer. */
    isOld: (look: number): boolean => look <= used,
    /** A press has been answered: what was asked before it is old. */
    pressed() {
      used = asked;
    },
  };
}

type Listener = () => void;
const listeners = new Set<Listener>();

/** A transfer has started to wait, or ended, somewhere (the live channel's `bank_transfer`): the list is read again. */
export function tellTransfers() {
  for (const listener of [...listeners]) listener();
}

export function onTransfers(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
