/**
 * Where each table sits on the floor plan.
 *
 * The Dan cloud stores a table's name and area only: no position and no
 * shape. The dashboard derives both from the table's place in its area, the
 * same way on every device. A short list is a small cluster. A longer list
 * is a room: round tables in a horseshoe, square tables down the sides,
 * softer squares along the foot, and one larger round table when the room
 * is big enough. The same list always lands in the same seats.
 *
 * A saved position would be a cloud change: each table would carry `x` and
 * `y` (its centre, 0 to 100 across its area) and `shape` (`round`, `square`
 * or `soft`). Until then, this is the room.
 */

export type TableShape = "round" | "square" | "soft";

/** A table's centre, as a percentage of the room, and how it is drawn. */
export type Seat = {
  x: number;
  y: number;
  shape: TableShape;
  /** Width as a percentage of the room's width. The table is square. */
  size: number;
};

/**
 * The room is wider than it is tall (width / height). A seat's height, in
 * percent of the room's height, is `size` times this.
 */
export const ROOM_ASPECT = 1.6;

export type Box = { top: number; left: number; width: number; height: number };

/**
 * The small menu beside a tapped table: on its right when that fits, otherwise
 * on its left, then shifted so the menu stays on the screen.
 */
export function placeBeside(anchor: Box, menu: { width: number; height: number }, frame: { width: number; height: number }, gap = 10): { top: number; left: number } {
  const margin = 8;
  let left = anchor.left + anchor.width + gap;
  if (left + menu.width > frame.width - margin) left = anchor.left - gap - menu.width;
  const minLeft = margin;
  const maxLeft = Math.max(minLeft, frame.width - margin - menu.width);
  left = Math.min(Math.max(left, minLeft), maxLeft);
  let top = anchor.top;
  const maxTop = Math.max(margin, frame.height - margin - menu.height);
  if (top > maxTop) top = maxTop;
  if (top < margin) top = margin;
  return { top, left };
}

/** The line under a table's name: the parts that exist, joined. */
export function tableBrief(parts: readonly (string | null | undefined)[]): string | null {
  const kept = parts.filter((part): part is string => typeof part === "string" && part.trim().length > 0);
  return kept.length > 0 ? kept.join(" · ") : null;
}

function seat(x: number, y: number, shape: TableShape, size: number): Seat {
  return { x, y, shape, size };
}

/** `count` seats from (x0, y0) to (x1, y1). One seat sits in the middle. */
function spread(count: number, x0: number, x1: number, y0: number, y1: number, shape: TableShape, size: number): Seat[] {
  if (count <= 0) return [];
  return Array.from({ length: count }, (_, index) => {
    const t = count === 1 ? 0.5 : index / (count - 1);
    return seat(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, shape, size);
  });
}

/**
 * Round tables on a horseshoe open at the bottom. The first is the lower
 * left, then up, across and down to the lower right.
 */
/** A horseshoe wide enough that `count` tables of `size` do not touch. */
function hoopBox(count: number, size: number, cy: number): { cx: number; cy: number; rx: number; ry: number } {
  const total = Math.PI + 0.8;
  const steps = Math.max(count - 1, 1);
  return {
    cx: 50,
    cy,
    rx: Math.min(22, Math.max(size * 1.15, (size * steps * 1.2) / total)),
    ry: Math.min(28, Math.max(size * 1.7, (size * ROOM_ASPECT * steps * 1.2) / total)),
  };
}

function horseshoe(count: number, size: number, hoop: { cx: number; cy: number; rx: number; ry: number }): Seat[] {
  if (count <= 0) return [];
  // Past the horizontal, but not so far that the ends curl back into the arc.
  const extra = 0.4;
  const start = Math.PI + extra;
  const end = -extra;
  return Array.from({ length: count }, (_, index) => {
    const t = count === 1 ? 0.5 : index / (count - 1);
    const angle = start + (end - start) * t;
    return seat(hoop.cx + hoop.rx * Math.cos(angle), hoop.cy - hoop.ry * Math.sin(angle), "round", size);
  });
}

