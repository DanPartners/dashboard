/** Where a support session is ended: the support page, told to end it. */
export const SUPPORT_END = "/support?end=1";

/** Whole minutes left of a support session (DAN-62), never less than none. */
export function minutesLeft(endsAt: string, now: number): number {
  const left = Date.parse(endsAt) - now;
  return Number.isFinite(left) ? Math.max(0, Math.ceil(left / 60_000)) : 0;
}
