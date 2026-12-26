import { isDanError } from "./errors";
import { NotKnownError } from "./graphql-client";

/**
 * When a page asks the cloud again by itself (DAN-211, text 72): the rules,
 * kept apart from React so that they can be tested. The hook is
 * `useAskAgain` in use-ask-again.ts.
 */

/** How long between two questions of a page that has nothing yet: the board's own pace (DAN-266). */
export const ASK_AGAIN_MS = 3_000;

/**
 * Whether a call that failed is worth asking again by itself: no answer came,
 * it came too late or broken, or the cloud had an error of its own. A refusal
 * (signed out, not allowed, a cloud from before the question) is the cloud's
 * answer: asking again brings the same.
 */
export function lostCall(error: unknown): boolean {
  if (!isDanError(error)) return true;
  if (error instanceof NotKnownError) return false;
  return ["unreachable", "timeout", "no_answer", "bad_response", "internal"].includes(error.code);
}

/** How long to wait before the next question, so that there is never more than one in three seconds. */
export function waitBeforeAsking(lastAskedAt: number, now: number): number {
  return Math.min(ASK_AGAIN_MS, Math.max(0, ASK_AGAIN_MS - (now - lastAskedAt)));
}
