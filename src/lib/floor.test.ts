import { describe, expect, it } from "vitest";
import { isDanError } from "./errors";
import { biggestTable, seatsTyped } from "./floor";
import { CALL_WORDS, EMPTY_PLAN, TABLE_CALL_KINDS, addTables, cardsOf, counts, guestName, keyDate, tableNameParts, liveNow, minutesSince, movedWords, moveTargets, newCalls, openCollection, partyNow, payingByCard, planInput, removeArea, roomChoices, roomTiles, sections, sinceLabel, sittingQuestion, tablesAtClosing, waitingCalls, type FloorPlan, type TableNow, type TableSessionNow } from "./floor";
import { copyFor, english, messageForError } from "./i18n";
import type { Order } from "./types";

const plan: FloorPlan = {
  areas: [
    { id: "in", name: "Inside" },
    { id: "out", name: "Outside" },
  ],
  tables: [
    { id: "t1", name: "1", areaId: "in" },
    { id: "t2", name: "2", areaId: "in" },
    { id: "t3", name: "3", areaId: "out" },
    { id: "t4", name: "Bar", areaId: null },
  ],
  pieces: [],
};

const busy = (over: Partial<TableNow> & Pick<TableNow, "name">): TableNow => ({
  tableId: null,
  busy: true,
  orderIds: ["o1"],
  totalPence: 1200,
  toPayPence: 0,
  since: "2026-12-07T12:00:00.000Z",
  session: null,
  ...over,
});

const order = (over: Partial<Order> = {}): Order => ({
  id: "o1",
  number: 1,
  createdAt: "2026-12-07T12:00:00.000Z",
  source: "counter",
  fulfilment: "collection",
  status: "preparing",
  customerName: "Amy",
  phone: "",
  address: "",
  notes: "",
  lines: [],
  totalPence: 1000,
  addons: [],
  payment: { method: "card", status: "paid" },
  ...over,
});

describe("the floor plan's sections (DAN-81)", () => {
  it("are the areas in the plan's order, then the tables in no area, then busy tables not on the plan", () => {
    const now = [busy({ tableId: "t2", name: "2" }), busy({ name: "9" }), { ...busy({ name: "10" }), busy: false }];
    const parts = sections(plan, now);
    expect(parts.map((part) => part.key)).toEqual(["in", "out", "none", "off-plan"]);
    expect(parts[0].tiles.map((tile) => [tile.now.name, tile.now.busy])).toEqual([
      ["1", false],
      ["2", true],
    ]);
    expect(parts[2].tiles.map((tile) => tile.now.name)).toEqual(["Bar"]);
    // A table off the plan shows only while it is busy.
    expect(parts[3].tiles.map((tile) => [tile.table, tile.now.name])).toEqual([[null, "9"]]);
  });

  it("keep only busy or only free tables on a tab, and leave out what is empty", () => {
    const now = [busy({ tableId: "t2", name: "2" })];
    expect(sections(plan, now, "busy").map((part) => [part.key, part.tiles.map((tile) => tile.now.name)])).toEqual([["in", ["2"]]]);
    expect(sections(plan, now, "free").flatMap((part) => part.tiles.map((tile) => tile.now.name))).toEqual(["1", "3", "Bar"]);
    expect(sections({ areas: [], tables: [], pieces: [] }, [])).toEqual([]);
  });

  it("put a table whose area is gone with the tables in no area", () => {
    const lost: FloorPlan = { areas: [], tables: [{ id: "t1", name: "1", areaId: "gone" }], pieces: [] };
    expect(sections(lost, []).map((part) => part.key)).toEqual(["none"]);
  });

  it("count busy and free tables for the tabs, a table off the plan as busy", () => {
    expect(counts(plan, [busy({ tableId: "t1", name: "1" }), busy({ name: "9" })])).toEqual({ all: 5, busy: 2, free: 3 });
  });
});

