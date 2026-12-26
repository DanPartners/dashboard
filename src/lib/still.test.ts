import { describe, expect, it, vi } from "vitest";
import { createStill, placeOnPage } from "./still";

/** A ticket whose place and the clock are set by hand. */
function world() {
  const places = new Map<Element, { x: number; y: number }>();
  const state = { clock: 10_000 };
  const still = createStill((el) => places.get(el) ?? { x: 0, y: 0 }, () => state.clock, 500);
  const ticket = (y: number) => {
    const marks = new Map<string, string>();
    const el = { setAttribute: (name: string, value: string) => marks.set(name, value), removeAttribute: (name: string) => marks.delete(name), getAttribute: (name: string) => marks.get(name) ?? null } as unknown as Element;
    places.set(el, { x: 0, y });
    return el;
  };
  return { still, state, ticket, move: (el: Element, y: number) => places.set(el, { x: 0, y }) };
}

describe("a tap counts only on a ticket that stands still (DAN-211, text 62)", () => {
  it("takes no tap in the half second after a ticket came to its place, and looks pale meanwhile", () => {
    const { still, state, ticket } = world();
    const el = ticket(100);
    still.watch(el);
    expect(el.getAttribute("data-unsettled")).toBe("true");
    state.clock += 300;
    expect(still.counts(el)).toBe(false);
    state.clock += 300;
    still.look();
    expect(el.getAttribute("data-unsettled")).toBeNull();
    expect(still.counts(el)).toBe(true);
  });

  it("drops the tap when a new order pushed the ticket down just before the finger landed", () => {
    const { still, state, ticket, move } = world();
    const el = ticket(100);
    still.watch(el);
    state.clock += 5000;
    still.look();
    // Moved between two looks: the tap sees it itself.
    move(el, 260);
    state.clock += 40;
    still.pressed(el);
    state.clock += 80;
    expect(still.counts(el)).toBe(false);
    state.clock += 600;
    still.pressed(el);
    expect(still.counts(el)).toBe(true);
  });

  it("drops the tap when the ticket moved while the finger was down, and counts taps on tickets that stand", () => {
    const { still, state, ticket, move } = world();
    const [a, b, c] = [ticket(100), ticket(300), ticket(500)];
    for (const el of [a, b, c]) still.watch(el);
    state.clock += 1000;
    // Three quick taps on three tickets that stand still all count.
    for (const el of [a, b, c]) {
      still.pressed(el);
      state.clock += 50;
      expect(still.counts(el)).toBe(true);
      state.clock += 50;
    }
    still.pressed(a);
    move(a, 180);
    state.clock += 700;
    still.look();
    state.clock += 700;
    expect(still.counts(a)).toBe(false);
    // A ticket that is not watched is not held back.
    expect(still.counts(ticket(0))).toBe(true);
  });

  it("does not take scrolling for a move: not the page's, nor that of a box around the ticket", () => {
    // As a browser says it: the page's own scrolling is the window's and the html element's, one and the same.
    const html = { parentElement: null, scrollLeft: 0, scrollTop: 0 };
    const box = { parentElement: html, scrollLeft: 0, scrollTop: 0 };
    vi.stubGlobal("window", { get scrollX() { return html.scrollLeft; }, get scrollY() { return html.scrollTop; } });
    const el = { parentElement: box, getBoundingClientRect: () => ({ left: 10 - html.scrollLeft - box.scrollLeft, top: 300 - html.scrollTop - box.scrollTop }) } as unknown as Element;
    const before = placeOnPage(el);
    html.scrollTop = 250;
    expect(placeOnPage(el)).toEqual(before);
    box.scrollTop = 40;
    box.scrollLeft = 15;
    expect(placeOnPage(el)).toEqual(before);
    vi.unstubAllGlobals();
  });
});
