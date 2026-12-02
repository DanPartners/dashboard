/**
 * What a tablet can be locked to: New order or the orders board. Saved on the
 * tablet, so a reload stays locked.
 */
export type Focus = { position: "till" } | { position: "board" };

/** Where an order is created, by picking from the menu. */
export const CREATE_ORDER_ROUTE = "/shop/orders/new";

/** Where a locked tablet's screen lives. */
export function focusRoute(focus: Focus): string {
  // The till is create order, in till mode.
  return focus.position === "till" ? CREATE_ORDER_ROUTE : "/shop/orders";
}

/**
 * Reads a saved lock. A tablet locked to a view (the kitchen, the pass, the
 * checkout or an owner's view), or to the kitchen or the pass from before
 * views, stays locked, now to the orders board.
 */
export function normalizeFocus(value: unknown): Focus | null {
  if (!value || typeof value !== "object") return null;
  const { position } = value as { position?: unknown };
  if (position === "till" || position === "board") return { position };
  if (position === "view" || position === "kitchen" || position === "pass") return { position: "board" };
  return null;
}

/** Full screen, where the browser has it (not on iPhone). Needs a tap. */
export function enterFullscreen() {
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  if (document.fullscreenElement) return;
  if (root.requestFullscreen) void root.requestFullscreen().catch(() => undefined);
  else root.webkitRequestFullscreen?.();
}

export function exitFullscreen() {
  const doc = document as Document & { webkitExitFullscreen?: () => void; webkitFullscreenElement?: Element | null };
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else if (doc.webkitFullscreenElement) doc.webkitExitFullscreen?.();
}

/** Opened from the home screen, as an app: it fills the screen already, with no browser bar to hide. */
export function installedAsApp(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return Boolean(nav.standalone) || Boolean(window.matchMedia?.("(display-mode: standalone)").matches) || Boolean(window.matchMedia?.("(display-mode: fullscreen)").matches);
}

export function fullscreenAvailable(): boolean {
  if (typeof document === "undefined") return false;
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: unknown };
  return Boolean(document.fullscreenEnabled ?? root.webkitRequestFullscreen);
}
