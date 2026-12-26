import { describe, expect, it } from "vitest";
import { draftOnto, thingsChanged, type EditDraft } from "./edit-draft";

const duck = { key: "1", number: 1, qty: 1, options: [], addons: [] };
const rice = { key: "81", number: 81, qty: 1, options: [], addons: [] };
const began: EditDraft = { customerName: "", phone: "", address: "", table: "", notes: "", lines: [rice, duck], addons: [] };

describe("two people change one order (DAN-211, text 87)", () => {
  it("names what differs: the dishes and the bill's charges as one thing, each box by itself", () => {
    expect(thingsChanged(began, { ...began, notes: "less salt" })).toEqual(["notes"]);
    expect(thingsChanged(began, { ...began, addons: ["service"], phone: "07700 900123" })).toEqual(["dishes", "phone"]);
    expect(thingsChanged(began, { ...began, lines: [rice, { ...duck, qty: 2 }] })).toEqual(["dishes"]);
  });

  it("with nothing typed, the draft follows the order", () => {
    const now = { ...began, lines: [rice, { ...duck, qty: 2 }] };
    expect(draftOnto(began, began, now)).toEqual({ draft: now, clash: false });
  });

  it("a note keeps a colleague's second duck, and the customer's name and number", () => {
    const typed = { ...began, notes: "less salt" };
    const now = { ...began, lines: [rice, { ...duck, qty: 2 }], customerName: "Amy", phone: "07700 900123" };
    expect(draftOnto(typed, began, now)).toEqual({ draft: { ...now, notes: "less salt" }, clash: false });
  });

  it("a name that arrives while a dish is being changed leaves the dishes as typed", () => {
    const typed = { ...began, lines: [rice] };
    expect(draftOnto(typed, began, { ...began, customerName: "Amy" })).toEqual({ draft: { ...began, customerName: "Amy", lines: [rice] }, clash: false });
  });

  it("a change to the same thing is a clash, and the typed change stays", () => {
    const typed = { ...began, lines: [rice] };
    expect(draftOnto(typed, began, { ...began, lines: [rice, { ...duck, qty: 2 }] })).toEqual({ draft: typed, clash: true });
    const note = { ...began, notes: "less salt" };
    expect(draftOnto(note, began, { ...began, notes: "no peanuts" })).toEqual({ draft: note, clash: true });
    expect(draftOnto(typed, began, { ...began, addons: ["service"] }).clash).toBe(true);
  });

  it("the same change made twice is no clash", () => {
    const note = { ...began, notes: "less salt" };
    expect(draftOnto(note, began, note)).toEqual({ draft: note, clash: false });
  });
});
