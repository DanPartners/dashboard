import { describe, expect, it } from "vitest";
import { DEFAULT_BOARD } from "./board";
import { columnAt, DRAG_SLOP, dropPlan, HOLD_MS, HOLD_SLOP, pressBecomes } from "./board-drag";
import type { Order } from "./types";

const order = (status: Order["status"], column?: string): Order =>
  ({ id: "a", number: 6, status, column: column ?? null, fulfilment: "collection", source: "online", payment: { method: "card", status: "paid" } }) as Order;

describe("a press on a ticket", () => {
  it("becomes a drag once a mouse has carried it a few pixels, however long the button is held", () => {
    expect(pressBecomes("mouse", 0, 5_000)).toBe("wait");
    expect(pressBecomes("mouse", DRAG_SLOP - 1, 0)).toBe("wait");
    expect(pressBecomes("mouse", DRAG_SLOP, 0)).toBe("drag");
    expect(pressBecomes("pen", DRAG_SLOP, 0)).toBe("drag");
  });

  it("becomes a drag under a finger only after a press and hold, so a swipe still scrolls the board", () => {
    expect(pressBecomes("touch", 0, HOLD_MS - 1)).toBe("wait");
    expect(pressBecomes("touch", 2, HOLD_MS)).toBe("drag");
    // Moved off before the hold was up: the finger is scrolling.
    expect(pressBecomes("touch", HOLD_SLOP, HOLD_MS - 1)).toBe("scroll");
    expect(pressBecomes("touch", HOLD_SLOP - 1, HOLD_MS - 1)).toBe("wait");
  });
});

describe("the column under a carried ticket", () => {
  const columns = [
    { id: "new", left: 0, right: 200 },
    { id: "preparing", left: 216, right: 416 },
    { id: "ready", left: 432, right: 632 },
  ];

  it("is the one the pointer is over, whatever its height", () => {
    expect(columnAt(columns, 10)).toBe("new");
    expect(columnAt(columns, 300)).toBe("preparing");
    expect(columnAt(columns, 632)).toBe("ready");
  });

  it("is the nearer one in the gap between two, and none off the board", () => {
    expect(columnAt(columns, 205)).toBe("new");
    expect(columnAt(columns, 212)).toBe("preparing");
    expect(columnAt(columns, -40)).toBeNull();
    expect(columnAt(columns, 700)).toBeNull();
    expect(columnAt([], 10)).toBeNull();
  });
});

describe("a ticket let go over a column", () => {
  it("does nothing over its own column, off the board, or over a column that is not there", () => {
    expect(dropPlan(DEFAULT_BOARD, order("new"), "new", true)).toEqual({ kind: "none" });
    expect(dropPlan(DEFAULT_BOARD, order("new"), null, true)).toEqual({ kind: "none" });
    expect(dropPlan(DEFAULT_BOARD, order("new"), "packing", true)).toEqual({ kind: "none" });
    expect(dropPlan(DEFAULT_BOARD, order("cancelled"), "ready", true)).toEqual({ kind: "none" });
  });

  it("is the owner's move to any column, back included", () => {
    expect(dropPlan(DEFAULT_BOARD, order("new"), "ready", true)).toMatchObject({ kind: "move", by: "owner", column: { id: "ready" } });
    expect(dropPlan(DEFAULT_BOARD, order("ready"), "new", true)).toMatchObject({ kind: "move", by: "owner", column: { id: "new" } });
    expect(dropPlan(DEFAULT_BOARD, order("completed"), "preparing", true)).toMatchObject({ kind: "move", by: "owner", column: { id: "preparing" } });
  });

  it("moves an order still to pay as any other (DAN-239)", () => {
    const toPay = { ...order("new"), payment: { method: "at_shop", status: "due" } } as Order;
    expect(dropPlan(DEFAULT_BOARD, toPay, "preparing", true)).toMatchObject({ kind: "move", by: "owner", column: { id: "preparing" } });
    expect(dropPlan(DEFAULT_BOARD, toPay, "preparing", false)).toMatchObject({ kind: "move", by: "step", column: { id: "preparing" } });
    expect(dropPlan(DEFAULT_BOARD, toPay, "completed", false)).toEqual({ kind: "refused", code: "forbidden" });
  });

  it("is one step on for a demo's visitor, whose orders never go back or skip a step (DAN-105)", () => {
    expect(dropPlan(DEFAULT_BOARD, order("new"), "preparing", false)).toMatchObject({ kind: "move", by: "step", column: { id: "preparing" } });
    expect(dropPlan(DEFAULT_BOARD, order("new"), "ready", false)).toEqual({ kind: "refused", code: "forbidden" });
    expect(dropPlan(DEFAULT_BOARD, order("ready"), "preparing", false)).toEqual({ kind: "refused", code: "forbidden" });
  });
});
