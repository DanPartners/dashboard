import { describe, expect, it } from "vitest";
import { atTable, createLooks, isLate, startedToWait } from "./transfers";
import type { AwaitingPayment } from "./types";

const transfer = (id: string, change: Partial<AwaitingPayment> = {}): AwaitingPayment => ({
  id,
  reference: `GD-${id}`,
  customerName: "",
  phone: "",
  fulfilment: "eat_in",
  table: "2",
  address: "",
  lines: [],
  totalPence: 1200,
  createdAt: "2026-12-24T18:55:00.000Z",
  expiresAt: "2026-12-24T19:25:00.000Z",
  state: "awaiting",
  endedAt: null,
  ...change,
});

describe("which answer about the transfers counts (DAN-272)", () => {
  it("each one in its turn, though every one is overtaken by the next look before it comes", () => {
    const looks = createLooks();
    const first = looks.ask();
    const second = looks.ask();
    expect(looks.use(first)).toBe(true);
    const third = looks.ask();
    expect(looks.use(second)).toBe(true);
    expect(looks.use(third)).toBe(true);
  });

  it("not one that is older than the last one used", () => {
    const looks = createLooks();
    const slow = looks.ask();
    const quick = looks.ask();
    expect(looks.use(quick)).toBe(true);
    expect(looks.use(slow)).toBe(false);
  });

  it("a look that failed uses nothing up: one asked before it may still answer", () => {
    const looks = createLooks();
    const slow = looks.ask();
    const failed = looks.ask();
    expect(looks.isOld(failed)).toBe(false);
    expect(looks.use(slow)).toBe(true);
    expect(looks.isOld(slow)).toBe(true);
  });

  it("not one that was asked before the owner's own press", () => {
    const looks = createLooks();
    const before = looks.ask();
    looks.pressed();
    expect(looks.use(before)).toBe(false);
    expect(looks.use(looks.ask())).toBe(true);
  });
});

describe("transfers that wait, and those that ended (DAN-272)", () => {
  it("one whose time ran out or that was marked not received is late; one from a cloud that does not say waits", () => {
    expect(isLate(transfer("A", { state: "expired" }))).toBe(true);
    expect(isLate(transfer("B", { state: "rejected" }))).toBe(true);
    expect(isLate(transfer("C"))).toBe(false);
    expect(isLate(transfer("D", { state: undefined }))).toBe(false);
  });

  it("what the first answer brings is not news; one that starts to wait after it is, once, and a late one never", () => {
    const first = [transfer("A")];
    expect(startedToWait(null, first)).toEqual([]);
    const known = new Set(["A"]);
    const next = [transfer("A"), transfer("B"), transfer("C", { state: "expired" })];
    expect(startedToWait(known, next).map((entry) => entry.id)).toEqual(["B"]);
  });

  it("a table has the ones that wait there, not the late ones", () => {
    const list = [transfer("A"), transfer("B", { table: "3" }), transfer("C", { state: "expired" }), transfer("D", { table: null, fulfilment: "collection" })];
    expect(atTable(list, "2").map((entry) => entry.id)).toEqual(["A"]);
    expect(atTable(list, "9")).toEqual([]);
  });
});
