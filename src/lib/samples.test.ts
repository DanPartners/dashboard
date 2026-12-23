import { describe, expect, it } from "vitest";
import { DEFAULT_BOARD } from "./board";
import { isSample, makeSamples, moveSample, paySample } from "./samples";
import type { MenuItem } from "./types";

const now = new Date("2026-12-03T12:00:00Z");

function item(number: number, patch: Partial<MenuItem> = {}): MenuItem {
  return {
    id: `item-${number}`,
    number,
    nameEn: `Dish ${number}`,
    nameZh: `菜 ${number}`,
    pricePence: 500 + number,
    categoryId: "c",
    descriptionEn: "",
    soldOut: false,
    draft: false,
    kind: "item",
    ...patch,
  } as MenuItem;
}

describe("a demo's sample orders (DAN-111)", () => {
  const board = DEFAULT_BOARD;
  const menu = [item(3), item(1), item(2, { soldOut: true }), item(4, { draft: true }), item(5, { kind: "set" }), item(6, { options: [{ id: "pieces", nameEn: "Pieces", nameZh: "粒數", kind: "one", choices: [{ id: "6", nameEn: "6 pieces", nameZh: "6粒", pricePence: 0, allergens: [] }, { id: "9", nameEn: "9 pieces", nameZh: "9粒", pricePence: 250, allergens: [] }] }] })];

  it("are four, two in New and one in each of Preparing and Ready, made from what can be taken off the menu", () => {
    const samples = makeSamples(menu, board, now);
    expect(samples.map((order) => [order.column, order.status])).toEqual([
      ["new", "new"],
      ["new", "new"],
      ["preparing", "preparing"],
      ["ready", "ready"],
    ]);
    expect(samples.every((order) => isSample(order.id) && order.source === "online" && order.fulfilment === "collection")).toBe(true);
    const used = new Set(samples.flatMap((order) => order.lines.map((line) => line.number)));
    // Never a sold-out dish, a draft or a set meal.
    expect([...used].sort()).toEqual([1, 3, 6]);
    // An item with options comes as it is first offered.
    const withOptions = samples.flatMap((order) => order.lines).find((line) => line.number === 6);
    expect(withOptions?.options).toEqual([{ groupId: "pieces", choiceId: "6", groupEn: "Pieces", groupZh: "粒數", nameEn: "6 pieces", nameZh: "6粒", pricePence: 0 }]);
    for (const order of samples) expect(order.totalPence).toBe(order.lines.reduce((sum, line) => sum + line.qty * line.unitPricePence, 0));
    // The newest is to pay at the counter (DAN-118); the rest were paid by card.
    expect(samples[0].payment).toEqual({ method: "at_shop", status: "due" });
    expect(samples.slice(1).map((order) => order.payment)).toEqual(Array(3).fill({ method: "card", status: "paid" }));
    // Newest first, placed in the last few minutes.
    expect(samples[0].createdAt > samples[1].createdAt && samples[1].createdAt > samples[3].createdAt).toBe(true);
  });

  it("are none when nothing on the menu can be taken", () => {
    expect(makeSamples([item(1, { soldOut: true })], board, now)).toEqual([]);
  });

  it("move as a visitor's real order does: on one column, never back and never further, paid or not", () => {
    const [due, fresh, cooking] = makeSamples(menu, board, now);
    // To pay at the counter: accepted before it is paid, and still to pay (DAN-239).
    expect(moveSample(due, board, "preparing", now)).toMatchObject({ column: "preparing", status: "preparing", payment: { method: "at_shop", status: "due" } });
    expect(moveSample(paySample(due), board, "preparing", now)).toMatchObject({ column: "preparing", status: "preparing", payment: { status: "paid" } });
    const accepted = moveSample(fresh, board, "preparing", now);
    expect(accepted).toMatchObject({ column: "preparing", status: "preparing" });
    expect(moveSample(fresh, board, "ready", now)).toBe(fresh);
    expect(moveSample(cooking, board, "new", now)).toBe(cooking);
    expect(moveSample(moveSample(cooking, board, "ready", now), board, "completed", now)).toMatchObject({ status: "completed" });
  });

  it("are paid once, and only when due", () => {
    const [due, paid] = makeSamples(menu, board, now);
    expect(paySample(due).payment).toEqual({ method: "at_shop", status: "paid" });
    expect(paySample(paid)).toBe(paid);
  });
});
