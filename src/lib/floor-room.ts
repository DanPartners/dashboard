/**
 * A room of the floor plan as rectangles (RK, 14 Dec 2026, DAN-155).
 *
 * Each area is a room, and so are the tables in no area. Every room is
 * `ROOM_WIDTH` units across and `ROOM_LENGTH` down, the 16 by 10 the page
 * draws, so a layout is the same on every screen; a unit is as long across as
 * down. The Dan cloud keeps where each table stands (`place`) and the room's
 * other pieces (a bar, a wall). A table with no place yet takes the seat
 * today's derived room gives it (see floor-layout), as a square of the same
 * size, unless that would put it on a placed table or a piece: then it goes
 * in the nearest free spot. The live view and the layout editor both draw a
 * room from `roomRects`, so they always agree.
 */

import type { FloorPiece, FloorPlan, FloorTable } from "./floor";
import { placeTables, type Seat } from "./floor-layout";

export const ROOM_WIDTH = 1600;
export const ROOM_LENGTH = 1000;
/** The shortest side a table or piece may have, as the cloud checks. */
export const MIN_SIDE = 30;
export const MAX_PIECES = 100;
export const MAX_LABEL_CHARS = 24;
/** Up to 10 letters, numbers, spaces or hyphens, as a new order takes a table. */
export const MAX_TABLE_CHARS = 10;

/** A rectangle in room units: its top left corner, `width` across, `length` down. */
export type Rect = { x: number; y: number; width: number; length: number };

/** A table as the room draws it. `placed`: the owner put it there. */
export type RoomTable = Rect & { id: string; round: boolean; placed: boolean };

/** Space kept around a table put in a free spot. */
const GAP = 10;
/** How far apart the free-spot search looks. */
const STEP = 20;

/** The room a table or piece is in: its area, or "none" for no area (or an area that has gone). */
export function roomKeyOf(areaId: string | null | undefined, plan: FloorPlan): string {
  return areaId && plan.areas.some((area) => area.id === areaId) ? areaId : "none";
}

export function tablesIn(plan: FloorPlan, key: string): FloorTable[] {
  return plan.tables.filter((table) => roomKeyOf(table.areaId, plan) === key);
}

export function piecesIn(plan: FloorPlan, key: string): FloorPiece[] {
  return plan.pieces.filter((piece) => roomKeyOf(piece.areaId, plan) === key);
}

/** The two share some room; `margin` counts a near miss too. */
export function overlaps(a: Rect, b: Rect, margin = 0): boolean {
  return a.x < b.x + b.width + margin && b.x < a.x + a.width + margin && a.y < b.y + b.length + margin && b.y < a.y + a.length + margin;
}

/** Whole units, each side at least `MIN_SIDE`, inside the room. */
export function clampInside(rect: Rect): Rect {
  const width = Math.min(Math.max(Math.round(rect.width), MIN_SIDE), ROOM_WIDTH);
  const length = Math.min(Math.max(Math.round(rect.length), MIN_SIDE), ROOM_LENGTH);
  const x = Math.min(Math.max(Math.round(rect.x), 0), ROOM_WIDTH - width);
  const y = Math.min(Math.max(Math.round(rect.y), 0), ROOM_LENGTH - length);
  return { x, y, width, length };
}

/** Today's derived seat as a square: its size is a share of the room's width. */
function seatRect(seat: Seat): Rect & { round: boolean } {
  const side = Math.round((seat.size / 100) * ROOM_WIDTH);
  const rect = clampInside({ x: (seat.x / 100) * ROOM_WIDTH - side / 2, y: (seat.y / 100) * ROOM_LENGTH - side / 2, width: side, length: side });
  return { ...rect, round: seat.shape === "round" };
}

const centre = (rect: Rect) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.length / 2 });

/**
 * The room's tables as rectangles, in the order given. A placed table is
 * where the owner put it; the others take today's derived seats, moved to a
 * free spot only where a seat would sit on a placed table or a piece.
 */
