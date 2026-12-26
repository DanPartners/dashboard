import { describe, expect, it } from "vitest";
import { ROOM_LENGTH, ROOM_WIDTH } from "./floor-room";
import { clampMove, constrain, marksOn, resized, snapDistance, snapMove, snapPixels, snapResize } from "./floor-snap";

const rect = (x: number, y: number, width: number, length: number) => ({ x, y, width, length });

describe("snapping a piece that is moved (DAN-155)", () => {
  const other = rect(100, 0, 100, 100);

  it("snaps a left edge to another piece's left edge within the distance, with a guide", () => {
    const snapped = snapMove(rect(104, 300, 60, 60), [other], 6);
    expect(snapped.rect).toEqual(rect(100, 300, 60, 60));
    expect(snapped.guides).toEqual([{ axis: "x", at: 100, from: 0, to: 360 }]);
    expect(snapped.gaps).toEqual([]);
  });

  it("does not snap past the distance", () => {
    const snapped = snapMove(rect(107, 300, 60, 60), [other], 6);
    expect(snapped.rect).toEqual(rect(107, 300, 60, 60));
    expect(snapped.guides).toEqual([]);
  });

  it("snaps centres and to the room's edges and centre lines", () => {
    const middle = snapMove(rect(753, 200, 100, 100), [], 6);
    expect(middle.rect.x).toBe(750);
    expect(middle.guides).toContainEqual({ axis: "x", at: ROOM_WIDTH / 2, from: 0, to: ROOM_LENGTH });
    expect(snapMove(rect(1497, 200, 100, 100), [], 6).rect.x).toBe(1500);
  });

  it("prefers an edge to a centre when both are as near", () => {
    // Its top is 4 below the other's top, its bottom 4 above the other's middle.
    expect(snapMove(rect(303, 104, 50, 42), [rect(100, 100, 100, 100)], 6).rect).toEqual(rect(303, 100, 50, 42));
  });

  it("snaps across and down separately", () => {
    const snapped = snapMove(rect(204, 472, 50, 50), [rect(100, 100, 100, 100)], 6);
    expect(snapped.rect).toEqual(rect(200, 475, 50, 50));
    expect(snapped.guides).toContainEqual({ axis: "x", at: 200, from: 100, to: 525 });
    expect(snapped.guides).toContainEqual({ axis: "y", at: ROOM_LENGTH / 2, from: 0, to: ROOM_WIDTH });
  });

  it("snaps to the middle of two pieces in a row, with the two gaps marked", () => {
    const snapped = snapMove(rect(197, 0, 100, 100), [rect(0, 0, 100, 100), rect(400, 0, 100, 100)], 6);
    expect(snapped.rect.x).toBe(200);
    expect(snapped.gaps).toEqual([
      { axis: "x", from: 100, to: 200, at: 50 },
      { axis: "x", from: 300, to: 400, at: 50 },
    ]);
  });

  it("snaps to a gap the row already has", () => {
    const snapped = snapMove(rect(298, 0, 100, 100), [rect(0, 0, 100, 100), rect(150, 0, 100, 100)], 6);
    expect(snapped.rect.x).toBe(300);
    expect(snapped.gaps).toHaveLength(2);
    expect(snapped.gaps).toContainEqual({ axis: "x", from: 100, to: 150, at: 50 });
    expect(snapped.gaps).toContainEqual({ axis: "x", from: 250, to: 300, at: 50 });
  });

  it("snaps down to equal gaps in a column too", () => {
    const snapped = snapMove(rect(0, 197, 100, 100), [rect(0, 0, 100, 100), rect(0, 400, 100, 100)], 6);
    expect(snapped.rect.y).toBe(200);
    expect(snapped.gaps).toContainEqual({ axis: "y", from: 100, to: 200, at: 50 });
  });

  it("ignores pieces that are not in the same row for gaps", () => {
    const snapped = snapMove(rect(197, 0, 100, 100), [rect(0, 0, 100, 100), rect(400, 600, 100, 100)], 6);
    expect(snapped.rect.x).toBe(197);
    expect(snapped.gaps).toEqual([]);
  });

  it("keeps the piece inside the room, in whole units", () => {
    expect(clampMove(rect(-20.4, 990, 100, 100))).toEqual(rect(0, 900, 100, 100));
    expect(snapMove(rect(1550, -3, 100, 100), [], 6).rect).toEqual(rect(1500, 0, 100, 100));
  });
});

