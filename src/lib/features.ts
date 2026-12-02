/**
 * Features that can be switched off for every shop while they wait for later.
 * Switching one off only hides it in the dashboard: its data and the shop's
 * operations in the Dan cloud stay, so switching it back on loses nothing.
 */
export const FEATURES = {
  /** Phone-number stamp cards. Off for now, since 25 Nov 2026 (RK). */
  stamps: false,
} as const;
