import { same } from "./own-changes";

/**
 * A change to an order while it is typed (DAN-211, text 87). Two people at
 * the shop may change one order: a save sends only what was changed on that
 * screen, and what somebody else changes meanwhile is taken in under the
 * typed change unless it is the same thing. The dishes and the charges on
 * the bill count as one thing; the name, the phone number, the address, the
 * note and the table each count by themselves.
 */

/** A line in the draft: the item, how many, and how it is taken (the ids of its choices and its add-ons). */
export type DraftLine = { key: string; number: number; qty: number; options: string[]; addons: string[] };
export type EditDraft = { customerName: string; phone: string; address: string; table: string; notes: string; lines: DraftLine[]; addons: string[] };

export const EDIT_THINGS = ["dishes", "customerName", "phone", "address", "notes", "table"] as const;
export type EditThing = (typeof EDIT_THINGS)[number];

const part = (draft: EditDraft, thing: EditThing): unknown => (thing === "dishes" ? { lines: draft.lines, addons: [...draft.addons].sort() } : draft[thing]);

/** The things that differ between two states of an order's draft. */
export function thingsChanged(a: EditDraft, b: EditDraft): EditThing[] {
  return EDIT_THINGS.filter((thing) => !same(part(a, thing), part(b, thing)));
}

/**
 * The typed draft when the order arrives changed: `began` is the order the
 * draft was begun from, `now` the order as it is. With nothing typed the
 * draft follows the order. A change to something else is taken in under what
 * was typed. A change to the very thing that was typed is a clash: the typed
 * draft stays as it is, and cannot be saved until the order is shown again.
 */
export function draftOnto(typed: EditDraft, began: EditDraft, now: EditDraft): { draft: EditDraft; clash: boolean } {
  const mine = thingsChanged(began, typed);
  const theirs = thingsChanged(began, now);
  // Both made the same change: nothing is lost.
  const clash = mine.some((thing) => theirs.includes(thing) && !same(part(typed, thing), part(now, thing)));
  if (clash) return { draft: typed, clash: true };
  const draft = { ...now };
  for (const thing of mine) {
    if (thing === "dishes") Object.assign(draft, { lines: typed.lines, addons: typed.addons });
    else draft[thing] = typed[thing];
  }
  return { draft, clash: false };
}
