import type { ShopTemplate } from "./cloud";
import { graphql } from "./graphql-client";

/**
 * The guided setup for a new owner (DAN-55). The Dan cloud keeps where the
 * owner got to (`setup`, `saveSetup`), so the setup resumes on any device.
 * Everything here is about the cloud's own address, never a shop's machine.
 * The step logic is pure, so it can be tested without a screen.
 */

/** Where the setup lives. Stripe sends the owner back here (any page of the dashboard is allowed). */
export const SETUP_ROUTE = "/shop/setup";

/** The cloud's names for the steps, in order. */
export const SETUP_STEPS = ["type", "details", "ordering", "payments", "items"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

/** A step, or the closing screen that comes after the last one. It is never saved as a step. */
export type SetupView = SetupStep | "done";

/** Where the owner got to. */
export type SetupProgress = {
  done: boolean;
  step: SetupStep;
  skipped: SetupStep[];
};

export function isSetupStep(value: unknown): value is SetupStep {
  return typeof value === "string" && (SETUP_STEPS as readonly string[]).includes(value);
}

/**
 * Whether the card payments step belongs to this owner's setup: card was
 * ticked in the ordering step, and that step was not skipped (a skipped
 * ordering step chooses nothing).
 */
export function cardChosen(stripeOn: boolean, skipped: readonly SetupStep[]): boolean {
  return stripeOn && !skipped.includes("ordering");
}

/** The steps the owner walks through, in order: card payments only when chosen. */
export function visibleSteps(card: boolean): SetupStep[] {
  return SETUP_STEPS.filter((step) => step !== "payments" || card);
}

/** The step after this one; card payments are passed over, unmarked, when card was not chosen. */
export function nextView(from: SetupStep, card: boolean): SetupView {
  const steps = visibleSteps(card);
  const index = steps.indexOf(from);
  // A step that is not on the path (payments, with no card) continues from where it would have been.
  if (index === -1) return nextView(SETUP_STEPS[SETUP_STEPS.indexOf(from) + 1] ?? "items", card);
  return steps[index + 1] ?? "done";
}

/** The step before this one, or null at the first. */
export function previousStep(from: SetupView, card: boolean): SetupStep | null {
  const steps = visibleSteps(card);
  if (from === "done") return steps[steps.length - 1];
  const index = steps.indexOf(from);
  if (index === -1) {
    const before = SETUP_STEPS.indexOf(from) - 1;
    return before < 0 ? null : previousStep(SETUP_STEPS[before], card);
  }
  return index === 0 ? null : steps[index - 1];
}

/** Where a saved step opens: card payments are passed over when card was not chosen. */
export function resumeStep(saved: string, card: boolean): SetupStep {
  const step: SetupStep = isSetupStep(saved) ? saved : "type";
  return step === "payments" && !card ? "items" : step;
}

/** The step to save for what is on screen: the closing screen is saved as the last step. */
export function savedStep(view: SetupView): SetupStep {
  return view === "done" ? "items" : view;
}

/** The skipped steps as the cloud wants them: known, once each, in order, and no card step that is not wanted. */
export function cleanSkipped(skipped: readonly string[], card: boolean): SetupStep[] {
  return SETUP_STEPS.filter((step) => skipped.includes(step) && (step !== "payments" || card));
}

/**
 * Leaving a step forward. Continue clears a step from the skipped list (it is
 * done now); Skip puts it there. `stripeOn` is whether card is ticked in the
 * ordering settings as they stand after this step.
 */
export function leaveStep(
  from: SetupStep,
  how: "continue" | "skip",
  skipped: readonly SetupStep[],
  stripeOn: boolean,
): { next: SetupView; skipped: SetupStep[] } {
  const marked = how === "skip" ? [...skipped, from] : skipped.filter((step) => step !== from);
  const card = cardChosen(stripeOn, marked);
  return { next: nextView(from, card), skipped: cleanSkipped(marked, card) };
}

/** The progress as the cloud sent it, read leniently: an unknown step opens the first, unknown skipped names are dropped. */
export function normalizeProgress(value: { done?: unknown; step?: unknown; skipped?: unknown } | null | undefined): SetupProgress {
  const skipped = Array.isArray(value?.skipped) ? value.skipped.filter(isSetupStep) : [];
  return {
    done: value?.done === true,
    step: isSetupStep(value?.step) ? value.step : "type",
    skipped: cleanSkipped(skipped, true),
  };
}

/** The card step is complete: the terms are accepted and the Stripe account is connected (and ready, where the cloud says). */
export function cardStepReady(status: { connected: boolean; cardPayments: boolean; accountReady?: boolean; needsAcceptance?: boolean }): boolean {
  return !status.needsAcceptance && (status.cardPayments || (status.accountReady ?? status.connected));
}

const PROGRESS = "done step skipped";

/** One owner call to the cloud's one address: GraphQL, signed in. */
function ask<T>(cloudUrl: string, token: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  return graphql<T>(cloudUrl, query, variables, { token });
}

/** Where the owner got to. A shop from before the setup is `done`. */
export async function getSetup(cloudUrl: string, token: string): Promise<SetupProgress> {
  const data = await ask<{ setup: { done: boolean; step: string; skipped: string[] } }>(cloudUrl, token, `query { setup { ${PROGRESS} } }`);
  return normalizeProgress(data.setup);
}

/** Saves where the owner got to: the step to open next, whether it is finished, and what was skipped. */
export async function saveSetup(cloudUrl: string, token: string, progress: SetupProgress): Promise<SetupProgress> {
  const data = await ask<{ saveSetup: { done: boolean; step: string; skipped: string[] } }>(
    cloudUrl,
    token,
    `mutation($s: String!, $d: Boolean!, $k: [String!]! = []) { saveSetup(step: $s, done: $d, skipped: $k) { ${PROGRESS} } }`,
    { s: progress.step, d: progress.done, k: progress.skipped },
  );
  return normalizeProgress(data.saveSetup);
}

/** The business type the shop has now. */
export async function getShopTemplate(cloudUrl: string, token: string): Promise<ShopTemplate> {
  return (await ask<{ shopTemplate: ShopTemplate }>(cloudUrl, token, "query { shopTemplate }")).shopTemplate;
}

/** Switches the business type and its starter items. Refused with `template_locked` once the shop has an order. */
export async function applyTemplate(cloudUrl: string, token: string, template: ShopTemplate): Promise<void> {
  await ask<{ applyTemplate: ShopTemplate }>(cloudUrl, token, "mutation($t: ShopTemplate!) { applyTemplate(template: $t) }", { t: template });
}

/**
 * Where a sign-in or a new shop goes first: the setup while the owner's has
 * not been finished, otherwise `fallback`. Only the owner has a setup. If the
 * cloud cannot say, the owner is not held back.
 */
export async function afterSignInRoute(cloud: { cloudUrl: string; token: string; staff: { role: string } }, fallback: string): Promise<string> {
  if (cloud.staff.role !== "owner") return fallback;
  try {
    return (await getSetup(cloud.cloudUrl, cloud.token)).done ? fallback : SETUP_ROUTE;
  } catch {
    return fallback;
  }
}