describe("the rooms the area tabs show", () => {
  it("lists every area, then tables in no area, then busy tables that are not on the plan", () => {
    const now = [busy({ tableId: "t2", name: "2" }), busy({ name: "9" })];
    expect(roomChoices(plan, now).map((room) => room.key)).toEqual(["in", "out", "none", "off-plan"]);
    expect(roomTiles(plan, now, "in").map((tile) => tile.now.name)).toEqual(["1", "2"]);
    expect(roomTiles(plan, now, "off-plan").map((tile) => tile.now.name)).toEqual(["9"]);
    expect(roomTiles(plan, now, "missing")).toEqual([]);
  });

  it("lists an area that has no tables yet, and skips the spare rooms when nothing is in them", () => {
    const bare: FloorPlan = { areas: [{ id: "in", name: "Inside" }], tables: [], pieces: [] };
    expect(roomChoices(bare, []).map((room) => room.key)).toEqual(["in"]);
    expect(roomChoices({ areas: [], tables: [], pieces: [] }, [])).toEqual([]);
  });
});

describe("how long a table has been busy", () => {
  it("is whole minutes, never below nothing", () => {
    const start = Date.parse("2026-12-07T12:00:00.000Z");
    expect(minutesSince("2026-12-07T12:00:00.000Z", start + 12 * 60_000 + 59_000)).toBe(12);
    expect(minutesSince("2026-12-07T12:00:00.000Z", start - 60_000)).toBe(0);
    expect(minutesSince(null, start)).toBeNull();
  });

  it("reads as minutes, then hours and minutes", () => {
    expect(sinceLabel(0)).toBe("0 min");
    expect(sinceLabel(59)).toBe("59 min");
    expect(sinceLabel(65)).toBe("1 h 05");
    expect(sinceLabel(130)).toBe("2 h 10");
    // In Chinese as the ticket on the board says it (DAN-300).
    expect(sinceLabel(3, "zh-Hant")).toBe("3 分鐘");
    expect(sinceLabel(65, "zh-Hant")).toBe("1 小時 5 分鐘");
    // The day a card's key was made (DAN-211, text 56).
    expect(keyDate("2026-12-24T06:06:00Z")).toBe("24 Dec 2026, 06:06");
    expect(keyDate("2026-12-24T06:06:00Z", "zh-Hant")).toBe("2026年12月24日 06:06");
  });
});

describe("the collection orders beside the tables", () => {
  it("are those not collected or cancelled yet, or still to pay, oldest first", () => {
    const orders = [
      order({ id: "late", number: 4, createdAt: "2026-12-07T12:30:00.000Z" }),
      order({ id: "early", number: 2, createdAt: "2026-12-07T12:10:00.000Z", status: "ready" }),
      order({ id: "done", number: 3, status: "completed" }),
      order({ id: "done-due", number: 5, createdAt: "2026-12-07T12:20:00.000Z", status: "completed", payment: { method: "at_shop", status: "due" } }),
      order({ id: "off", number: 6, status: "cancelled" }),
      order({ id: "table", number: 7, fulfilment: "eat_in", table: "5" }),
    ];
    expect(openCollection(orders).map((entry) => entry.id)).toEqual(["early", "done-due", "late"]);
  });
});

describe("the live bar", () => {
  it("counts the board's columns, the busy tables, what is to pay at them and the collection orders", () => {
    const orders = [
      order({ id: "a", status: "new" }),
      order({ id: "b", status: "preparing" }),
      order({ id: "c", status: "preparing", fulfilment: "eat_in", table: "1" }),
      order({ id: "d", status: "ready" }),
      order({ id: "e", status: "cancelled" }),
    ];
    const now = [busy({ tableId: "t1", name: "1", toPayPence: 900 }), busy({ name: "9", toPayPence: 300 })];
    expect(liveNow(plan, now, orders)).toEqual({ newOrders: 1, preparing: 2, ready: 1, busy: 2, tables: 5, toPayPence: 1200, collection: 3 });
  });
});

describe("moving a table's orders", () => {
  it("goes to the plan's other tables, free ones first", () => {
    const now = [busy({ tableId: "t1", name: "1" }), busy({ tableId: "t3", name: "3" })];
    expect(moveTargets(plan, now, " 1 ").map(({ table, busy: taken }) => [table.name, taken])).toEqual([
      ["2", false],
      ["Bar", false],
      ["3", true],
    ]);
  });
});

