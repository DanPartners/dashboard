import { describe, expect, it } from "vitest";
import type { FloorPlan, FloorTable } from "./floor";
import { MAX_UNDO, addPiece, addTable, arrowStep, boundsOf, boxOf, change, changed, copyOf, lineUp, moveMany, pickedBy, rectIn, remove, removeMany, rename, setLabel, setRect, setRound, setSeats, shifted, spaceOut, startDraft, undo, type PieceRef } from "./floor-draft";
import { MAX_PIECES, ROOM_LENGTH, ROOM_WIDTH, overlaps, roomRects, type Rect } from "./floor-room";

const table = (id: string, over: Partial<FloorTable> = {}): FloorTable => ({ id, name: id, areaId: "in", ...over });
const plan: FloorPlan = {
  areas: [{ id: "in", name: "Inside" }],
  tables: [table("1"), table("2"), table("3", { areaId: null })],
  pieces: [{ id: "pbar", areaId: "in", label: "Bar", x: 1200, y: 100, width: 320, length: 120 }],
};
const inside = (rect: Rect) => rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= ROOM_WIDTH && rect.y + rect.length <= ROOM_LENGTH;
const placeOf = (of: FloorPlan, id: string) => of.tables.find((entry) => entry.id === id)!.place!;

describe("the layout draft (DAN-155)", () => {
  it("gives every table a place when the editor opens, where the room drew it", () => {
    const draft = startDraft(plan);
    const drawn = roomRects(plan.tables.filter((entry) => entry.areaId === "in"), plan.pieces);
    expect(placeOf(draft.plan, "1")).toEqual({ x: drawn[0].x, y: drawn[0].y, width: drawn[0].width, length: drawn[0].length, round: drawn[0].round });
    expect(draft.plan.tables.every((entry) => entry.place)).toBe(true);
    expect(draft.past).toEqual([]);
    expect(changed(draft, plan)).toBe(false);
  });

  it("undoes up to 100 changes, one at a time", () => {
    let draft = startDraft(plan);
    for (let step = 1; step <= MAX_UNDO + 1; step++) draft = change(draft, setRect(draft.plan, { kind: "piece", id: "pbar" }, { x: step, y: 100, width: 320, length: 120 }));
    expect(draft.past).toHaveLength(MAX_UNDO);
    draft = undo(draft);
    expect(draft.plan.pieces[0].x).toBe(MAX_UNDO);
    for (let step = 0; step < MAX_UNDO; step++) draft = undo(draft);
    expect(draft.past).toEqual([]);
    expect(undo(draft)).toBe(draft);
  });

  it("does not count a change that changes nothing", () => {
    const draft = startDraft(plan);
    expect(change(draft, { ...draft.plan })).toBe(draft);
  });

  it("adds a table with the next number, square, 120 by 120, in a free spot of the room", () => {
    const draft = startDraft({ ...plan, tables: [table("1"), table("2")] });
    const added = addTable(draft.plan, "in")!;
    const fresh = added.plan.tables.find((entry) => entry.id === added.id)!;
    expect(fresh).toMatchObject({ name: "3", areaId: "in", place: { width: 120, length: 120, round: false } });
    expect(added.id).toMatch(/^t[a-z0-9]+$/);
    for (const other of [...draft.plan.tables.map((entry) => entry.place!), ...draft.plan.pieces]) expect(overlaps(fresh.place!, other)).toBe(false);
    expect(inside(fresh.place!)).toBe(true);
  });

  it("adds a piece 320 by 120 with no label, in the room's area", () => {
    const added = addPiece(startDraft(plan).plan, "none")!;
    const fresh = added.plan.pieces.find((entry) => entry.id === added.id)!;
    expect(fresh).toMatchObject({ areaId: null, label: null, width: 320, length: 120 });
    expect(added.id).toMatch(/^p[a-z0-9]+$/);
    expect(inside(fresh)).toBe(true);
  });

  it("copies a table beside it with the next free name, and a piece with its label", () => {
    const start = setSeats(startDraft(plan).plan, "2", 6);
    const copied = copyOf(start, { kind: "table", id: "2" })!;
    const copy = copied.plan.tables.find((entry) => entry.id === copied.id)!;
    const source = placeOf(start, "2");
    expect(copy.name).toBe("4");
    expect(copy.seats).toBe(6);
    expect(copy.areaId).toBe("in");
    expect(copy.place).toMatchObject({ width: source.width, length: source.length, round: source.round });
    expect(overlaps(copy.place!, source)).toBe(false);

    const bar = copyOf(start, { kind: "piece", id: "pbar" })!;
    const barCopy = bar.plan.pieces.find((entry) => entry.id === bar.id)!;
    expect(barCopy).toMatchObject({ label: "Bar", areaId: "in", width: 320, length: 120 });
    expect(overlaps(barCopy, start.pieces[0])).toBe(false);
  });

  it("takes a table or a piece off", () => {
    const start = startDraft(plan).plan;
    expect(remove(start, { kind: "table", id: "2" }).tables.map((entry) => entry.id)).toEqual(["1", "3"]);
    expect(remove(start, { kind: "piece", id: "pbar" }).pieces).toEqual([]);
  });

  it("refuses a second table of the same name, or a name a new order would not take", () => {
    const start = startDraft({ ...plan, tables: [table("t1", { name: "A1" }), table("t2", { name: "B1" })] }).plan;
    expect(rename(start, "t2", "a1")).toBe("same_table");
    expect(rename(start, "t2", " a  1 ")).not.toBe("same_table");
    expect(rename(start, "t2", "<b>")).toBe("bad_table");
    expect(rename(start, "t2", "")).toBe("bad_table");
    expect(rename(start, "t2", "Window 1234")).toBe("bad_table");
    const renamed = rename(start, "t2", "  Window   2 ") as FloorPlan;
    expect(renamed.tables[1].name).toBe("Window 2");
    expect((rename(start, "t1", "a1") as FloorPlan).tables[0].name).toBe("a1");
    expect((rename(start, "t2", "窗口 2") as FloorPlan).tables[1].name).toBe("窗口 2");
  });

  it("turns a table round or square", () => {
    const start = startDraft(plan).plan;
    expect(placeOf(setRound(start, "1", true), "1").round).toBe(true);
    expect(placeOf(setRound(start, "1", false), "1").round).toBe(false);
  });

  it("sets, clamps and clears seats, and undo through change brings the old seats back (DAN-157)", () => {
    const draft = startDraft(plan);
    const seatsOf = (at: FloorPlan) => at.tables.find((table) => table.id === "1")?.seats ?? null;
    const four = change(draft, setSeats(draft.plan, "1", 4));
    expect(seatsOf(four.plan)).toBe(4);
    expect(changed(four, plan)).toBe(true);
    expect(seatsOf(setSeats(four.plan, "1", 0))).toBe(1);
    expect(seatsOf(setSeats(four.plan, "1", 45))).toBe(30);
    expect(seatsOf(setSeats(four.plan, "1", 3.6))).toBe(4);
    expect(seatsOf(setSeats(four.plan, "1", Number.NaN))).toBeNull();
    const cleared = change(four, setSeats(four.plan, "1", null));
    expect(seatsOf(cleared.plan)).toBeNull();
    expect(seatsOf(undo(cleared).plan)).toBe(4);
    expect(seatsOf(undo(four).plan)).toBeNull();
  });

  it("tidies a label and drops an empty one", () => {
    const start = startDraft(plan).plan;
    expect(setLabel(start, "pbar", "  Bar   one ").pieces[0].label).toBe("Bar one");
    expect(setLabel(start, "pbar", "   ").pieces[0].label).toBeNull();
    expect(setLabel(start, "pbar", "x".repeat(40)).pieces[0].label).toHaveLength(24);
  });

  it("keeps a table's shape when it is moved, and every rectangle inside the room", () => {
    const start = setRound(startDraft(plan).plan, "1", true);
    const moved = setRect(start, { kind: "table", id: "1" }, { x: 1590, y: -20, width: 100, length: 100 });
    expect(placeOf(moved, "1")).toEqual({ x: 1500, y: 0, width: 100, length: 100, round: true });
  });

  it("nudges by 5, or 25 with Shift, and stays in the room", () => {
    expect(arrowStep("ArrowRight", false)).toEqual({ dx: 5, dy: 0 });
    expect(arrowStep("ArrowUp", true)).toEqual({ dx: 0, dy: -25 });
    const table = { kind: "table" as const, id: "1" };
    const near = setRect(startDraft(plan).plan, table, { x: 2, y: ROOM_LENGTH - 52, width: 50, length: 50 });
    const left = arrowStep("ArrowLeft", true);
    expect(placeOf(moveMany(near, [table], left.dx, left.dy), "1")).toMatchObject({ x: 0, y: ROOM_LENGTH - 52 });
    const down = arrowStep("ArrowDown", false);
    expect(placeOf(moveMany(near, [table], down.dx, down.dy), "1")).toMatchObject({ x: 2, y: ROOM_LENGTH - 50 });
  });

  it("says when the draft differs from what was saved", () => {
    const draft = startDraft(plan);
    const moved = change(draft, setRect(draft.plan, { kind: "piece", id: "pbar" }, { x: 0, y: 0, width: 320, length: 120 }));
    expect(changed(moved, plan)).toBe(true);
    expect(changed(undo(moved), plan)).toBe(false);
  });

  it("stops adding at 200 tables and 100 pieces", () => {
    const full: FloorPlan = {
      areas: [],
      tables: Array.from({ length: 200 }, (_, at) => table(`t${at}`, { name: String(at + 1), areaId: null, place: { x: 0, y: 0, width: 30, length: 30, round: false } })),
      pieces: Array.from({ length: MAX_PIECES }, (_, at) => ({ id: `p${at}`, areaId: null, label: null, x: 0, y: 0, width: 30, length: 30 })),
    };
    expect(addTable(full, "none")).toBeNull();
    expect(copyOf(full, { kind: "table", id: "t0" })).toBeNull();
    expect(addPiece(full, "none")).toBeNull();
    expect(copyOf(full, { kind: "piece", id: "p0" })).toBeNull();
  });
});

