/**
 * The layout editor's draft (RK, 14 Dec 2026, DAN-155): the plan as the
 * owner is laying it out, and the changes before it, to undo one at a time.
 * Each change gives back a new plan; nothing is saved until Save.
 *
 * When the editor opens, every table takes the place the room drew it in, so
 * Save sends a place for each. A new table is square, 120 by 120, with the
 * next number; a new piece is 320 by 120 with no label; each goes in a free
 * spot of the room. Names follow the cloud's rules: up to 10 letters,
 * numbers, spaces or hyphens, and no two tables the same, whatever the case
 * or spacing.
 */

import { newId, type FloorPiece, type FloorPlace, type FloorPlan, type FloorTable } from "./floor";
import { MAX_LABEL_CHARS, MAX_PIECES, MAX_TABLE_CHARS, ROOM_LENGTH, ROOM_WIDTH, clampInside, freeSpot, nextTableName, overlaps, piecesIn, roomKeyOf, roomRects, tablesIn, tidyName, type Rect } from "./floor-room";
import { MAX_TABLES } from "./tables";

export type Draft = { plan: FloorPlan; past: FloorPlan[] };
/** How many changes Undo goes back. */
export const MAX_UNDO = 100;
/** Most seats a table can have, as the cloud allows (DAN-157). */
export const MAX_SEATS = 30;

/** Which table or piece. */
export type PieceRef = { kind: "table" | "piece"; id: string };

export const NEW_TABLE = { width: 120, length: 120 };
export const NEW_PIECE = { width: 320, length: 120 };
/** Space between a copy and what it was copied from. */
const BESIDE = 20;

const rectOf = (rect: Rect): Rect => ({ x: rect.x, y: rect.y, width: rect.width, length: rect.length });
const areaOf = (roomKey: string): string | null => (roomKey === "none" ? null : roomKey);

/** The plan written out the same way every time, to see whether two are the same. */
function key(plan: FloorPlan): string {
  return JSON.stringify({
    areas: plan.areas.map(({ id, name }) => [id, name]),
    tables: plan.tables.map(({ id, name, areaId, place, seats }) => [id, name, areaId, place ? [place.x, place.y, place.width, place.length, place.round] : null, seats ?? null]),
    pieces: plan.pieces.map(({ id, areaId, label, x, y, width, length }) => [id, areaId, label, x, y, width, length]),
  });
}

/** Every room's key: each area, then the tables and pieces in no area. */
const roomKeys = (plan: FloorPlan) => [...plan.areas.map((area) => area.id), "none"];

/** The plan with a place for every table, where its room draws it now. */
function placed(plan: FloorPlan): FloorPlan {
  const places = new Map<string, FloorPlace>();
  for (const room of roomKeys(plan)) {
    for (const rect of roomRects(tablesIn(plan, room), piecesIn(plan, room))) places.set(rect.id, { ...rectOf(rect), round: rect.round });
  }
  return { ...plan, tables: plan.tables.map((table) => ({ ...table, place: table.place ?? places.get(table.id) ?? null })) };
}

export function startDraft(plan: FloorPlan): Draft {
  return { plan: placed(plan), past: [] };
}

/** The draft after a change; a change that changes nothing is not one to undo. */
export function change(draft: Draft, next: FloorPlan): Draft {
  if (key(next) === key(draft.plan)) return draft;
  return { plan: next, past: [...draft.past, draft.plan].slice(-MAX_UNDO) };
}

export function undo(draft: Draft): Draft {
  if (draft.past.length === 0) return draft;
  return { plan: draft.past[draft.past.length - 1], past: draft.past.slice(0, -1) };
}

/** Whether Save has anything to send: the draft is not the layout as it was saved (and drawn). */
export function changed(draft: Draft, saved: FloorPlan): boolean {
  return key(draft.plan) !== key(placed(saved));
}

/** What already stands in a room, to keep new things off it. */
function taken(plan: FloorPlan, roomKey: string): Rect[] {
  return [...roomRects(tablesIn(plan, roomKey), piecesIn(plan, roomKey)).map(rectOf), ...piecesIn(plan, roomKey).map(rectOf)];
}

