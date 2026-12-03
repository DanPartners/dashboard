import { describe, expect, it } from "vitest";
import { backStep, columnName, columnOf, DEFAULT_BOARD, nextStep, shownColour, startFor, waitsToPay, type Board } from "./board";
import type { Order } from "./types";

const packing: Board = {
  columns: [
    DEFAULT_BOARD.columns[0],
    DEFAULT_BOARD.columns[1],
    { id: "packing", nameEn: "Packing", nameZh: "", role: "in_progress", colour: "#7a4fd0" },
    DEFAULT_BOARD.columns[2],
    DEFAULT_BOARD.columns[3],
  ],
};

const order = (id: string, status: Order["status"], column?: string): Order =>
  ({ id, number: 1, status, column: column ?? null, fulfilment: "collection", source: "counter" }) as Order;

describe("the orders board", () => {
  it("puts an order without a column in the first column for its status", () => {
    expect(columnOf(packing, order("a", "preparing"))?.id).toBe("preparing");
    expect(columnOf(packing, order("b", "preparing", "packing"))?.id).toBe("packing");
    expect(columnOf(packing, order("c", "ready", "packing"))?.id).toBe("ready");
    expect(columnOf(packing, order("d", "cancelled"))).toBeNull();
  });

  it("starts counter orders in the first in-progress column and online ones in incoming", () => {
    expect(startFor(packing, "counter").id).toBe("preparing");
    expect(startFor(packing, "online").id).toBe("new");
  });

  it("moves one column at a time, with the right words", () => {
    expect(nextStep(packing, order("a", "new"))).toMatchObject({ kind: "accept", column: { id: "preparing" } });
    expect(nextStep(packing, order("a", "preparing", "preparing"))).toMatchObject({ kind: "move", column: { id: "packing" } });
    expect(nextStep(packing, order("a", "preparing", "packing"))).toMatchObject({ kind: "ready", column: { id: "ready" } });
    expect(nextStep(packing, order("a", "ready"))).toMatchObject({ kind: "done", column: { id: "completed" } });
    expect(nextStep(packing, order("a", "completed"))).toBeNull();
  });

  it("names a column in the other language when one is empty", () => {
    expect(columnName(packing.columns[2], "zh-Hant")).toBe("Packing");
    expect(columnName(DEFAULT_BOARD.columns[0], "zh-Hant")).toBe("新單");
  });

  it("is the same four columns for every shop (DAN-118)", () => {
    expect(DEFAULT_BOARD.columns.map((column) => [column.id, column.nameEn, column.role])).toEqual([
      ["new", "New", "incoming"],
      ["preparing", "Preparing", "in_progress"],
      ["ready", "Ready", "ready"],
      ["completed", "Served", "completed"],
    ]);
    expect(startFor(DEFAULT_BOARD, "counter").id).toBe("preparing");
  });

  it("keeps an order to pay at the counter in New until it is paid, as the cloud does (DAN-118)", () => {
    const toPay = { ...order("a", "new"), source: "online", payment: { method: "at_shop", status: "due" } } as Order;
    expect(waitsToPay(DEFAULT_BOARD, toPay)).toBe(true);
    expect(nextStep(DEFAULT_BOARD, toPay)).toBeNull();
    const paid = { ...toPay, payment: { method: "at_shop", status: "paid" } } as Order;
    expect(waitsToPay(DEFAULT_BOARD, paid)).toBe(false);
    expect(nextStep(DEFAULT_BOARD, paid)).toMatchObject({ kind: "accept", column: { id: "preparing" } });
    // Paid by card, or an order the shop took Not paid yet, which starts in Preparing: not held.
    expect(waitsToPay(DEFAULT_BOARD, { ...toPay, payment: { method: "card", status: "paid" } } as Order)).toBe(false);
    const counter = { ...toPay, source: "counter", status: "preparing", column: "preparing" } as Order;
    expect(waitsToPay(DEFAULT_BOARD, counter)).toBe(false);
    expect(nextStep(DEFAULT_BOARD, counter)).toMatchObject({ kind: "ready" });
  });

  it("sends a ticket back only within its stage", () => {
    expect(backStep(packing, order("a", "preparing", "packing"))?.id).toBe("preparing");
    expect(backStep(packing, order("a", "preparing", "preparing"))).toBeNull();
    expect(backStep(packing, order("a", "ready"))).toBeNull();
    expect(backStep(packing, order("a", "completed"))).toBeNull();
  });

  it("strengthens a colour that would be hard to see on the theme, and leaves good ones alone", () => {
    expect(shownColour("#2f6fdb", "#f4ecdc")).toEqual({ colour: "#2f6fdb", strengthened: false });
    const pale = shownColour("#fdf6e3", "#f4ecdc");
    expect(pale.strengthened).toBe(true);
    expect(pale.colour).not.toBe("#fdf6e3");
  });
});
