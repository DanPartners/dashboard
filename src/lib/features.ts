/**
 * Features that can be switched off for every shop while they wait for later.
 * Switching one off only hides it in the dashboard: its data and the shop's
 * operations in the Dan cloud stay, so switching it back on loses nothing.
 */
export const FEATURES = {
  /** Phone-number stamp cards. Off for now, since 25 Nov 2026 (RK). */
  stamps: false,
  /**
   * Dan Pro's AI assistant: the chat button and Settings, AI assistant.
   * The UI asks the Dan cloud for `aiSettings` on its own. A cloud that
   * does not know that field yet is left as it is: the button and the
   * settings row stay hidden, and nothing else on the page changes.
   * Review without that cloud uses the in-browser stand-in
   * (`NEXT_PUBLIC_DAN_AI_MOCK=1`, or `sessionStorage` `dan.ai.mock` outside
   * a production build). Do not set the variable on the live dashboard.
   */
  aiAssistant: true,
} as const;
