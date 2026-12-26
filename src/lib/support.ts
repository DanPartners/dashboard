/** Where a support session is ended: the support page, told to end it. */
export const SUPPORT_END = "/support?end=1";

/** Whole minutes left of a support session (DAN-62), never less than none. */
export function minutesLeft(endsAt: string, now: number): number {
  const left = Date.parse(endsAt) - now;
  return Number.isFinite(left) ? Math.max(0, Math.ceil(left / 60_000)) : 0;
}

/**
 * What the support page does on a visit, by what its address says (DAN-211, text 94). The framework keeps a page that was
 * left and shows it again with its state, so "this page has run once" says nothing: a link opens a session once (`used` is
 * the link this tab has used), `?end=1` always ends the one that is open, and a page that is opening one or has said why
 * it could not (`busy`) is left alone by a visit that brings neither.
 */
export type SupportStep = "open" | "end" | "leave" | "orders" | "ended";

export function supportStep(visit: { token: string | null; ending: boolean; used: string | null; busy: boolean; inSupport: boolean }): SupportStep {
  if (visit.token) return visit.token === visit.used ? "leave" : "open";
  if (visit.ending) return "end";
  if (visit.busy) return "leave";
  // A session still open in this tab carries on; otherwise there is none.
  return visit.inSupport ? "orders" : "ended";
}
