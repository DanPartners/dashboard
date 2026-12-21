import { describe, expect, it } from "vitest";
import { placeOn, travelMs } from "./use-board-travel";

describe("travelMs (DAN-57, DAN-113)", () => {
  it("carries a ticket to another column at the hero demo's pace: 0.75s to the next, up to 0.9s across the board", () => {
    expect(travelMs(0)).toBe(750);
    expect(travelMs(450)).toBe(825);
    expect(travelMs(900)).toBe(900);
    // Never slower than the demo's 0.9s, however far, and never thrown by a bad distance.
    expect(travelMs(5000)).toBe(900);
    expect(travelMs(-20)).toBe(750);
  });
});

/** A box as the browser lays it out: where it sits in its offset parent, and that parent's border. */
function box(at: { left: number; top: number; border?: number }, parent: unknown = null, inside: unknown[] = []): HTMLElement {
  const made = { offsetLeft: at.left, offsetTop: at.top, clientLeft: at.border ?? 0, clientTop: at.border ?? 0, offsetParent: parent, contains: (other: unknown) => inside.includes(other) };
  return made as unknown as HTMLElement;
}

describe("placeOn (DAN-181)", () => {
  it("is the ticket's place on the board, whichever box between them is its offset parent", () => {
    // The board is the ticket's offset parent: its offsets are its place.
    const board = box({ left: 40, top: 90 });
    expect(placeOn(board, box({ left: 16, top: 52 }, board))).toEqual({ x: 16, y: 52 });

    // A positioned column between them (DAN-175): the same ticket, 300px along the board, is 300px along, not back at 16.
    const inside: unknown[] = [];
    const wide = box({ left: 0, top: 0 }, null, inside);
    const column = box({ left: 300, top: 0, border: 1 }, wide);
    const split = box({ left: 0, top: 44 }, column);
    inside.push(column, split);
    expect(placeOn(wide, box({ left: 16, top: 52 }, column))).toEqual({ x: 317, y: 53 });
    expect(placeOn(wide, box({ left: 16, top: 8 }, split))).toEqual({ x: 317, y: 53 });
  });

  it("stops at the board: what the board itself sits in is not counted", () => {
    const page = box({ left: 0, top: 0 });
    const board = box({ left: 40, top: 90 }, page);
    expect(placeOn(board, box({ left: 16, top: 52 }, board))).toEqual({ x: 16, y: 52 });
  });
});