/** One to six tables: a cluster, not a grid of cards. */
const CLUSTER: Record<number, Array<[number, number, TableShape]>> = {
  1: [[50, 48, "round"]],
  2: [[34, 48, "square"], [66, 48, "round"]],
  3: [[26, 48, "square"], [50, 40, "round"], [74, 48, "soft"]],
  4: [[28, 36, "square"], [50, 30, "round"], [72, 36, "soft"], [50, 64, "square"]],
  5: [[22, 38, "square"], [40, 30, "round"], [58, 30, "soft"], [76, 38, "square"], [50, 64, "round"]],
  6: [[20, 34, "square"], [38, 28, "round"], [56, 28, "soft"], [74, 34, "square"], [34, 62, "round"], [66, 62, "soft"]],
};

/** Seats for `count` tables, in list order. */
export function placeTables(count: number): Seat[] {
  if (count <= 0) return [];
  if (count <= 6) {
    const size = count <= 3 ? 16 : 13;
    return CLUSTER[count].map(([x, y, shape]) => seat(x, y, shape, size));
  }
  if (count < 12) {
    const size = 10;
    return [
      ...horseshoe(count - 4, size, hoopBox(count - 4, size, 46)),
      ...spread(2, 14, 14, 24, 72, "square", size),
      ...spread(2, 86, 86, 24, 72, "square", size),
    ];
  }
  return room(count);
}

/** How many round tables fit on the horseshoe at this size, given how tall the room is. */
function hoopCount(size: number): number {
  const total = Math.PI + 0.8;
  const steps = Math.floor((28 * total) / (size * ROOM_ASPECT * 1.25));
  return Math.max(4, Math.min(10, steps + 1));
}

function capacity(size: number): number {
  const hoop = hoopCount(size);
  const down = (span: number) => 1 + Math.floor(span / (size * ROOM_ASPECT));
  const sideColumns = size <= 6.5 ? 2 : 1;
  const foot = 1 + Math.floor(44 / size);
  return hoop + (down(52) + down(30)) * sideColumns + foot;
}

/** The largest seat that still holds `count` tables. */
function sizeFor(count: number): number {
  for (const size of [9, 8, 7.5, 7, 6.5, 6, 5.5, 5, 4.5, 4]) {
    if (capacity(size) >= count) return size;
  }
  return 4;
}

/** Twelve tables or more: a horseshoe, side columns, a foot, and one larger round table. */
function room(count: number): Seat[] {
  const size = sizeFor(count);
  const hoop = Math.max(4, Math.min(hoopCount(size), count - 6));
  const down = (span: number) => 1 + Math.floor(span / (size * ROOM_ASPECT));
  const sideColumns = size <= 6.5 ? 2 : 1;
  const seats: Seat[] = [...horseshoe(hoop, size, hoopBox(hoop, size, 40))];
  const take = (next: Seat[]) => {
    for (const seat of next) {
      if (seats.length >= count) return;
      seats.push(seat);
    }
  };
  for (let columnIndex = 0; columnIndex < sideColumns && seats.length < count; columnIndex++) {
    const x = 11 + columnIndex * (size + 3);
    take(spread(down(52), x, x, 16, 68, "square", size));
  }
  for (let columnIndex = 0; columnIndex < sideColumns && seats.length < count; columnIndex++) {
    const x = 89 - columnIndex * (size + 3);
    take(spread(down(30), x, x, 16, 46, "square", size));
  }
  if (seats.length < count) take([seat(86, 70, "round", Math.min(size + 3, 12))]);
  if (seats.length < count) {
    const foot = Math.min(count - seats.length, 1 + Math.floor(40 / size));
    take(spread(foot, 32, 70, 84, 84, "soft", size));
  }
  // Whatever is still waiting goes on a second foot, higher up, rather than off the room.
  while (seats.length < count) {
    const left = count - seats.length;
    const row = Math.min(left, 1 + Math.floor(70 / size));
    const y = Math.max(74, 90 - (Math.ceil(left / row) + seats.filter((seat) => seat.y >= 74).length) * (size * 0.35));
    const before = seats.length;
    take(spread(row, 18, 82, y, y, before % 2 === 0 ? "square" : "soft", size));
    if (seats.length === before) break;
  }
  return seats.slice(0, count);
}
