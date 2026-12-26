import { DanError } from "./errors";
import { FEATURES } from "./features";

/**
 * Whether this browser answers the assistant and menu imports itself, and
 * whether a cloud answer means "this cloud does not have the field yet".
 * Shared by the assistant (ai.ts) and menu imports (menu-import.ts).
 */

/** True when this browser should answer the assistant itself. Never from sessionStorage in a production build. */
export function aiMockOn(): boolean {
  if (!FEATURES.aiAssistant) return false;
  if (process.env.NEXT_PUBLIC_DAN_AI_MOCK === "1") return true;
  if (process.env.NODE_ENV === "production") return false;
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem("dan.ai.mock") === "1";
  } catch {
    return false;
  }
}

/**
 * The cloud does not have this field yet (a query it cannot read). A refused
 * sign-in, a plan limit and a missing key are real answers, not this.
 */
export function aiFieldMissing(error: unknown): boolean {
  if (!(error instanceof DanError)) return false;
  if (["unauthorized", "unreachable", "timeout", "no_answer", "forbidden", "not_in_plan", "AI_KEY_REQUIRED", "AI_MODEL_REQUIRED"].includes(error.code)) {
    return false;
  }
  if (error.code === "bad_response" || error.code === "GRAPHQL_VALIDATION_FAILED") return true;
  return /cannot query field|unknown field|is not defined/i.test(error.message);
}