describe("snapping a piece that is resized", () => {
  it("snaps the size to another piece's, with the two sizes marked", () => {
    const other = rect(0, 0, 120, 80);
    const snapped = snapResize(rect(500, 500, 100, 100), "e", 18, 0, [other], 6);
    expect(snapped.rect).toEqual(rect(500, 500, 120, 100));
    expect(snapped.sizes).toEqual([
      { rect: other, side: "width" },
      { rect: rect(500, 500, 120, 100), side: "width" },
    ]);
  });

  it("snaps a pulled edge to the room's edge and another piece's edge", () => {
    const wall = snapResize(rect(1400, 500, 100, 100), "e", 96, 0, [], 6);
    expect(wall.rect).toEqual(rect(1400, 500, 200, 100));
    expect(wall.guides).toContainEqual({ axis: "x", at: ROOM_WIDTH, from: 0, to: ROOM_LENGTH });
    const bar = rect(0, 300, 400, 100);
    const top = snapResize(rect(500, 600, 100, 100), "n", 0, -197, [bar], 6);
    expect(top.rect).toEqual(rect(500, 400, 100, 300));
    expect(top.guides).toContainEqual({ axis: "y", at: 400, from: 0, to: 600 });
  });

  it("moves only the pulled edges", () => {
    const snapped = snapResize(rect(500, 500, 100, 100), "sw", -40, 40, [], 6);
    expect(snapped.rect).toEqual(rect(460, 500, 140, 140));
  });

  it("keeps the smallest side and the room when resizing", () => {
    const start = rect(100, 100, 200, 200);
    expect(resized(start, "w", 5000, 0)).toEqual(rect(270, 100, 30, 200));
    expect(resized(start, "se", 5000, 5000)).toEqual(rect(100, 100, ROOM_WIDTH - 100, ROOM_LENGTH - 100));
    expect(resized(start, "nw", -5000, -5000)).toEqual(rect(0, 0, 300, 300));
    expect(snapResize(start, "n", 0, 5000, [], 6).rect).toEqual(rect(100, 270, 200, 30));
  });
});

describe("the snap distance", () => {
  it("turns 6 screen pixels into units for the room's width on screen", () => {
    expect(snapDistance(800)).toBe(12);
    expect(snapDistance(1600, 6)).toBe(6);
  });
});

describe("the snap under a mouse and under a finger (DAN-305)", () => {
  it("is 6 pixels to catch and 8 to let go under a mouse, 10 and 12 under a finger", () => {
    expect(snapPixels("mouse")).toEqual({ catch: 6, letGo: 8 });
    expect(snapPixels("touch")).toEqual({ catch: 10, letGo: 12 });
    expect(snapPixels("pen")).toEqual({ catch: 6, letGo: 8 });
  });

  it("is the same on the screen at every zoom", () => {
    // A room 800 pixels across, shown twice as large: 6 pixels are half as many units.
    expect(snapDistance(800 * 2)).toBe(snapDistance(800) / 2);
  });
});

