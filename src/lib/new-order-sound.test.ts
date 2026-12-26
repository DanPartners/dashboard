import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectMine, forgetArrivals, isNewOrder, missedKey, missedOrders, noteBoard, onArrival, onMissed, seeOrder, signedInAgain, tellMissed, unseenNew, type Arrival } from "./arrivals";
import { DEFAULT_BOARD } from "./board";
import { normalizePersisted } from "./storage";
import type { Order } from "./types";

vi.mock("./sounds", () => ({ audioUnlocked: () => true, playSound: vi.fn(() => true), playCallSound: vi.fn(() => true) }));

const order = (id: string, status: Order["status"], column: string | null, columnAt: string, remap = false): Order =>
  ({ id, number: 1, status, column, columnAt, columnRemap: remap, createdAt: "2026-11-26T10:00:00Z", source: "online", fulfilment: "collection" }) as Order;

const column = (id: string) => DEFAULT_BOARD.columns.find((entry) => entry.id === id)!;

let heard: Arrival[] = [];
let stop = () => {};
beforeEach(() => {
  forgetArrivals();
  heard = [];
  stop = onArrival((arrival) => heard.push(arrival));
});
afterEach(() => stop());

/** The orders the new-order sound would play for, by id. */
const sounded = () => heard.filter(isNewOrder).map((arrival) => arrival.order.id);

describe("what counts as a ticket arriving", () => {
  it("a load is noted, never told; a live arrival is told once", () => {
    noteBoard([order("a", "new", "new", "t1")], DEFAULT_BOARD);
    seeOrder(order("a", "new", "new", "t1"), DEFAULT_BOARD);
    expect(heard).toHaveLength(0);
    seeOrder(order("b", "new", "new", "t2"), DEFAULT_BOARD);
    seeOrder(order("b", "new", "new", "t2"), DEFAULT_BOARD);
    expect(heard.map((arrival) => arrival.column.id)).toEqual(["new"]);
  });

  it("a refresh or reconnect brings missed tickets silently", () => {
    noteBoard([order("a", "new", "new", "t1")], DEFAULT_BOARD);
    noteBoard([order("a", "preparing", "preparing", "t3"), order("c", "new", "new", "t4")], DEFAULT_BOARD);
    seeOrder(order("c", "new", "new", "t4"), DEFAULT_BOARD);
    expect(heard).toHaveLength(0);
  });

  it("a board remap is not an arrival, and a later real move is", () => {
    noteBoard([order("a", "preparing", "packing", "t1")], DEFAULT_BOARD);
    seeOrder(order("a", "preparing", "preparing", "t5", true), DEFAULT_BOARD);
    expect(heard).toHaveLength(0);
    seeOrder(order("a", "ready", "ready", "t6"), DEFAULT_BOARD);
    expect(heard.map((arrival) => arrival.column.id)).toEqual(["ready"]);
  });

  it("this tablet's own move is not news to it", () => {
    noteBoard([order("a", "new", "new", "t1")], DEFAULT_BOARD);
    expectMine("a", "preparing");
    seeOrder(order("a", "preparing", "preparing", "t2"), DEFAULT_BOARD);
    expect(heard).toHaveLength(0);
  });

  it("is fresh only for an order the tablet has not seen on the board", () => {
    noteBoard([order("a", "new", "new", "t1")], DEFAULT_BOARD);
    seeOrder(order("a", "preparing", "preparing", "t2"), DEFAULT_BOARD);
    seeOrder(order("b", "new", "new", "t3"), DEFAULT_BOARD);
    seeOrder(order("b", "preparing", "preparing", "t4"), DEFAULT_BOARD);
    expect(heard.map((arrival) => [arrival.order.id, arrival.column.id, arrival.fresh])).toEqual([
      ["a", "preparing", false],
      ["b", "new", true],
      ["b", "preparing", false],
    ]);
  });
});

