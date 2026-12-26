import { describe, expect, it } from "vitest";
import { newSendKey, sendKeyFor, sendKeyForMark, type SentKeys } from "./send-key";
import type { CreateOrderInput } from "./types";

const slip: CreateOrderInput = {
  source: "counter",
  fulfilment: "collection",
  phone: "",
  customerName: "",
  address: "",
  table: null,
  notes: "",
  lines: [
    { number: 81, qty: 2, options: ["large"], addons: ["egg", "cheese"] },
    { number: 6, qty: 1, options: [], addons: [] },
  ],
  addons: ["service", "bag"],
  pay: "paid",
};

describe("one press, one order (DAN-257)", () => {
  it("makes keys nobody can guess, as the cloud takes them", () => {
    const keys = Array.from({ length: 200 }, () => newSendKey());
    expect(new Set(keys).size).toBe(200);
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{32}$/);
    // Every byte counts, a small one too.
    expect(newSendKey((bytes) => bytes.fill(7))).toBe("07".repeat(16));
  });

  it("sends the same slip with the same key, in whatever order it was tapped in", () => {
    const sent: SentKeys = new Map();
    const key = sendKeyFor(slip, sent);
    expect(sendKeyFor({ ...slip }, sent)).toBe(key);
    expect(
      sendKeyFor({ ...slip, addons: ["bag", "service"], lines: [slip.lines[1], { ...slip.lines[0], addons: ["cheese", "egg"] }] }, sent),
    ).toBe(key);
  });

  it("gives a changed slip a key of its own, and its first key back when it is put back", () => {
    const sent: SentKeys = new Map();
    const key = sendKeyFor(slip, sent);
    const changed: CreateOrderInput[] = [
      { ...slip, lines: [{ ...slip.lines[0], qty: 3 }, slip.lines[1]] },
      { ...slip, lines: [slip.lines[0]] },
      { ...slip, lines: [{ ...slip.lines[0], options: ["small"] }, slip.lines[1]] },
      { ...slip, lines: [{ ...slip.lines[0], addons: ["egg"] }, slip.lines[1]] },
      { ...slip, addons: ["bag"] },
      { ...slip, pay: "later" },
      { ...slip, fulfilment: "eat_in" },
      { ...slip, fulfilment: "eat_in", table: "4" },
      { ...slip, notes: "No onion" },
      { ...slip, customerName: "Ana" },
      { ...slip, phone: "07700 900123" },
    ];
    const keys = changed.map((entry) => sendKeyFor(entry, sent));
    expect(new Set([key, ...keys]).size).toBe(changed.length + 1);
    expect(sendKeyFor(slip, sent)).toBe(key);
  });

  it("starts again once the page has forgotten: the next customer with the same dishes is a new order", () => {
    const sent: SentKeys = new Map();
    const key = sendKeyFor(slip, sent);
    sent.clear();
    expect(sendKeyFor(slip, sent)).not.toBe(key);
  });
});

describe("a key for a booking or a walk-in (DAN-211, text 57)", () => {
  it("is the same for the same details, and another when a detail changes", () => {
    const sent: SentKeys = new Map();
    let made = 0;
    const make = () => `key-${++made}`;
    const first = sendKeyForMark(JSON.stringify({ name: "Ada", party: 2 }), sent, make);
    expect(sendKeyForMark(JSON.stringify({ name: "Ada", party: 2 }), sent, make)).toBe(first);
    expect(sendKeyForMark(JSON.stringify({ name: "Ada", party: 3 }), sent, make)).not.toBe(first);
    // A form opened again starts with no keys.
    expect(sendKeyForMark(JSON.stringify({ name: "Ada", party: 2 }), new Map(), make)).not.toBe(first);
  });
});
