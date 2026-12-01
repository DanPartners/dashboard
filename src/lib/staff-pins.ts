import type { ShopServerStatus } from "./payments";
import type { Session } from "./types";

/**
 * Staff sign in with a PIN only in a shop that has the shop server (RK,
 * 1 Dec 2026, DAN-79): on the tablets in the shop, at its machine. The Dan
 * cloud holds the rule (`signInStaff` answers `shop_server_needed`); this
 * says what the owner's Staff page should tell them.
 *
 * - "works": staff can sign in with their PIN.
 * - "needs_server": the shop has no shop server switched on, so nobody can.
 * - "unknown": not known yet, or the cloud could not be asked. Say nothing.
 */
export type StaffPins = "works" | "needs_server" | "unknown";

export function staffPins(session: Pick<Session, "mode" | "home"> | null, server: Pick<ShopServerStatus, "on" | "ownMachine"> | null): StaffPins {
  if (!session) return "unknown";
  // The demo has no machine to buy, and a tablet at the shop's own machine is where PINs work.
  if (session.mode === "demo" || session.home !== "cloud") return "works";
  if (!server) return "unknown";
  return server.on || server.ownMachine ? "works" : "needs_server";
}