/** A table or piece moved or resized: whole units, inside the room. A table keeps its shape. */
export function setRect(plan: FloorPlan, ref: PieceRef, rect: Rect): FloorPlan {
  const at = clampInside(rect);
  if (ref.kind === "table") return { ...plan, tables: plan.tables.map((table) => (table.id === ref.id ? { ...table, place: { ...at, round: table.place?.round ?? false } } : table)) };
  return { ...plan, pieces: plan.pieces.map((piece) => (piece.id === ref.id ? { ...piece, ...at } : piece)) };
}

/** A new square table in the room, with the next number. Null when the shop has 200. */
export function addTable(plan: FloorPlan, roomKey: string): { plan: FloorPlan; id: string } | null {
  if (plan.tables.length >= MAX_TABLES) return null;
  const spot = freeSpot(NEW_TABLE, taken(plan, roomKey));
  const table: FloorTable = { id: newId("t"), name: nextTableName(plan.tables.map((entry) => entry.name)), areaId: areaOf(roomKey), place: { ...spot, ...NEW_TABLE, round: false } };
  return { plan: { ...plan, tables: [...plan.tables, table] }, id: table.id };
}

/** A new piece in the room, with no label. Null at 100 pieces. */
export function addPiece(plan: FloorPlan, roomKey: string): { plan: FloorPlan; id: string } | null {
  if (plan.pieces.length >= MAX_PIECES) return null;
  const spot = freeSpot(NEW_PIECE, taken(plan, roomKey));
  const piece: FloorPiece = { id: newId("p"), areaId: areaOf(roomKey), label: null, ...spot, ...NEW_PIECE };
  return { plan: { ...plan, pieces: [...plan.pieces, piece] }, id: piece.id };
}

/** Where a copy goes: beside what it was copied from, or the nearest free spot. */
function beside(plan: FloorPlan, roomKey: string, source: Rect): { x: number; y: number } {
  return freeSpot(source, taken(plan, roomKey), { x: source.x + source.width * 1.5 + BESIDE, y: source.y + source.length / 2 });
}

/** A copy beside the table (with the next free name) or the piece (with its label). Null at the limit. */
export function copyOf(plan: FloorPlan, ref: PieceRef): { plan: FloorPlan; id: string } | null {
  if (ref.kind === "table") {
    const source = plan.tables.find((table) => table.id === ref.id);
    if (!source || plan.tables.length >= MAX_TABLES) return null;
    const room = roomKeyOf(source.areaId, plan);
    const from = source.place ?? roomRects(tablesIn(plan, room), piecesIn(plan, room)).find((rect) => rect.id === source.id);
    if (!from) return null;
    const table: FloorTable = {
      id: newId("t"),
      name: nextTableName(plan.tables.map((entry) => entry.name), source.name),
      areaId: source.areaId,
      place: { ...beside(plan, room, from), width: from.width, length: from.length, round: from.round },
      seats: source.seats ?? null,
    };
    return { plan: { ...plan, tables: [...plan.tables, table] }, id: table.id };
  }
  const source = plan.pieces.find((piece) => piece.id === ref.id);
  if (!source || plan.pieces.length >= MAX_PIECES) return null;
  const piece: FloorPiece = { ...source, id: newId("p"), ...beside(plan, roomKeyOf(source.areaId, plan), source) };
  return { plan: { ...plan, pieces: [...plan.pieces, piece] }, id: piece.id };
}

export function remove(plan: FloorPlan, ref: PieceRef): FloorPlan {
  return ref.kind === "table" ? { ...plan, tables: plan.tables.filter((table) => table.id !== ref.id) } : { ...plan, pieces: plan.pieces.filter((piece) => piece.id !== ref.id) };
}

const tidy = (text: string) => text.split(/\s+/).filter(Boolean).join(" ");
const GOOD_TABLE = /^[\p{Alphabetic}\p{N} -]+$/u;

