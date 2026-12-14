import { describe, expect, it } from "vitest";
import type { FloorPlan, FloorTable } from "./floor";
import { MAX_UNDO, addPiece, addTable, change, changed, copyOf, nudge, remove, rename, setLabel, setRect, setRound, startDraft, undo } from "./floor-draft";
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
    const start = startDraft(plan).plan;
    const copied = copyOf(start, { kind: "table", id: "2" })!;
    const copy = copied.plan.tables.find((entry) => entry.id === copied.id)!;
    const source = placeOf(start, "2");
    expect(copy.name).toBe("4");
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
    const at = { x: 100, y: 100, width: 50, length: 50 };
    expect(nudge(at, "ArrowRight", false)).toEqual({ ...at, x: 105 });
    expect(nudge(at, "ArrowUp", true)).toEqual({ ...at, y: 75 });
    expect(nudge({ ...at, x: 2 }, "ArrowLeft", true)).toEqual({ ...at, x: 0 });
    expect(nudge({ ...at, y: ROOM_LENGTH - 52 }, "ArrowDown", false)).toEqual({ ...at, y: ROOM_LENGTH - 50 });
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
