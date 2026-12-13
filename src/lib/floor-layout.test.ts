import { describe, expect, it } from "vitest";
import { ROOM_ASPECT, placeBeside, placeTables, tableBrief, type Seat } from "./floor-layout";

/** Space between two seats, in percent of the room's width. Negative means they overlap. */
function gap(a: Seat, b: Seat): number {
  const dx = a.x - b.x;
  const dy = (a.y - b.y) / ROOM_ASPECT;
  return Math.hypot(dx, dy) - (a.size + b.size) / 2;
}

describe("the room derived for a floor plan", () => {
  it("gives every table a seat, and the same list the same seats", () => {
    for (let count = 0; count <= 36; count++) expect(placeTables(count)).toHaveLength(count);
    expect(placeTables(12)).toEqual(placeTables(12));
  });

  it("keeps the tables on the room and clear of each other", () => {
    for (let count = 1; count <= 36; count++) {
      const seats = placeTables(count);
      for (const seat of seats) {
        const halfTall = (seat.size * ROOM_ASPECT) / 2;
        expect(seat.x - seat.size / 2, `${count} seats, x ${seat.x}`).toBeGreaterThanOrEqual(0);
        expect(seat.x + seat.size / 2).toBeLessThanOrEqual(100);
        expect(seat.y - halfTall, `${count} seats, y ${seat.y}`).toBeGreaterThanOrEqual(0);
        expect(seat.y + halfTall).toBeLessThanOrEqual(100);
      }
      if (count > 1) {
        let worst = Infinity;
        let pair = "";
        for (let i = 0; i < seats.length; i++) {
          for (let j = i + 1; j < seats.length; j++) {
            const space = gap(seats[i], seats[j]);
            if (space < worst) {
              worst = space;
              pair = `${i} ${seats[i].shape}@${seats[i].x.toFixed(1)},${seats[i].y.toFixed(1)} s${seats[i].size} vs ${j} ${seats[j].shape}@${seats[j].x.toFixed(1)},${seats[j].y.toFixed(1)} s${seats[j].size}`;
            }
          }
        }
        // A hair under nothing is the rounding when two seats are placed a size apart.
        expect(worst, `${count} tables: ${pair}`).toBeGreaterThanOrEqual(-0.05);
      }
    }
  });

  it("draws a longer room as a horseshoe of rounds with squares down the sides", () => {
    const seats = placeTables(16);
    expect(seats.filter((seat) => seat.shape === "round").length).toBeGreaterThanOrEqual(6);
    expect(seats.some((seat) => seat.shape === "square")).toBe(true);
    expect(seats.some((seat) => seat.shape === "soft")).toBe(true);
    // The first tables are the horseshoe, in the middle of the room.
    expect(seats[0].shape).toBe("round");
    expect(seats[0].x).toBeLessThan(50);
    expect(seats[0].y).toBeGreaterThan(seats[3].y);
  });
});

describe("the small menu beside a table", () => {
  const frame = { width: 1200, height: 800 };
  const menu = { width: 280, height: 320 };

  it("opens on the table's right when that fits", () => {
    const at = placeBeside({ top: 200, left: 100, width: 80, height: 80 }, menu, frame);
    expect(at.left).toBe(190);
    expect(at.top).toBe(200);
  });

  it("opens on the table's left when the right side is too close to the edge", () => {
    const at = placeBeside({ top: 200, left: 1000, width: 80, height: 80 }, menu, frame);
    expect(at.left).toBe(1000 - 10 - 280);
    expect(at.top).toBe(200);
  });

  it("shifts up so a menu near the foot stays on the screen", () => {
    const at = placeBeside({ top: 700, left: 100, width: 80, height: 80 }, menu, frame);
    expect(at.top).toBe(800 - 8 - 320);
    expect(at.left).toBe(190);
  });
});

describe("the line under a table's name", () => {
  it("joins the parts that exist", () => {
    expect(tableBrief(["2 phones", "47 min", "£148.20"])).toBe("2 phones · 47 min · £148.20");
    expect(tableBrief(["1 phone", null, ""])).toBe("1 phone");
    expect(tableBrief([null, undefined, ""])).toBeNull();
  });
});