/** A table's new name, as the cloud would take it; or why not. */
export function rename(plan: FloorPlan, tableId: string, name: string): FloorPlan | "same_table" | "bad_table" {
  const next = tidy(name);
  if (next.length === 0 || [...next].length > MAX_TABLE_CHARS || !GOOD_TABLE.test(next)) return "bad_table";
  if (plan.tables.some((table) => table.id !== tableId && tidyName(table.name) === tidyName(next))) return "same_table";
  return { ...plan, tables: plan.tables.map((table) => (table.id === tableId ? { ...table, name: next } : table)) };
}

export function setRound(plan: FloorPlan, tableId: string, round: boolean): FloorPlan {
  return { ...plan, tables: plan.tables.map((table) => (table.id === tableId && table.place ? { ...table, place: { ...table.place, round } } : table)) };
}

/** A table's seats, 1 to 30, for bookings (DAN-157). `null`, or anything not a number, clears them. */
export function setSeats(plan: FloorPlan, tableId: string, seats: number | null): FloorPlan {
  const next = seats === null || !Number.isFinite(seats) ? null : Math.min(MAX_SEATS, Math.max(1, Math.round(seats)));
  return { ...plan, tables: plan.tables.map((table) => (table.id === tableId ? { ...table, seats: next } : table)) };
}

/** A piece's label: tidied, up to 24 characters, none when empty. */
export function setLabel(plan: FloorPlan, pieceId: string, label: string): FloorPlan {
  const next = [...tidy(label.replace(/[\u0000-\u001f\u007f]/g, " "))].slice(0, MAX_LABEL_CHARS).join("").trim();
  return { ...plan, pieces: plan.pieces.map((piece) => (piece.id === pieceId ? { ...piece, label: next || null } : piece)) };
}

export type Arrow = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";
export const NUDGE = 5;
export const NUDGE_FAR = 25;

/** How far one press of an arrow key moves: 5 units, or 25 with Shift. `moveMany` keeps it in the room. */
export function arrowStep(arrow: Arrow, far: boolean): { dx: number; dy: number } {
  const step = far ? NUDGE_FAR : NUDGE;
  return { dx: arrow === "ArrowLeft" ? -step : arrow === "ArrowRight" ? step : 0, dy: arrow === "ArrowUp" ? -step : arrow === "ArrowDown" ? step : 0 };
}

/*
 * Several at once (RK, 15 Dec 2026, DAN-156): the owner picks a few tables or
 * pieces, by a box dragged on the floor or Shift and a click, then moves them
 * together, lines them up or spaces them evenly. A group stays inside the room
 * as a whole, so the pieces keep their places relative to each other.
 */

/** Where a table or piece stands now, or null when it is not on the plan. */
export function rectIn(plan: FloorPlan, ref: PieceRef): Rect | null {
  if (ref.kind === "table") {
    const place = plan.tables.find((table) => table.id === ref.id)?.place;
    return place ? rectOf(place) : null;
  }
  const piece = plan.pieces.find((entry) => entry.id === ref.id);
  return piece ? rectOf(piece) : null;
}

/** The box between two corners, whichever way it was dragged. */
export function boxOf(a: { x: number; y: number }, b: { x: number; y: number }): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), length: Math.abs(a.y - b.y) };
}

/** What a box touches, in the order given. */
export function pickedBy(box: Rect, items: { ref: PieceRef; rect: Rect }[]): PieceRef[] {
  return items.filter((item) => overlaps(box, item.rect)).map((item) => item.ref);
}

/** The outline around a group. */
export function boundsOf(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.length));
  return { x, y, width: right - x, length: bottom - y };
}

/** How far a group can go: whole units, the whole group still in the room. */
export function shifted(rects: Rect[], dx: number, dy: number): { dx: number; dy: number } {
  const bounds = boundsOf(rects);
  const clamp = (step: number, from: number, size: number, room: number) => Math.min(Math.max(Math.round(step), -from), room - from - size);
  return { dx: clamp(dx, bounds.x, bounds.width, ROOM_WIDTH), dy: clamp(dy, bounds.y, bounds.length, ROOM_LENGTH) };
}

