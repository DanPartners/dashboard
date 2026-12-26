import { FAILED_PLAN, LOADING_PLAN, type ShopPlan } from "./plans";

/**
 * The shop's plan, read once for every part of the page that asks for it
 * (DAN-211, text 47). Until it is read it is unknown, and nothing is locked:
 * a bad line does not put a shop on Dan Basic. A reading that fails is tried
 * again every half minute and when the line is back. The live channel's
 * `settings` reads it again, so a change by Dan shows without a reload.
 */

/** How often a plan that could not be read is asked for again. */
export const PLAN_RETRY_MS = 30_000;

type Load = () => Promise<ShopPlan>;
type Listener = () => void;

let key = "";
let plan: ShopPlan = LOADING_PLAN;
let load: Load | null = null;
let askingFor: string | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<Listener>();

function put(next: ShopPlan) {
  if (JSON.stringify(next) === JSON.stringify(plan)) return;
  plan = next;
  for (const listener of [...listeners]) listener();
}

function ask() {
  if (!load || !key) return;
  if (askingFor !== null) {
    again = true;
    return;
  }
  if (timer) clearTimeout(timer);
  timer = null;
  const asked = key;
  askingFor = asked;
  load()
    .then((next) => {
      if (asked === key) put(next);
    })
    .catch(() => {
      if (asked !== key) return;
      // A plan read before stays: only one that was never read is unknown.
      if (plan.unknown) put(FAILED_PLAN);
      timer = setTimeout(ask, PLAN_RETRY_MS);
    })
    .finally(() => {
      askingFor = null;
      if (again || asked !== key) {
        again = false;
        ask();
      }
    });
}

/** The plan of the sign-in `forKey`, as far as it is known. */
export function planNow(forKey: string): ShopPlan {
  return forKey && forKey === key ? plan : LOADING_PLAN;
}

/** A part of the page wants the plan of this sign-in: it is read, once for all that ask together. */
export function followPlan(forKey: string, loader: Load) {
  load = loader;
  if (forKey !== key) {
    key = forKey;
    if (timer) clearTimeout(timer);
    timer = null;
    put(LOADING_PLAN);
  }
  if (askingFor !== key) ask();
}

/** The plan may have changed (the live channel's `settings`): read it again. */
export function tellPlan() {
  ask();
}

/** The plan as the cloud just gave it, for instance when the notice was closed. */
export function putPlan(forKey: string, next: ShopPlan) {
  if (forKey === key) put(next);
}

const whenBack = () => {
  if (plan.unknown) ask();
};

export function onPlan(listener: Listener): () => void {
  if (listeners.size === 0 && typeof window !== "undefined") window.addEventListener("online", whenBack);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") window.removeEventListener("online", whenBack);
  };
}