describe("editing the plan", () => {
  it("adds tables as the QR codes take them, to an area, and says which were there already", () => {
    const { plan: next, added, already } = addTables(plan, "1-3, 5, bar", "out");
    expect(added).toEqual(["5"]);
    expect(already).toEqual(["1", "2", "3", "bar"]);
    expect(next.tables.slice(4)).toEqual([{ id: expect.stringMatching(/^t[a-z0-9]+$/), name: "5", areaId: "out", place: null }]);
    // The plan it was given is left as it was.
    expect(plan.tables).toHaveLength(4);
  });

  it("refuses more than 200 tables", () => {
    const full: FloorPlan = { areas: [], tables: Array.from({ length: 199 }, (_, at) => ({ id: `t${at}`, name: `T${at}`, areaId: null })), pieces: [] };
    expect(addTables(full, "A1", null).added).toEqual(["A1"]);
    let refused: unknown = null;
    try {
      addTables(full, "A1, A2", null);
    } catch (caught) {
      refused = caught;
    }
    expect(isDanError(refused) && refused.code).toBe("too_many_tables");
  });

  it("takes an area off and keeps its tables, in no area", () => {
    const next = removeArea(plan, "in");
    expect(next.areas.map((area) => area.id)).toEqual(["out"]);
    expect(next.tables.filter((table) => table.areaId === null).map((table) => table.name)).toEqual(["1", "2", "Bar"]);
  });

  it("removing an area drops its pieces and keeps its tables' places (DAN-155)", () => {
    const place = { x: 100, y: 100, width: 120, length: 120, round: false };
    const laid: FloorPlan = {
      ...plan,
      tables: plan.tables.map((table) => (table.id === "t1" ? { ...table, place } : table)),
      pieces: [
        { id: "pbar", areaId: "in", label: "Bar", x: 0, y: 0, width: 320, length: 120 },
        { id: "pdoor", areaId: "out", label: null, x: 0, y: 0, width: 100, length: 40 },
      ],
    };
    const next = removeArea(laid, "in");
    expect(next.pieces.map((piece) => piece.id)).toEqual(["pdoor"]);
    expect(next.tables.find((table) => table.id === "t1")).toEqual({ id: "t1", name: "1", areaId: null, place });
  });

  it("lists the room for no area when a piece is there, even with every table in an area (DAN-155)", () => {
    const tidy: FloorPlan = { areas: [{ id: "in", name: "Inside" }], tables: [{ id: "t1", name: "1", areaId: "in" }], pieces: [] };
    expect(roomChoices(tidy, []).map((room) => room.key)).toEqual(["in"]);
    const door = { id: "pdoor", areaId: null, label: "Door", x: 0, y: 0, width: 100, length: 40 };
    expect(roomChoices({ ...tidy, pieces: [door] }, []).map((room) => room.key)).toEqual(["in", "none"]);
    expect(roomChoices({ ...tidy, pieces: [{ ...door, areaId: "gone" }] }, []).map((room) => room.key)).toEqual(["in", "none"]);
  });

  it("sends the layout from the layout editor, and none from the tables editor (DAN-155)", () => {
    const place = { x: 100, y: 200, width: 120, length: 90, round: true };
    const laid: FloorPlan = {
      areas: [{ id: "in", name: "Inside" }],
      tables: [
        { id: "t1", name: "1", areaId: "in", place },
        { id: "t2", name: "2", areaId: null },
      ],
      pieces: [{ id: "pbar", areaId: "in", label: "Bar", x: 0, y: 0, width: 320, length: 120 }],
    };
    expect(planInput(laid, true)).toEqual({
      areas: [{ id: "in", name: "Inside" }],
      tables: [
        { id: "t1", name: "1", areaId: "in", place, seats: null },
        { id: "t2", name: "2", areaId: null, place: null, seats: null },
      ],
      pieces: [{ id: "pbar", areaId: "in", label: "Bar", x: 0, y: 0, width: 320, length: 120 }],
      withSeats: true,
    });
    const list = planInput(laid, false);
    expect(list.pieces).toBeNull();
    list.tables.forEach((table) => expect("place" in table).toBe(false));
  });

  it("sends seats and withSeats from the layout editor (DAN-157), and from the tables editor too, which a phone has (DAN-211, text 24)", () => {
    const seated: FloorPlan = {
      areas: [],
      tables: [
        { id: "t1", name: "1", areaId: null, seats: 4 },
        { id: "t2", name: "2", areaId: null },
      ],
      pieces: [],
    };
    const laid = planInput(seated, true);
    expect(laid.withSeats).toBe(true);
    expect(laid.tables.map((table) => (table as { seats?: number | null }).seats)).toEqual([4, null]);
    const list = planInput(seated, false);
    expect(list.withSeats).toBe(true);
    expect(list.tables.map((table) => (table as { seats?: number | null }).seats)).toEqual([4, null]);
    // Still no places and no pieces: the layout is left alone.
    expect(list.pieces).toBeNull();
    list.tables.forEach((table) => expect("place" in table).toBe(false));
  });

  it("reads seats as typed, and finds the biggest table (DAN-211, text 24)", () => {
    expect(seatsTyped("4")).toBe(4);
    expect(seatsTyped("")).toBeNull();
    expect(seatsTyped("0")).toBeNull();
    expect(seatsTyped("99")).toBe(30);
    expect(seatsTyped("１２")).toBe(12);
    expect(biggestTable({ tables: [{ id: "a", name: "1", areaId: null, seats: 2 }, { id: "b", name: "2", areaId: null, seats: 4 }, { id: "c", name: "3", areaId: null }] })).toBe(4);
    expect(biggestTable({ tables: [{ id: "c", name: "3", areaId: null }] })).toBeNull();
  });

  it("gives each table on the plan its card, in the plan's order, once its code has come", () => {
    const codes = [
      { tableId: "t3", code: "33333333", generation: 1, issuedAt: "2026-12-08T18:00:00Z" },
      { tableId: "t1", code: "11111111", generation: 2, issuedAt: "2026-12-08T18:00:00Z" },
      { tableId: "gone", code: "99999999", generation: 1, issuedAt: "2026-12-08T18:00:00Z" },
    ];
    expect(cardsOf(plan, codes).map(({ table, code }) => [table.name, code])).toEqual([
      ["1", "11111111"],
      ["3", "33333333"],
    ]);
    expect(cardsOf(EMPTY_PLAN, codes)).toEqual([]);
  });
});

