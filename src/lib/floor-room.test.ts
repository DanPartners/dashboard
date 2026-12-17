import { describe, expect, it } from "vitest";
import type { FloorPiece, FloorPlan, FloorTable } from "./floor";
import { placeTables } from "./floor-layout";
import { ROOM_LENGTH, ROOM_WIDTH, clampInside, freeSpot, nextTableName, overlaps, percentOf, piecesIn, roomKeyOf, roomRects, tablesIn, type Rect } from "./floor-room";

const table = (id: string, over: Partial<FloorTable> = {}): FloorTable => ({ id, name: id, areaId: null, ...over });
const piece = (id: string, rect: Rect, areaId: string | null = null): FloorPiece => ({ id, areaId, label: null, ...rect });
const inside = (rect: Rect) => rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= ROOM_WIDTH && rect.y + rect.length <= ROOM_LENGTH;

describe("a room as rectangles (DAN-155)", () => {
  it("derives tables without a place from today's room, as squares at the same centres", () => {
    const rects = roomRects([table("1"), table("2"), table("3")]);
    const seats = placeTables(3);
    rects.forEach((rect, index) => {
      const seat = seats[index];
      expect(rect.placed).toBe(false);
      expect(rect.width).toBe(rect.length);
      expect(rect.width).toBe(Math.round((seat.size / 100) * ROOM_WIDTH));
      expect(rect.x + rect.width / 2).toBeCloseTo((seat.x / 100) * ROOM_WIDTH, 0);
      expect(rect.y + rect.length / 2).toBeCloseTo((seat.y / 100) * ROOM_LENGTH, 0);
      expect(rect.round).toBe(seat.shape === "round");
    });
  });

  it("uses a table's place as it was saved", () => {
    const place = { x: 100, y: 200, width: 180, length: 90, round: true };
    expect(roomRects([table("1", { place })])[0]).toEqual({ id: "1", ...place, placed: true });
  });

  it("moves a derived table that would sit on a placed table or a piece to a free spot", () => {
    // Table 2 alone would sit where table 1 now stands.
    const alone = roomRects([table("2")])[0];
    const onTop = { x: alone.x, y: alone.y, width: alone.width, length: alone.length, round: false };
    const rects = roomRects([table("1", { place: onTop }), table("2")]);
    expect(rects[1].x === alone.x && rects[1].y === alone.y).toBe(false);
    expect(overlaps(rects[0], rects[1])).toBe(false);
    expect(inside(rects[1])).toBe(true);

    const where = roomRects([table("1"), table("2")])[1];
    const bar = { x: where.x - 10, y: where.y - 10, width: where.width + 20, length: where.length + 20 };
    const behind = roomRects([table("1"), table("2")], [piece("bar", bar)]);
    expect(overlaps(behind[1], bar)).toBe(false);
  });

  it("keeps today's room as it is when nothing is placed", () => {
    const many = Array.from({ length: 24 }, (_, index) => table(`t${index}`));
    const rects = roomRects(many);
    const seats = placeTables(24);
    rects.forEach((rect, index) => expect(rect.x + rect.width / 2).toBeCloseTo((seats[index].x / 100) * ROOM_WIDTH, 0));
  });
});

describe("rooms of a plan", () => {
  const plan: FloorPlan = {
    areas: [{ id: "in", name: "Inside" }],
    tables: [table("1", { areaId: "in" }), table("2"), table("3", { areaId: "gone" })],
    pieces: [piece("bar", { x: 0, y: 0, width: 300, length: 100 }, "in"), piece("door", { x: 0, y: 0, width: 100, length: 100 })],
  };

  it("puts a table or piece in no area, or in an area that has gone, in the room for no area", () => {
    expect(roomKeyOf("in", plan)).toBe("in");
    expect(roomKeyOf(null, plan)).toBe("none");
    expect(roomKeyOf("gone", plan)).toBe("none");
    expect(tablesIn(plan, "none").map((entry) => entry.id)).toEqual(["2", "3"]);
    expect(piecesIn(plan, "in").map((entry) => entry.id)).toEqual(["bar"]);
    expect(piecesIn(plan, "none").map((entry) => entry.id)).toEqual(["door"]);
  });
});

describe("free spots", () => {
  it("starts in the middle of an empty room", () => {
    expect(freeSpot({ width: 120, length: 120 }, [])).toEqual({ x: 740, y: 440 });
  });

  it("finds the nearest spot that overlaps nothing, inside the room", () => {
    const middle = { x: 600, y: 300, width: 400, length: 400 };
    const spot = freeSpot({ width: 120, length: 120 }, [middle]);
    const rect = { ...spot, width: 120, length: 120 };
    expect(overlaps(rect, middle)).toBe(false);
    expect(inside(rect)).toBe(true);
    expect(Math.hypot(rect.x + 60 - 800, rect.y + 60 - 500)).toBeLessThan(400);
  });

  it("stays inside the room near an edge, and gives back the place asked for when the room is full", () => {
    const corner = freeSpot({ width: 200, length: 200 }, [], { x: 0, y: 0 });
    expect(corner).toEqual({ x: 0, y: 0 });
    const full = { x: 0, y: 0, width: ROOM_WIDTH, length: ROOM_LENGTH };
    expect(freeSpot({ width: 100, length: 100 }, [full], { x: 300, y: 300 })).toEqual({ x: 250, y: 250 });
  });
});

describe("table names", () => {
  it("names the next table after the highest number", () => {
    expect(nextTableName([])).toBe("1");
    expect(nextTableName(["1", "2", "5", "Bar"])).toBe("6");
  });

  it("names a copy after the one copied, skipping names in use, whatever the case", () => {
    expect(nextTableName(["A1"], "A1")).toBe("A2");
    expect(nextTableName(["5", "6"], "5")).toBe("7");
    expect(nextTableName(["a2", "A1"], "A1")).toBe("A3");
    expect(nextTableName(["Bar"], "Bar")).toBe("Bar 2");
    expect(nextTableName(["09"], "09")).toBe("10");
  });

  it("keeps to 10 characters", () => {
    expect(nextTableName(["Window 999"], "Window 999").length).toBeLessThanOrEqual(10);
  });
});

describe("drawing", () => {
  it("turns a rectangle into percentages of the room", () => {
    expect(percentOf({ x: 160, y: 100, width: 320, length: 200 })).toEqual({ left: "10%", top: "10%", width: "20%", height: "20%" });
  });

  it("keeps a rectangle inside the room, in whole units, each side at least 30", () => {
    expect(clampInside({ x: 1590.4, y: -5, width: 10, length: 2000 })).toEqual({ x: 1570, y: 0, width: 30, length: ROOM_LENGTH });
  });
});
