/**
 * What a tablet can be locked to: New order, the orders board, or the
 * kitchen screen (DAN-133, while the shop uses it). Saved on the tablet, so a
 * reload stays locked. The kitchen screen is `stations`: a lock saved as
 * `kitchen` is from before views, and means the board.
 */
export type Focus = { position: "till" } | { position: "board" } | { position: "stations" };

/** Where an order is created, by picking from the menu. */
export const CREATE_ORDER_ROUTE = "/shop/orders/new";

/** The kitchen screen (DAN-133). */
export const KITCHEN_ROUTE = "/shop/kitchen";

/** Where a locked tablet's screen lives. */
export function focusRoute(focus: Focus): string {
  // The till is create order, in till mode.
  if (focus.position === "till") return CREATE_ORDER_ROUTE;
  return focus.position === "stations" ? KITCHEN_ROUTE : "/shop/orders";
}

/**
 * Whether a locked tablet may show `pathname`: its own screen, and for a
 * tablet locked to the orders board, an order's own page too, which a tap on
 * its ticket opens and Back to orders leaves (RK, 20 Dec 2026, DAN-172).
 * Never Create order, nor anything else.
 */
export function focusAllows(focus: Focus, pathname: string): boolean {
  if (pathname === focusRoute(focus)) return true;
  if (focus.position !== "board") return false;
  const order = /^\/shop\/orders\/([^/]+)$/.exec(pathname);
  return Boolean(order) && pathname !== CREATE_ORDER_ROUTE;
}

/**
 * Reads a saved lock. A tablet locked to a view (the kitchen, the pass, the
 * checkout or an owner's view), or to the kitchen or the pass from before
 * views, stays locked, now to the orders board.
 */
export function normalizeFocus(value: unknown): Focus | null {
  if (!value || typeof value !== "object") return null;
  const { position } = value as { position?: unknown };
  if (position === "till" || position === "board" || position === "stations") return { position };
  if (position === "view" || position === "kitchen" || position === "pass") return { position: "board" };
  return null;
}

/**
 * Focus mode fills the screen (RK, 20 Dec 2026, DAN-178), where the browser
 * has full screen: not on an iPhone. A browser only allows it from a tap, so
 * this is called in the tap that picks what to lock to.
 */
export function enterFullscreen() {
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  if (document.fullscreenElement ?? doc.webkitFullscreenElement) return;
  if (root.requestFullscreen) void root.requestFullscreen().catch(() => undefined);
  else root.webkitRequestFullscreen?.();
}

/** Gives the screen back, when focus mode ends. Nothing to do when the page is not full screen. */
export function exitFullscreen() {
  if (typeof document === "undefined") return;
  const doc = document as Document & { webkitExitFullscreen?: () => void; webkitFullscreenElement?: Element | null };
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else if (doc.webkitFullscreenElement) doc.webkitExitFullscreen?.();
}