describe("calls from tables (DAN-132)", () => {
  const session = (calls: TableSessionNow["calls"]): TableSessionNow => ({ id: "s", status: "open", openedBy: "guest", openedAt: "2026-12-08T12:00:00.000Z", phones: 1, calls, cardPayment: null });

  it("lists every waiting call with its table, oldest first", () => {
    const now = [
      busy({ tableId: "t2", name: "2", session: session([{ id: "b", kind: "bill", at: "2026-12-08T12:05:00.000Z" }]) }),
      busy({ tableId: "t1", name: "1", session: session([{ id: "a", kind: "water", at: "2026-12-08T12:01:00.000Z" }, { id: "c", kind: "come_over", at: "2026-12-08T12:09:00.000Z" }]) }),
      busy({ tableId: "t3", name: "3", session: session([]) }),
      // Not on the plan, or no session: no calls.
      busy({ name: "9" }),
    ];
    expect(waitingCalls(now).map((call) => [call.table, call.tableId, call.kind])).toEqual([
      ["1", "t1", "water"],
      ["2", "t2", "bill"],
      ["1", "t1", "come_over"],
    ]);
    expect(waitingCalls([])).toEqual([]);
  });

  it("rings for the calls not heard yet", () => {
    const calls = waitingCalls([busy({ tableId: "t1", name: "1", session: session([{ id: "a", kind: "water", at: "2026-12-08T12:01:00.000Z" }, { id: "b", kind: "napkins", at: "2026-12-08T12:02:00.000Z" }]) })]);
    expect(newCalls(new Set(["a"]), calls).map((call) => call.id)).toEqual(["b"]);
    expect(newCalls(new Set(["a", "b"]), calls)).toEqual([]);
  });

  it("has words for every call, in English and Chinese", () => {
    expect(TABLE_CALL_KINDS.map((kind) => copyFor("en", CALL_WORDS[kind]))).toEqual(["Water", "Cutlery", "Napkins", "Come to the table", "The bill"]);
    expect(TABLE_CALL_KINDS.map((kind) => copyFor("zh-Hant", CALL_WORDS[kind]))).toEqual(["水", "餐具", "紙巾", "請過來", "埋單"]);
  });
});