describe("several pieces at once (DAN-156)", () => {
  const at = (x: number, y: number, width = 100, length = 100) => ({ x, y, width, length, round: false });
  const room: FloorPlan = {
    areas: [{ id: "in", name: "Inside" }],
    tables: [table("1", { place: at(100, 100) }), table("2", { place: at(400, 150, 120, 80) }), table("3", { place: at(900, 120) })],
    pieces: [{ id: "pbar", areaId: "in", label: "Bar", x: 1200, y: 700, width: 320, length: 120 }],
  };
  const t1: PieceRef = { kind: "table", id: "1" };
  const t2: PieceRef = { kind: "table", id: "2" };
  const t3: PieceRef = { kind: "table", id: "3" };
  const bar: PieceRef = { kind: "piece", id: "pbar" };
  const three = [t1, t2, t3];

  it("reads where a table or piece stands", () => {
    expect(rectIn(room, t2)).toEqual({ x: 400, y: 150, width: 120, length: 80 });
    expect(rectIn(room, bar)).toEqual({ x: 1200, y: 700, width: 320, length: 120 });
    expect(rectIn(room, { kind: "table", id: "gone" })).toBeNull();
  });

  it("makes a box from two corners dragged either way", () => {
    expect(boxOf({ x: 500, y: 300 }, { x: 100, y: 50 })).toEqual({ x: 100, y: 50, width: 400, length: 250 });
  });

  it("picks everything the box touches, and nothing for a box on bare floor", () => {
    const items = [t1, t2, t3, bar].map((ref) => ({ ref, rect: rectIn(room, ref)! }));
    expect(pickedBy(boxOf({ x: 150, y: 0 }, { x: 410, y: 160 }), items)).toEqual([t1, t2]);
    expect(pickedBy(boxOf({ x: 600, y: 500 }, { x: 700, y: 600 }), items)).toEqual([]);
  });

  it("knows the outline of a group", () => {
    expect(boundsOf([rectIn(room, t1)!, rectIn(room, t2)!])).toEqual({ x: 100, y: 100, width: 420, length: 130 });
  });

  it("stops a group at the room's edge as a whole, in whole units", () => {
    const rects = three.map((ref) => rectIn(room, ref)!);
    expect(shifted(rects, -500, 10.6)).toEqual({ dx: -100, dy: 11 });
    expect(shifted(rects, 1000, -1000)).toEqual({ dx: 600, dy: -100 });
  });

  it("moves a group together, keeping the gaps between them", () => {
    const moved = moveMany(room, [t1, t2], 50, -20);
    expect(rectIn(moved, t1)).toEqual({ x: 150, y: 80, width: 100, length: 100 });
    expect(rectIn(moved, t2)).toEqual({ x: 450, y: 130, width: 120, length: 80 });
    expect(rectIn(moved, t3)).toEqual(rectIn(room, t3));
    const stopped = moveMany(room, [t1, t2], -500, 0);
    expect(rectIn(stopped, t1)!.x).toBe(0);
    expect(rectIn(stopped, t2)!.x).toBe(300);
    expect(moved.tables.find((entry) => entry.id === "1")!.place!.round).toBe(false);
  });

  it("lines a group up with its own outline", () => {
    const left = lineUp(room, three, "left");
    expect(three.map((ref) => rectIn(left, ref)!.x)).toEqual([100, 100, 100]);
    const right = lineUp(room, three, "right");
    expect(three.map((ref) => rectIn(right, ref)!.x + rectIn(right, ref)!.width)).toEqual([1000, 1000, 1000]);
    const centre = lineUp(room, three, "centre");
    expect(three.map((ref) => rectIn(centre, ref)!.x)).toEqual([500, 490, 500]);
    const top = lineUp(room, three, "top");
    expect(three.map((ref) => rectIn(top, ref)!.y)).toEqual([100, 100, 100]);
    const bottom = lineUp(room, three, "bottom");
    expect(three.map((ref) => rectIn(bottom, ref)!.y + rectIn(bottom, ref)!.length)).toEqual([230, 230, 230]);
    const middle = lineUp(room, three, "middle");
    expect(three.map((ref) => rectIn(middle, ref)!.y)).toEqual([115, 125, 115]);
  });

  it("spaces three or more evenly, the first and last staying put", () => {
    const across = spaceOut(room, three, "across");
    expect(rectIn(across, t1)!.x).toBe(100);
    expect(rectIn(across, t3)!.x).toBe(900);
    // 900 units from 100 to 1000, 320 of tables: two gaps of 290.
    expect(rectIn(across, t2)!.x).toBe(490);
    expect(rectIn(across, t2)!.y).toBe(150);
    const shuffled = spaceOut(room, [t3, t1, t2], "across");
    expect(rectIn(shuffled, t2)!.x).toBe(490);
    expect(spaceOut(room, [t1, t2], "across")).toBe(room);
    const down = spaceOut(room, three, "down");
    // In order down: 1 (100..200), 3 (120..220), 2 (150..230): 130 units for 280 of tables, so they overlap by 75.
    expect(rectIn(down, t1)!.y).toBe(100);
    expect(rectIn(down, t2)!.y).toBe(150);
    expect(rectIn(down, t3)!.y).toBe(125);
  });

  it("deletes a group but keeps tables with open orders, saying how many", () => {
    const result = removeMany(room, [t1, t2, bar], new Set(["2"]));
    expect(result.kept).toBe(1);
    expect(result.plan.tables.map((entry) => entry.id)).toEqual(["2", "3"]);
    expect(result.plan.pieces).toEqual([]);
  });
});
