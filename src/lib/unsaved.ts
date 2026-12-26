/**
 * One rule for the whole dashboard (DAN-211, text 25): whoever leaves
 * something unsaved is asked first, "Leave without saving?", whether they
 * leave by a link, the browser's Back, Cancel, Escape or the closing of the
 * tab. A page says here what it holds unsaved (`claim`); the question is put
 * in one place (`LeaveGuard`, in the frame), and `askLeave` is what Cancel
 * and Escape call. Nothing unsaved: nothing asks.
 */

/** The mark on the step of the browser's history that Back takes first while something is held. */
export const HELD_MARK = "danHeld";
/** A step's state without that mark: for a page that adds steps of its own from the one it is on. */
export function withoutHold<T>(state: T): T {
  if (!state || typeof state !== "object" || !(HELD_MARK in state)) return state;
  const rest = { ...state } as Record<string, unknown>;
  delete rest[HELD_MARK];
  return rest as T;
}

export type Claim = {
  /** Something typed here would be lost. */
  dirty: boolean;
  /**
   * For a form that opens over a page: the browser's Back closes it with
   * this, and the page under it stays. Left out, Back leaves the page.
   */
  onBack?: () => void;
};

let claims: Claim[] = [];
/** The question now open, and who waits for its answer. */
let waiting: ((leave: boolean) => void)[] = [];
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A page or form says what it holds; the answer takes the claim away again. */
export function claim(entry: Claim) {
  claims = [...claims, entry];
  tell();
  return () => {
    claims = claims.filter((other) => other !== entry);
    tell();
  };
}

export const anyUnsaved = () => claims.some((entry) => entry.dirty);
/** Whether the browser's Back is to be heard: something is unsaved, or a form is open that Back closes. */
export const holdsBack = () => claims.some((entry) => entry.dirty || entry.onBack);
/** The form opened last that Back closes, if any. */
export const backCloses = () => [...claims].reverse().find((entry) => entry.onBack)?.onBack ?? null;
export const asking = () => waiting.length > 0;

/**
 * "Leave without saving?": true to leave. Asked only when something is
 * unsaved (`dirty`, or anything claimed when left out); one question at a
 * time, whoever asks.
 */
export function askLeave(dirty: boolean = anyUnsaved()): Promise<boolean> {
  if (!dirty) return Promise.resolve(true);
  return new Promise((resolve) => {
    waiting = [...waiting, resolve];
    tell();
  });
}

/** The owner's answer: "Leave" or "Keep editing". */
export function answerLeave(leave: boolean) {
  const all = waiting;
  waiting = [];
  tell();
  all.forEach((resolve) => resolve(leave));
}

/** For tests. */
export function resetUnsaved() {
  claims = [];
  waiting = [];
}

/**
 * What is typed in a part of a form that has a Save of its own (an item's
 * extras, a category's new name), held for the form's big Save or Done
 * (DAN-211, text 25): each entry saves its part and says whether it was
 * taken. A part is in the list only while something in it is unsaved.
 */
export type Held = Map<string, () => Promise<boolean>>;

/** Saves every part, one after the other; stops at the first that is refused, which shows its own reason. */
export async function saveHeld(held: Held): Promise<boolean> {
  for (const save of [...held.values()]) {
    if (!(await save())) return false;
  }
  return true;
}
