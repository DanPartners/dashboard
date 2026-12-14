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
import { MAX_LABEL_CHARS, MAX_PIECES, MAX_TABLE_CHARS, clampInside, freeSpot, nextTableName, piecesIn, roomKeyOf, roomRects, tablesIn, tidyName, type Rect } from "./floor-room";
import { MAX_TABLES } from "./tables";

export type Draft = { plan: FloorPlan; past: FloorPlan[] };
/** How many changes Undo goes back. */
export const MAX_UNDO = 100;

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
    tables: plan.tables.map(({ id, name, areaId, place }) => [id, name, areaId, place ? [place.x, place.y, place.width, place.length, place.round] : null]),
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

/** A piece's label: tidied, up to 24 characters, none when empty. */
export function setLabel(plan: FloorPlan, pieceId: string, label: string): FloorPlan {
  const next = [...tidy(label.replace(/[\u0000-\u001f\u007f]/g, " "))].slice(0, MAX_LABEL_CHARS).join("").trim();
  return { ...plan, pieces: plan.pieces.map((piece) => (piece.id === pieceId ? { ...piece, label: next || null } : piece)) };
}

export type Arrow = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";
export const NUDGE = 5;
export const NUDGE_FAR = 25;

/** One step of an arrow key: 5 units, or 25 with Shift, staying in the room. */
export function nudge(rect: Rect, arrow: Arrow, far: boolean): Rect {
  const step = far ? NUDGE_FAR : NUDGE;
  const dx = arrow === "ArrowLeft" ? -step : arrow === "ArrowRight" ? step : 0;
  const dy = arrow === "ArrowUp" ? -step : arrow === "ArrowDown" ? step : 0;
  return clampInside({ ...rect, x: rect.x + dx, y: rect.y + dy });
}
