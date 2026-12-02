import { describe, expect, it } from "vitest";
import { backStep, boardFor, columnName, columnOf, DEFAULT_BOARD, nextStep, normalizeBoard, planMoves, presetOf, shownColour, startFor, type Board } from "./board";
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

  it("has two presets, and reads any other board as the first, like the shop's rules (DAN-90)", () => {
    const names = (board: Board) => board.columns.map((column) => column.nameEn);
    expect(names(DEFAULT_BOARD)).toEqual(["New", "Preparing", "Ready", "Served"]);
    expect(names(boardFor("own_till"))).toEqual(["New", "Imported", "Ready", "Collected"]);
    expect(presetOf(boardFor("own_till"))).toBe("own_till");
    // A cloud from before presets sends the columns alone.
    expect(presetOf({ columns: boardFor("own_till").columns })).toBe("own_till");
    // An owner's own board from before, or anything broken, is the first preset.
    expect(normalizeBoard(packing)).toEqual(DEFAULT_BOARD);
    expect(normalizeBoard(null)).toEqual(DEFAULT_BOARD);
    // A counter order starts in the second column of either.
    expect(startFor(boardFor("own_till"), "counter").id).toBe("imported");
  });

  it("moves the second column's tickets when the preset changes, and no others", () => {
    const { moves, stuck } = planMoves(DEFAULT_BOARD, boardFor("own_till"), [order("a", "preparing", "preparing"), order("b", "new", "new"), order("c", "ready")]);
    expect(moves).toEqual([{ orderId: "a", from: "preparing", to: "imported" }]);
    expect(stuck).toBe(0);
  });

  it("moves tickets from a removed column one to the left, never back a step", () => {
    const { moves, stuck } = planMoves(packing, DEFAULT_BOARD, [order("a", "preparing", "packing"), order("b", "preparing", "preparing")]);
    expect(moves).toEqual([{ orderId: "a", from: "packing", to: "preparing" }]);
    expect(stuck).toBe(0);
    const bare = { columns: DEFAULT_BOARD.columns.filter((column) => column.id !== "preparing") };
    expect(planMoves(DEFAULT_BOARD, bare, [order("c", "preparing")]).stuck).toBe(1);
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