describe("signed in again after a sign-in that ended unnoticed (DAN-256)", () => {
  const board = [
    order("known", "new", "new", "t1"),
    order("missed", "new", "new", "t2"),
    order("taken", "preparing", "preparing", "t3"),
    { ...order("off", "cancelled", "new", "t4") },
  ];
  const missed = () => missedOrders(board, DEFAULT_BOARD).filter(isNewOrder).map((arrival) => arrival.order.id);

  it("tells the orders that came meanwhile and are still in New, once", () => {
    noteBoard([board[0]], DEFAULT_BOARD);
    signedInAgain();
    // The board can be loaded, and noted, before the Orders page asks.
    noteBoard(board, DEFAULT_BOARD);
    expect(missed()).toEqual(["missed"]);
    expect(missed()).toEqual([]);
    expect(heard).toHaveLength(0);
  });

  it("tells every order still in New on a tablet that was started again meanwhile", () => {
    signedInAgain();
    expect(missed()).toEqual(["known", "missed"]);
  });

  it("tells nothing after any other load, nor once it is no longer news", () => {
    noteBoard(board, DEFAULT_BOARD);
    expect(missed()).toEqual([]);
    vi.useFakeTimers();
    try {
      forgetArrivals();
      signedInAgain();
      vi.advanceTimersByTime(61_000);
      expect(missed()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the new-order sound's rule (DAN-93)", () => {
  it("sounds for an order seen for the first time in New, and never in another column", () => {
    // An online order, a card order once paid, a bank transfer once marked Paid: each first reaches the board in New.
    seeOrder(order("online", "new", "new", "t1"), DEFAULT_BOARD);
    // A manual order starts in the second column; nothing reaches Ready or Completed first.
    seeOrder(order("manual", "preparing", "preparing", "t2"), DEFAULT_BOARD);
    seeOrder(order("late", "ready", "ready", "t3"), DEFAULT_BOARD);
    seeOrder(order("done", "completed", "completed", "t4"), DEFAULT_BOARD);
    expect(heard.filter((arrival) => arrival.fresh)).toHaveLength(4);
    expect(sounded()).toEqual(["online"]);
  });

  it("stays quiet for a ticket sent back into New, on this tablet or another", () => {
    noteBoard([order("a", "preparing", "preparing", "t1")], DEFAULT_BOARD);
    seeOrder(order("a", "new", "new", "t2"), DEFAULT_BOARD);
    expect(heard.map((arrival) => arrival.column.id)).toEqual(["new"]);
    expect(sounded()).toEqual([]);
    // Accepted, then sent back once more: still the same order.
    seeOrder(order("b", "new", "new", "t3"), DEFAULT_BOARD);
    seeOrder(order("b", "preparing", "preparing", "t4"), DEFAULT_BOARD);
    seeOrder(order("b", "new", "new", "t5"), DEFAULT_BOARD);
    expect(sounded()).toEqual(["b"]);
  });

  it("stays quiet for a load, a reconnect and a ticket the cloud moved for the shop", () => {
    noteBoard([order("a", "new", "new", "t1"), order("b", "preparing", "preparing", "t1")], DEFAULT_BOARD);
    noteBoard([order("a", "new", "new", "t1"), order("c", "new", "new", "t2")], DEFAULT_BOARD);
    seeOrder(order("c", "new", "new", "t2"), DEFAULT_BOARD);
    // Moved by the cloud, not by anyone (an old column preset's change, before DAN-118): noted, not told.
    seeOrder(order("b", "ready", "ready", "t3", true), DEFAULT_BOARD);
    seeOrder(order("a", "new", "new", "t3", true), DEFAULT_BOARD);
    expect(sounded()).toEqual([]);
  });

  it("goes by the column's kind, not its name", () => {
    const renamed = { ...column("new"), nameEn: "Incoming", nameZh: "入單" };
    const arrival = (fresh: boolean, of = renamed): Arrival => ({ key: "x", order: order("x", "new", of.id, "t1"), column: of, fresh });
    expect(isNewOrder(arrival(true))).toBe(true);
    expect(isNewOrder(arrival(false))).toBe(false);
    for (const other of ["preparing", "ready", "completed"]) expect(isNewOrder(arrival(true, column(other)))).toBe(false);
  });

  it("is on until this device mutes it, and the choice is kept", () => {
    expect(normalizePersisted({}).soundMuted).toBe(false);
    expect(normalizePersisted({ soundMuted: true }).soundMuted).toBe(true);
    expect(normalizePersisted({ soundMuted: "yes" }).soundMuted).toBe(false);
  });
});

describe("playing", () => {
  it("one sound per new order on this device, at least 400 ms apart, and none while muted", async () => {
    vi.useFakeTimers();
    // The tests run without a browser: a small stand-in for this device's storage.
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    vi.stubGlobal("window", {});
    const { queueSound, soundForArrival } = await import("./sound-queue");
    const { playSound } = await import("./sounds");
    queueSound("x|new|t1");
    queueSound("x|new|t1");
    queueSound("y|new|t2");
    await vi.advanceTimersByTimeAsync(1000);
    const played = (window as unknown as { __danSounds: { key: string; at: number }[] }).__danSounds;
    expect(played.map((entry) => entry.key)).toEqual(["x|new|t1", "y|new|t2"]);
    expect(played[1].at - played[0].at).toBeGreaterThanOrEqual(400);
    expect(playSound).toHaveBeenCalledTimes(2);

    // Muted on this device: a new order plays nothing. Not new: nothing either.
    const arrival = (id: string, fresh: boolean): Arrival => ({ key: `${id}|new|t3`, order: order(id, "new", "new", "t3"), column: column("new"), fresh });
    expect(soundForArrival(arrival("z", true), true)).toBe(false);
    expect(soundForArrival(arrival("z", false), false)).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(playSound).toHaveBeenCalledTimes(2);
    // On: it plays.
    expect(soundForArrival(arrival("z", true), false)).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(played.map((entry) => entry.key)).toEqual(["x|new|t1", "y|new|t2", "z|new|t3"]);

    // A call from a table (DAN-132) has its own two notes, in the same queue: once, and 400 ms clear of the rest.
    const { playCallSound } = await import("./sounds");
    queueSound("call:c1", "call");
    queueSound("call:c1", "call");
    await vi.advanceTimersByTimeAsync(1000);
    expect(playCallSound).toHaveBeenCalledTimes(1);
    expect(playSound).toHaveBeenCalledTimes(3);
    expect(played.map((entry) => entry.key)).toEqual(["x|new|t1", "y|new|t2", "z|new|t3", "call:c1"]);
    expect(played[3].at - played[2].at).toBeGreaterThanOrEqual(400);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("two tabs on one device play an order once: the browser's lock decides, even when one tab's storage lags behind", async () => {
    vi.useFakeTimers();
    // The browser's locks, shared by every tab: a lock asked for only if free is refused while another holds it.
    const held = new Set<string>();
    const locks = {
      async request(name: string, _options: { ifAvailable: boolean }, callback: (lock: { name: string } | null) => unknown) {
        if (held.has(name)) return callback(null);
        held.add(name);
        try {
          return await callback({ name });
        } finally {
          held.delete(name);
        }
      },
    };
    vi.stubGlobal("navigator", { locks });
    // Storage that has not caught up with the other tab: it never remembers what was played.
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
    vi.stubGlobal("window", {});
    vi.resetModules();
    const tabA = await import("./sound-queue");
    vi.resetModules();
    const tabB = await import("./sound-queue");
    tabA.queueSound("x|new|t1");
    tabB.queueSound("x|new|t1");
    tabB.queueSound("y|new|t2");
    tabA.queueSound("y|new|t2");
    await vi.advanceTimersByTimeAsync(2000);
    const played = (window as unknown as { __danSounds: { key: string }[] }).__danSounds.map((entry) => entry.key).sort();
    expect(played).toEqual(["x|new|t1", "y|new|t2"]);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});

describe("orders that came while the line was down (DAN-267)", () => {
  it("are those in New that this device has never shown, told together and once", () => {
    noteBoard([order("a", "new", "new", "t1")], DEFAULT_BOARD);
    const after = [order("a", "new", "new", "t1"), order("b", "new", "new", "t2"), order("c", "new", "new", "t3"), order("d", "preparing", "preparing", "t4"), order("e", "cancelled", "new", "t5")];
    const missed = unseenNew(after, DEFAULT_BOARD);
    expect(missed.map((entry) => entry.id)).toEqual(["b", "c"]);
    const told: string[][] = [];
    const off = onMissed((orders) => told.push(orders.map((entry) => entry.id)));
    tellMissed(missed);
    off();
    expect(told).toEqual([["b", "c"]]);
    // One sound's key for all of them, the same on every tab.
    expect(missedKey(missed)).toBe(missedKey([...missed].reverse()));
    // Once the load is noted, they are known: the next load tells nothing, and nor does the live channel.
    noteBoard(after, DEFAULT_BOARD);
    expect(unseenNew(after, DEFAULT_BOARD)).toEqual([]);
    seeOrder(order("b", "new", "new", "t2"), DEFAULT_BOARD);
    expect(heard).toHaveLength(0);
  });
});