export function roomRects(tables: FloorTable[], pieces: FloorPiece[] = []): RoomTable[] {
  const fixed: Rect[] = [...tables.flatMap((table) => (table.place ? [table.place] : [])), ...pieces];
  const unplaced = tables.filter((table) => !table.place);
  const seats = placeTables(unplaced.length).map(seatRect);
  const derived = seats.map((seat, index) => {
    if (!fixed.some((rect) => overlaps(rect, seat))) return seat;
    const others = [...fixed, ...seats.filter((_, at) => at !== index)];
    const moved = { ...seat, ...freeSpot(seat, others, centre(seat)) };
    fixed.push(moved);
    return moved;
  });
  let next = 0;
  return tables.map((table) => {
    if (table.place) {
      const { x, y, width, length, round } = table.place;
      return { id: table.id, x, y, width, length, round, placed: true };
    }
    const { x, y, width, length, round } = derived[next++];
    return { id: table.id, x, y, width, length, round, placed: false };
  });
}

/**
 * Where a rectangle of this size can go: at `near` (the room's middle unless
 * given) if that is free, otherwise the nearest spot, looking outwards in
 * rings, that keeps a small gap from everything in `taken`. Always inside the
 * room; a full room gives back `near`.
 */
export function freeSpot(size: { width: number; length: number }, taken: Rect[], near: { x: number; y: number } = { x: ROOM_WIDTH / 2, y: ROOM_LENGTH / 2 }): { x: number; y: number } {
  const at = (cx: number, cy: number) => clampInside({ x: cx - size.width / 2, y: cy - size.length / 2, width: size.width, length: size.length });
  const fits = (rect: Rect) => !taken.some((other) => overlaps(other, rect, GAP));
  const start = at(near.x, near.y);
  if (fits(start)) return { x: start.x, y: start.y };
  const rings = Math.ceil(Math.max(ROOM_WIDTH, ROOM_LENGTH) / STEP);
  for (let ring = 1; ring <= rings; ring++) {
    const far = ring * STEP;
    for (let along = -ring; along <= ring; along++) {
      const step = along * STEP;
      for (const [dx, dy] of [
        [step, -far],
        [step, far],
        [-far, step],
        [far, step],
      ]) {
        const rect = at(near.x + dx, near.y + dy);
        if (fits(rect)) return { x: rect.x, y: rect.y };
      }
    }
  }
  return { x: start.x, y: start.y };
}

/** As the cloud compares table names: whatever the case or spacing. */
export function tidyName(name: string): string {
  return name.split(/\s+/).filter(Boolean).join(" ").toLowerCase();
}

/**
 * A name for a new table: the one after `from` (5 gives 6, A1 gives A2, Bar
 * gives Bar 2), or after the highest number on the plan, skipping names in
 * use. Never over 10 characters.
 */
export function nextTableName(names: string[], from?: string): string {
  const taken = new Set(names.map(tidyName));
  const free = (name: string) => name.length <= MAX_TABLE_CHARS && !taken.has(tidyName(name));
  if (from) {
    const tidy = from.trim().replace(/\s+/g, " ");
    const match = /^(.*?)(\d+)$/.exec(tidy);
    const prefix = match ? match[1] : `${tidy} `;
    const digits = match ? match[2] : "1";
    for (let n = Number(digits) + 1; n < Number(digits) + 1000; n++) {
      const name = `${prefix}${String(n).padStart(digits.length, "0")}`;
      if (name.length > MAX_TABLE_CHARS) break;
      if (free(name)) return name;
    }
  }
  const numbers = names.map((name) => name.trim()).filter((name) => /^\d+$/.test(name)).map(Number);
  for (let n = (numbers.length > 0 ? Math.max(...numbers) : 0) + 1; ; n++) {
    if (free(String(n))) return String(n);
  }
}

const share = (part: number, whole: number) => `${Number(((part / whole) * 100).toFixed(4))}%`;

/** Where to draw a rectangle, as shares of the room, so it scales with the screen. */
export function percentOf(rect: Rect): { left: string; top: string; width: string; height: string } {
  return { left: share(rect.x, ROOM_WIDTH), top: share(rect.y, ROOM_LENGTH), width: share(rect.width, ROOM_WIDTH), height: share(rect.length, ROOM_LENGTH) };
}