describe("a snap that holds a little longer than it catches (DAN-305)", () => {
  const other = rect(100, 0, 100, 100);

  it("does not catch between the two distances", () => {
    const free = snapMove(rect(107, 300, 60, 60), [other], 6, { release: 8 });
    expect(free.rect.x).toBe(107);
    expect(free.held).toEqual({ x: null, y: null });
  });

  it("holds what it caught until the pointer is past the larger distance, then follows the pointer", () => {
    const caught = snapMove(rect(104, 300, 60, 60), [other], 6, { release: 8 });
    expect(caught.rect.x).toBe(100);
    expect(caught.held.x).toBe(100);
    // The pointer says 107: past 6, inside 8. Still held.
    const still = snapMove(rect(107, 300, 60, 60), [other], 6, { release: 8, held: caught.held });
    expect(still.rect.x).toBe(100);
    expect(still.guides).toHaveLength(1);
    // The pointer says 109: let go, and the piece is where the pointer is.
    const gone = snapMove(rect(109, 300, 60, 60), [other], 6, { release: 8, held: still.held });
    expect(gone.rect.x).toBe(109);
    expect(gone.held.x).toBeNull();
    expect(gone.guides).toEqual([]);
  });

  it("holds a pulled edge the same way", () => {
    const bar = rect(0, 300, 400, 100);
    const caught = snapResize(rect(500, 600, 100, 100), "n", 0, -196, [bar], 6, { release: 8 });
    expect(caught.rect.y).toBe(400);
    const still = snapResize(rect(500, 600, 100, 100), "n", 0, -193, [bar], 6, { release: 8, held: caught.held });
    expect(still.rect.y).toBe(400);
    const gone = snapResize(rect(500, 600, 100, 100), "n", 0, -190, [bar], 6, { release: 8, held: still.held });
    expect(gone.rect.y).toBe(410);
  });
});

describe("Shift while moving or resizing (DAN-305)", () => {
  it("keeps a move to the way it went further, after the first 4 pixels", () => {
    expect(constrain(3, 1, 4)).toEqual({ dx: 3, dy: 1, axis: null });
    expect(constrain(40, 12, 4)).toEqual({ dx: 40, dy: 0, axis: "x" });
    expect(constrain(-5, 30, 4)).toEqual({ dx: 0, dy: 30, axis: "y" });
  });

  it("snaps only along the way it moves", () => {
    // Moving across: the top is 3 from the other's top and stays there.
    const snapped = snapMove(rect(304, 103, 50, 50), [rect(100, 100, 100, 100), rect(300, 500, 80, 80)], 6, { lock: "x" });
    expect(snapped.rect).toEqual(rect(300, 103, 50, 50));
  });

  it("keeps the proportions when a corner is pulled", () => {
    const snapped = snapResize(rect(500, 500, 200, 100), "se", 100, 10, [], 6, { keep: true });
    expect(snapped.rect).toEqual(rect(500, 500, 300, 150));
    const up = snapResize(rect(500, 500, 200, 100), "nw", -100, 0, [], 6, { keep: true });
    expect(up.rect).toEqual(rect(400, 450, 300, 150));
  });

  it("keeps the proportions inside the room and above the smallest side", () => {
    expect(snapResize(rect(1300, 800, 200, 100), "se", 5000, 5000, [], 6, { keep: true }).rect).toEqual(rect(1300, 800, 300, 150));
    expect(snapResize(rect(500, 500, 200, 100), "se", -5000, -5000, [], 6, { keep: true }).rect).toEqual(rect(500, 500, 60, 30));
  });

  it("still snaps the side that leads, and the other follows", () => {
    const other = rect(0, 0, 300, 80);
    const snapped = snapResize(rect(500, 500, 200, 100), "se", 96, 0, [other], 6, { keep: true });
    expect(snapped.rect).toEqual(rect(500, 500, 300, 150));
    expect(snapped.sizes).toHaveLength(2);
  });
});

describe("the marks on a guide (DAN-305)", () => {
  it("marks the corners of each piece whose edge is on the line, and the middle of one whose centre is", () => {
    const guide = { axis: "x" as const, at: 100, from: 0, to: 360 };
    expect(marksOn(guide, [rect(100, 0, 100, 100), rect(100, 300, 60, 60), rect(70, 500, 60, 40), rect(900, 0, 50, 50)])).toEqual([0, 100, 300, 360, 520]);
  });
});