describe("a guest paying by card (DAN-146)", () => {
  const card = { by: { number: 2, name: "" }, since: "2026-12-09T12:00:00.000Z", until: "2026-12-09T12:07:00.000Z" };
  const session = (cardPayment: TableSessionNow["cardPayment"]): TableSessionNow => ({ id: "s", status: "open", openedBy: "guest", openedAt: "2026-12-09T11:30:00.000Z", phones: 2, calls: [], cardPayment });

  it("shows while the payment holds the cart, and not past its time", () => {
    expect(payingByCard(session(card), Date.parse("2026-12-09T12:03:00.000Z"))).toEqual(card);
    // Past its time with no word from the cloud: the cart is no longer held, so nor is the tile.
    expect(payingByCard(session(card), Date.parse("2026-12-09T12:07:00.000Z"))).toBeNull();
    expect(payingByCard(session(null), Date.parse("2026-12-09T12:03:00.000Z"))).toBeNull();
    expect(payingByCard(null, Date.parse("2026-12-09T12:03:00.000Z"))).toBeNull();
  });

  it("names the guest as the table knows them", () => {
    expect(guestName(card.by, copyFor("en", "floorGuestN"))).toBe("Guest 2");
    expect(guestName({ number: 1, name: "Ana" }, copyFor("en", "floorGuestN"))).toBe("Ana");
    expect(guestName(card.by, copyFor("zh-Hant", "floorGuestN"))).toBe("客人 2");
    expect(copyFor("en", "floorPayingByCard")).toBe("Paying by card");
    expect(copyFor("zh-Hant", "floorPayingByCard")).toBe("用卡付款中");
  });
});

describe("what the owner reads after a party is moved (DAN-211, text 52)", () => {
  const en = (key: "floorMoved" | "floorMovedBookingLeft") => copyFor("en", key);
  const zh = (key: "floorMoved" | "floorMovedBookingLeft") => copyFor("zh-Hant", key);

  it("names the new table when the whole party went", () => {
    expect(movedWords({ orders: 2, bookingLeft: null }, "1", "6", en)).toBe("Moved to table 6.");
  });

  it("says that a booking stayed, and why", () => {
    const moved = { orders: 1, bookingLeft: { number: 1, name: "Dora Lam" } };
    expect(movedWords(moved, "1", "2", en)).toBe("Moved to table 2. Dora Lam’s booking is still at table 1, because table 2 is held for another booking.");
    expect(movedWords(moved, "1", "2", zh)).toBe("已轉到 2 號枱。2 號枱已被另一個訂座預留，所以 Dora Lam 的訂座仍在 1 號枱。");
  });

  it("names a walk-in without a name by its number", () => {
    expect(movedWords({ orders: 0, bookingLeft: { number: 7, name: "" } }, "1", "2", en)).toContain("0007’s booking is still at table 1");
  });
});

