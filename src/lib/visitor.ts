import type { SettingsSection } from "./settings";
import type { Session } from "./types";

/**
 * A demo shop's visitor (RK, 3 Dec 2026, DAN-111): anyone, signed in with
 * the cloud's `demoSignIn` and no password, to one of the demo shops in the
 * Dan cloud. A visitor works the board as the shop's staff would: moves
 * orders along and marks a Not paid yet order Paid. New order, the open
 * switch, Cancel and the order change screens are not shown; the menu,
 * sales and settings can be looked at, not changed. The cloud refuses the
 * rest anyway (`demo_read_only`), and never shows a visitor a customer's
 * name, phone number or address.
 */
export function isVisitor(session: Session | null | undefined): boolean {
  return session?.staff?.role === "demo";
}

/** Takoyaki Party: the demo a link opens when it names none (`?demo=1`). */
export const DEFAULT_DEMO = "demo";

/**
 * The demo a link asks to open: `?demo=pearl-party`, or Takoyaki Party for
 * `?demo=1` or `?demo=true` (the website's Try the demo, from before there
 * were several). Null when there is none, or when it cannot be an address.
 */
export function demoInLink(search: string): string | null {
  const value = new URLSearchParams(search).get("demo");
  if (value === null) return null;
  const wanted = value.trim().toLowerCase();
  if (wanted === "1" || wanted === "true") return DEFAULT_DEMO;
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(wanted) ? wanted : null;
}

/**
 * The same address without its `demo`: a demo link counts once, when it is
 * opened (DAN-211, text 73). Left in the address, it opened the demo in every
 * tab of a shop whose sign-in had just ended.
 */
export function withoutDemo(search: string): string {
  const params = new URLSearchParams(search);
  params.delete("demo");
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}

/**
 * The settings a visitor may look at, without changing them. The others
 * (the shop's web addresses, the activity log, Stripe, Dan's terms and the
 * plan) are the owner's: the cloud does not show them to a visitor. Account
 * is open to a visitor for Leave the demo alone (DAN-161).
 */
export const VISITOR_SECTIONS: readonly SettingsSection[] = ["shop", "ordering", "tables", "account"];
