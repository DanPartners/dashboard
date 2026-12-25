import type { DanTerms } from "./dan-terms";

/*
 * Dan's terms that the owner has not accepted yet, and how much of the screen
 * they take (DAN-270). They never take the orders away: while customers can
 * order, or something is left to finish, they are a band on every page. The
 * whole page comes once the shop is closed and nothing is left to do.
 */

/**
 * none: nothing to accept. checking: not known yet in a shop where nothing
 * goes on, so the dashboard waits. band: a line on every page. page: the
 * whole page, before anything else.
 */
export type NewTerms = "none" | "checking" | "band" | "page";

/** Whether there are terms in force that the owner has not accepted. */
export function mustAccept(terms: DanTerms | null): boolean {
  return Boolean(terms?.needsAcceptance && terms.terms);
}

export function newTerms({
  needed,
  loaded,
  open,
  toFinish,
  transfers,
}: {
  /** Whether the owner still has to accept. Null until the cloud has answered. */
  needed: boolean | null;
  /** The shop itself is known: before that, it may be open. */
  loaded: boolean;
  /** Customers can order now. */
  open: boolean;
  /** Orders that are not finished. */
  toFinish: number;
  /** Bank transfers that wait for the shop: "asking" in the moment before the cloud first says, "unknown" when it does not. */
  transfers: number | "asking" | "unknown";
}): NewTerms {
  if (needed === false) return "none";
  // What is not known counts as something to do: the band can wait there, and an order cannot.
  if (!loaded || open || toFinish > 0 || transfers === "unknown" || (typeof transfers === "number" && transfers > 0)) return needed ? "band" : "none";
  return needed === null || transfers === "asking" ? "checking" : "page";
}