/** Each picked one at its new place, in one change. */
function placeMany(plan: FloorPlan, moves: { ref: PieceRef; rect: Rect }[]): FloorPlan {
  return moves.reduce((next, move) => setRect(next, move.ref, move.rect), plan);
}

/** The picked ones that are on the plan, each with where it stands. */
function standing(plan: FloorPlan, refs: PieceRef[]): { ref: PieceRef; rect: Rect }[] {
  return refs.flatMap((ref) => {
    const rect = rectIn(plan, ref);
    return rect ? [{ ref, rect }] : [];
  });
}

/** A group moved together; it stops at the room's edge as a whole. */
export function moveMany(plan: FloorPlan, refs: PieceRef[], dx: number, dy: number): FloorPlan {
  const group = standing(plan, refs);
  if (group.length === 0) return plan;
  const step = shifted(group.map((entry) => entry.rect), dx, dy);
  return placeMany(plan, group.map(({ ref, rect }) => ({ ref, rect: { ...rect, x: rect.x + step.dx, y: rect.y + step.dy } })));
}

export type LineUp = "left" | "centre" | "right" | "top" | "middle" | "bottom";

/** A group lined up with its own outline: Left takes each to the leftmost edge. */
export function lineUp(plan: FloorPlan, refs: PieceRef[], side: LineUp): FloorPlan {
  const group = standing(plan, refs);
  if (group.length < 2) return plan;
  const bounds = boundsOf(group.map((entry) => entry.rect));
  const to = (rect: Rect): Rect => {
    switch (side) {
      case "left":
        return { ...rect, x: bounds.x };
      case "centre":
        return { ...rect, x: Math.round(bounds.x + bounds.width / 2 - rect.width / 2) };
      case "right":
        return { ...rect, x: bounds.x + bounds.width - rect.width };
      case "top":
        return { ...rect, y: bounds.y };
      case "middle":
        return { ...rect, y: Math.round(bounds.y + bounds.length / 2 - rect.length / 2) };
      case "bottom":
        return { ...rect, y: bounds.y + bounds.length - rect.length };
    }
  };
  return placeMany(plan, group.map(({ ref, rect }) => ({ ref, rect: to(rect) })));
}

/**
 * Three or more spaced evenly across or down, in the order their middles
 * stand: the first and the last stay, the others move so every gap is the
 * same. When they are wider than the space, they overlap by the same amount.
 */
export function spaceOut(plan: FloorPlan, refs: PieceRef[], axis: "across" | "down"): FloorPlan {
  const group = standing(plan, refs);
  if (group.length < 3) return plan;
  const start = (rect: Rect) => (axis === "across" ? rect.x : rect.y);
  const size = (rect: Rect) => (axis === "across" ? rect.width : rect.length);
  const ordered = [...group].sort((a, b) => start(a.rect) + size(a.rect) / 2 - (start(b.rect) + size(b.rect) / 2));
  const first = ordered[0].rect;
  const last = ordered[ordered.length - 1].rect;
  const span = start(last) + size(last) - start(first);
  const gap = (span - ordered.reduce((sum, entry) => sum + size(entry.rect), 0)) / (ordered.length - 1);
  let at = start(first);
  const moves = ordered.map(({ ref, rect }) => {
    const here = Math.round(at);
    at += size(rect) + gap;
    return { ref, rect: axis === "across" ? { ...rect, x: here } : { ...rect, y: here } };
  });
  return placeMany(plan, moves);
}

/** A group taken off, except tables with open orders: how many of those stayed. */
export function removeMany(plan: FloorPlan, refs: PieceRef[], busy: Set<string>): { plan: FloorPlan; kept: number } {
  const kept = refs.filter((ref) => ref.kind === "table" && busy.has(ref.id)).length;
  const next = refs.filter((ref) => !(ref.kind === "table" && busy.has(ref.id))).reduce(remove, plan);
  return { plan: next, kept };
}