describe("tables that would lose something when the shop closes (DAN-275)", () => {
  const sitting = (unsent: number): TableSessionNow => ({ id: "s", status: "open", openedBy: "guest", openedAt: "2026-12-07T12:00:00.000Z", phones: 1, calls: [], cardPayment: null, unsent });

  it("counts the tables with items not sent, and the tables that still have to pay with their sum", () => {
    const now = [
      busy({ tableId: "t1", name: "1", session: sitting(2) }),
      busy({ tableId: "t2", name: "2", session: sitting(0), toPayPence: 810 }),
      busy({ tableId: "t3", name: "3", session: sitting(1), toPayPence: 1120 }),
      busy({ name: "9" }),
    ];
    expect(tablesAtClosing(now)).toEqual({ ordering: 2, owing: 2, owingPence: 1930 });
    // A cloud from before says nothing of unsent items: only the money is named.
    expect(tablesAtClosing([busy({ name: "1", toPayPence: 810, session: { ...sitting(0), unsent: undefined } })])).toEqual({ ordering: 0, owing: 1, owingPence: 810 });
    expect(tablesAtClosing([])).toEqual({ ordering: 0, owing: 0, owingPence: 0 });
  });

  it("asks before a party is seated at a table that is still open, and offers a new bill only when nothing is owed and nobody pays", () => {
    expect(sittingQuestion(null)).toBeNull();
    expect(sittingQuestion(busy({ name: "1" }))).toBeNull();
    expect(sittingQuestion(busy({ name: "1", session: sitting(0) }))).toEqual({ canStartNew: true });
    expect(sittingQuestion(busy({ name: "1", session: sitting(0), toPayPence: 810 }))).toEqual({ canStartNew: false });
    const paying = { ...sitting(0), cardPayment: { by: { number: 1, name: "Guest 1" }, since: "2026-12-07T12:00:00.000Z", until: "2026-12-07T12:10:00.000Z" } };
    expect(sittingQuestion(busy({ name: "1", session: paying }))).toEqual({ canStartNew: false });
  });
});

describe("the party at a table now, apart from an earlier one (DAN-211, text 71)", () => {
  it("is the whole table where no earlier party left anything", () => {
    const table = busy({ name: "1", orderIds: ["a", "b"], toPayPence: 810 });
    expect(partyNow(table)).toEqual({ orderIds: ["a", "b"], toPayPence: 810, beforePence: 0, part: undefined });
    expect(partyNow({ ...table, before: null })).toEqual({ orderIds: ["a", "b"], toPayPence: 810, beforePence: 0, part: undefined });
  });

  it("leaves the earlier party's orders and debt out of its own", () => {
    const table = busy({ name: "1", orderIds: ["a", "b", "c"], totalPence: 1500, toPayPence: 1120, before: { orderIds: ["a"], toPayPence: 810 } });
    expect(partyNow(table)).toEqual({ orderIds: ["b", "c"], toPayPence: 310, beforePence: 810, part: "NOW" });
    // An earlier order that is paid and not served yet: nothing "From before" to pay, and still not this party's.
    expect(partyNow({ ...table, toPayPence: 310, before: { orderIds: ["a"], toPayPence: 0 } })).toEqual({ orderIds: ["b", "c"], toPayPence: 310, beforePence: 0, part: "NOW" });
  });
});

describe("a table's name on its tile (DAN-211, text 32)", () => {
  it("keeps the last part whole, the part that differs", () => {
    expect(tableNameParts("Window 3")).toEqual({ start: "Window", last: " 3" });
    expect(tableNameParts("Terrace 12")).toEqual({ start: "Terrace", last: " 12" });
    expect(tableNameParts("Bar-2")).toEqual({ start: "Bar", last: "-2" });
    expect(tableNameParts("\u7A97\u908A 3")).toEqual({ start: "\u7A97\u908A", last: " 3" });
  });

  it("cuts a name of one word, or one that ends in a long word, as before", () => {
    expect(tableNameParts("12")).toEqual({ start: "12", last: "" });
    expect(tableNameParts("Conservatory")).toEqual({ start: "Conservatory", last: "" });
    expect(tableNameParts("Big window")).toEqual({ start: "Big window", last: "" });
  });
});

describe("a floor plan that would take off a table guests have joined (DAN-211, text 32)", () => {
  it("names the table the cloud names, in the owner's language", () => {
    const said = "Guests are at table Window 3 now. Close the table first. Window 3 \u865F\u67B1\u73FE\u6709\u5BA2\u4EBA\uFF0C\u8ACB\u5148\u95DC\u67B1\u3002";
    expect(messageForError("table_in_use", english, said)).toBe("Guests are at table Window 3 now. Close the table first.");
    expect(messageForError("table_in_use", (key) => copyFor("zh-Hant", key), said)).toBe("Window 3 \u865F\u67B1\u73FE\u6709\u5BA2\u4EBA\uFF0C\u8ACB\u5148\u95DC\u67B1\u3002");
    expect(messageForError("table_in_use", english)).toBe("Guests are at a table now. Close the table first.");
  });
});
