/**
 * Snapping in the layout editor (RK, 14 Dec 2026, DAN-155): a piece that is
 * moved or resized jumps to line up with the others and the room, so the
 * owner gets a tidy room without measuring.
 *
 * Moved, a piece's left, centre and right snap to another piece's left,
 * centre or right, or to the room's edges and centre line, when within the
 * snap distance; the same down. A line shows where it lines up. In a row of
 * pieces, it also snaps to the middle of its two neighbours, or to a gap the
 * row already has, and the equal gaps are marked. Resized, a pulled edge
 * snaps to the other pieces' edges and the room's, and the size to another
 * piece's width or length.
 *
 * All in room units (see floor-room). The snap distance is 6 pixels on the
 * screen under a mouse and 10 under a finger, so it feels the same at any
 * size and any zoom (DAN-305). A snap catches at that distance and lets go
 * 2 pixels further, so a piece resting at the edge of it does not flicker;
 * the caller hands back what was `held` on the last move, and always works
 * from where the pointer truly is, never from the snapped place. Holding
 * Ctrl (Command on a Mac) in the editor skips all of it; Shift keeps a move
 * to one way and a corner pull to the piece's proportions.
 */

import { MIN_SIDE, ROOM_LENGTH, ROOM_WIDTH, clampInside, type Rect } from "./floor-room";

type Axis = "x" | "y";

/** A line at `x = at` from `y = from` to `to` (axis "x"), or at `y = at` across (axis "y"). */
export type Guide = { axis: Axis; at: number; from: number; to: number };
/** One of the equal gaps: from `from` to `to` along the axis, drawn across at `at`. */
export type GapMark = { axis: Axis; from: number; to: number; at: number };
/** A piece whose width or length the resized one now matches. */
export type SizeMark = { rect: Rect; side: "width" | "length" };
/** What the last move caught along each way (where the piece's start, or the pulled edge, was put), to keep hold of it. */
export type Held = { x: number | null; y: number | null };
export type Snapped = { rect: Rect; guides: Guide[]; gaps: GapMark[]; sizes: SizeMark[]; held: Held };
/** `release`: the larger distance at which what is `held` lets go. `lock`: the only way the piece moves (Shift). `keep`: a corner pull keeps the proportions (Shift). */
export type SnapMore = { release?: number; held?: Held | null; lock?: Axis | null; keep?: boolean };
/** The corner or side being pulled. */
export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const SNAP_PIXELS = 6;
/** A snap lets go this many pixels past where it catches. */
const LET_GO_PIXELS = 2;
/** Shift keeps a move to one way once it has gone this many pixels. */
export const LOCK_PIXELS = 4;

/** The pixels at which a snap catches and lets go: wider under a finger, which hides more and is less exact. */
export function snapPixels(pointerType: string): { catch: number; letGo: number } {
  const reach = pointerType === "touch" ? 10 : SNAP_PIXELS;
  return { catch: reach, letGo: reach + LET_GO_PIXELS };
}

/** Shift on a move: only the way it went further, once past `slop` (in the units of `dx` and `dy`). */
export function constrain(dx: number, dy: number, slop: number): { dx: number; dy: number; axis: Axis | null } {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < slop) return { dx, dy, axis: null };
  return Math.abs(dx) >= Math.abs(dy) ? { dx, dy: 0, axis: "x" } : { dx: 0, dy, axis: "y" };
}

/** The snap distance in room units, for a room drawn this many pixels across. */
export function snapDistance(roomPixelsWide: number, pixels = SNAP_PIXELS): number {
  return roomPixelsWide > 0 ? (pixels * ROOM_WIDTH) / roomPixelsWide : 0;
}

/** Whole units, inside the room, the same size. */
export function clampMove(rect: Rect): Rect {
  return clampInside(rect);
}

/** The piece with the pulled edges moved by `dx` and `dy`, each side at least `MIN_SIDE`, inside the room. */
export function resized(start: Rect, handle: Handle, dx: number, dy: number): Rect {
  let left = start.x;
  let right = start.x + start.width;
  let top = start.y;
  let bottom = start.y + start.length;
  const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
  if (handle.includes("w")) left = clamp(start.x + dx, 0, right - MIN_SIDE);
  if (handle.includes("e")) right = clamp(right + dx, left + MIN_SIDE, ROOM_WIDTH);
  if (handle.includes("n")) top = clamp(start.y + dy, 0, bottom - MIN_SIDE);
  if (handle.includes("s")) bottom = clamp(bottom + dy, top + MIN_SIDE, ROOM_LENGTH);
  const x = Math.round(left);
  const y = Math.round(top);
  return { x, y, width: Math.round(right) - x, length: Math.round(bottom) - y };
}

// ------------------------------------------------------------------ one axis at a time

/** A rectangle seen along one axis: where it starts and how long it is, and the same across. */
type Span = { start: number; size: number; crossStart: number; crossSize: number };

const spanOf = (rect: Rect, axis: Axis): Span =>
  axis === "x" ? { start: rect.x, size: rect.width, crossStart: rect.y, crossSize: rect.length } : { start: rect.y, size: rect.length, crossStart: rect.x, crossSize: rect.width };
const roomAlong = (axis: Axis) => (axis === "x" ? ROOM_WIDTH : ROOM_LENGTH);
const crossOf = (axis: Axis): Axis => (axis === "x" ? "y" : "x");
const end = (span: Span) => span.start + span.size;
const crossEnd = (span: Span) => span.crossStart + span.crossSize;
const same = (a: number, b: number) => Math.abs(a - b) < 0.5;

type Line = { at: number; edge: boolean };
const linesOf = (span: Span): Line[] => [
  { at: span.start, edge: true },
  { at: span.start + span.size / 2, edge: false },
  { at: end(span), edge: true },
];
const roomLines = (axis: Axis): Line[] => [
  { at: 0, edge: true },
  { at: roomAlong(axis) / 2, edge: false },
  { at: roomAlong(axis), edge: true },
];

/** The two share some of their extent across the axis: they are in the same row (or column). */
const inRow = (a: Span, b: Span) => a.crossStart < crossEnd(b) && b.crossStart < crossEnd(a);
const midAcross = (a: Span, b: Span) => (Math.max(a.crossStart, b.crossStart) + Math.min(crossEnd(a), crossEnd(b))) / 2;

/** How the equal gaps came about, to mark them once the piece has landed. */
type GapPlan = { between: [Span, Span][]; before: Span | null; after: Span | null };

type AxisSnap = { delta: number; gap: GapPlan | null; held: number | null };
const FREE: AxisSnap = { delta: 0, gap: null, held: null };

/**
 * The nearest line or equal gap within `distance` along one axis; an edge wins a tie with a centre.
 * What was `held` on the last move stays until it is further than `release`.
 */
function snapAlong(moving: Span, others: Span[], distance: number, axis: Axis, release: number, held: number | null): AxisSnap {
  let best: { delta: number; rank: number } | null = null;
  let kept: { delta: number; rank: number } | null = null;
  const keeps = (delta: number) => held !== null && Math.abs(delta) <= release && same(moving.start + delta, held);
  const targets = [...others.flatMap(linesOf), ...roomLines(axis)];
  for (const line of linesOf(moving)) {
    for (const target of targets) {
      const delta = target.at - line.at;
      const rank = line.edge && target.edge ? 0 : 1;
      if (keeps(delta) && (!kept || rank < kept.rank)) kept = { delta, rank };
      if (Math.abs(delta) > distance) continue;
      if (!best || Math.abs(delta) < Math.abs(best.delta) - 1e-9 || (Math.abs(Math.abs(delta) - Math.abs(best.delta)) <= 1e-9 && rank < best.rank)) best = { delta, rank };
    }
  }

  const row = others.filter((other) => inRow(moving, other));
  const centre = moving.start + moving.size / 2;
  const before = row.filter((other) => end(other) <= centre).sort((a, b) => end(b) - end(a))[0] ?? null;
  const after = row.filter((other) => other.start >= centre).sort((a, b) => a.start - b.start)[0] ?? null;
  const gaps: { delta: number; plan: GapPlan }[] = [];
  if (before && after) {
    const space = after.start - end(before) - moving.size;
    if (space >= 0) gaps.push({ delta: end(before) + space / 2 - moving.start, plan: { between: [], before, after } });
  }
  for (const first of row) {
    const next = row.filter((other) => other !== first && other.start >= end(first)).sort((a, b) => a.start - b.start)[0];
    if (!next) continue;
    const gap = next.start - end(first);
    // A gap the moving piece sits in is not a gap the row has.
    if (gap <= 0 || (centre > end(first) && centre < next.start)) continue;
    if (before) gaps.push({ delta: end(before) + gap - moving.start, plan: { between: [[first, next]], before, after: null } });
    if (after) gaps.push({ delta: after.start - gap - moving.size - moving.start, plan: { between: [[first, next]], before: null, after } });
  }
  if (kept) return { delta: kept.delta, gap: null, held: moving.start + kept.delta };
  const keptGap = gaps.find((entry) => keeps(entry.delta));
  if (keptGap) return { delta: keptGap.delta, gap: keptGap.plan, held: moving.start + keptGap.delta };
  const gap = gaps.filter((entry) => Math.abs(entry.delta) <= distance).sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta))[0];
  if (gap && (!best || Math.abs(gap.delta) < Math.abs(best.delta))) return { delta: gap.delta, gap: gap.plan, held: moving.start + gap.delta };
  return best ? { delta: best.delta, gap: null, held: moving.start + best.delta } : FREE;
}

/** The equal gaps, as they are once the piece has landed. */
function gapMarks(plan: GapPlan | null, landed: Span, axis: Axis): GapMark[] {
  if (!plan) return [];
  const marks: GapMark[] = plan.between.map(([first, next]) => ({ axis, from: end(first), to: next.start, at: midAcross(first, next) }));
  if (plan.before) marks.push({ axis, from: end(plan.before), to: landed.start, at: midAcross(plan.before, landed) });
  if (plan.after) marks.push({ axis, from: end(landed), to: plan.after.start, at: midAcross(landed, plan.after) });
  return marks;
}

/**
 * A guide for each of the piece's lines that another piece or the room lines
 * up with: across the room for the room's lines, otherwise from the first
 * to the last of the pieces on it.
 */
function guidesOf(landed: Span, others: Span[], axis: Axis, lines: Line[]): Guide[] {
  const guides: Guide[] = [];
  for (const line of lines) {
    if (guides.some((guide) => same(guide.at, line.at))) continue;
    if (roomLines(axis).some((room) => same(room.at, line.at))) {
      guides.push({ axis, at: line.at, from: 0, to: roomAlong(crossOf(axis)) });
      continue;
    }
    const lined = others.filter((other) => linesOf(other).some((each) => same(each.at, line.at)));
    if (lined.length === 0) continue;
    const all = [landed, ...lined];
    guides.push({ axis, at: line.at, from: Math.min(...all.map((span) => span.crossStart)), to: Math.max(...all.map(crossEnd)) });
  }
  return guides;
}

// ------------------------------------------------------------------ moving and resizing

/** Where a moved piece lands, snapped across and down separately, and what to draw. */
export function snapMove(moving: Rect, others: Rect[], distance: number, more: SnapMore = {}): Snapped {
  const release = Math.max(more.release ?? distance, distance);
  // Kept to one way (Shift), it snaps along that way only, so it never leaves its line.
  const across = more.lock === "y" ? FREE : snapAlong(spanOf(moving, "x"), others.map((other) => spanOf(other, "x")), distance, "x", release, more.held?.x ?? null);
  const down = more.lock === "x" ? FREE : snapAlong(spanOf(moving, "y"), others.map((other) => spanOf(other, "y")), distance, "y", release, more.held?.y ?? null);
  const rect = clampMove({ ...moving, x: moving.x + across.delta, y: moving.y + down.delta });
  const guides: Guide[] = [];
  const gaps: GapMark[] = [];
  for (const axis of ["x", "y"] as const) {
    const landed = spanOf(rect, axis);
    const spans = others.map((other) => spanOf(other, axis));
    guides.push(...guidesOf(landed, spans, axis, linesOf(landed)));
    gaps.push(...gapMarks(axis === "x" ? across.gap : down.gap, landed, axis));
  }
  return { rect, guides, gaps, sizes: [], held: { x: across.held, y: down.held } };
}

/**
 * Where a guide's small marks go, along the guide: the two corners of each
 * piece whose edge is on the line, and the middle of one whose centre is.
 */
export function marksOn(guide: Guide, rects: Rect[]): number[] {
  const marks = new Set<number>();
  for (const rect of rects) {
    const span = spanOf(rect, guide.axis);
    if (same(span.start, guide.at) || same(end(span), guide.at)) marks.add(span.crossStart).add(crossEnd(span));
    else if (same(span.start + span.size / 2, guide.at)) marks.add(span.crossStart + span.crossSize / 2);
  }
  return [...marks].sort((a, b) => a - b);
}

/**
 * The nearer of an edge snap and a size snap for one pulled edge: `raw` is
 * where the edge would be, `fixed` the other side, `pullsEnd` when the edge
 * is the right (or bottom) one. `size` is the other piece whose size it took.
 */
function snapEdge(raw: number, fixed: number, pullsEnd: boolean, others: Span[], distance: number, axis: Axis, release: number, held: number | null): { delta: number; size: number | null; held: number | null } {
  let best: { delta: number; size: number | null } | null = null;
  let kept: { delta: number; size: number | null } | null = null;
  const keeps = (delta: number) => held !== null && Math.abs(delta) <= release && same(raw + delta, held);
  const edges = [...others.flatMap((other) => [other.start, end(other)]), 0, roomAlong(axis)];
  for (const edge of edges) {
    const delta = edge - raw;
    if (keeps(delta) && !kept) kept = { delta, size: null };
    if (Math.abs(delta) <= distance && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, size: null };
  }
  others.forEach((other, index) => {
    const delta = (pullsEnd ? fixed + other.size : fixed - other.size) - raw;
    if (keeps(delta) && !kept) kept = { delta, size: index };
    if (Math.abs(delta) <= distance && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, size: index };
  });
  const found = kept ?? best;
  return found ? { ...found, held: raw + found.delta } : { delta: 0, size: null, held: null };
}

/** A guide on a pulled edge that the room's edge or another piece's edge lines up with. */
function edgeGuide(edge: number, landed: Span, others: Span[], axis: Axis): Guide | null {
  if (same(edge, 0) || same(edge, roomAlong(axis))) return { axis, at: edge, from: 0, to: roomAlong(crossOf(axis)) };
  const lined = others.filter((other) => same(other.start, edge) || same(end(other), edge));
  if (lined.length === 0) return null;
  const all = [landed, ...lined];
  return { axis, at: edge, from: Math.min(...all.map((span) => span.crossStart)), to: Math.max(...all.map(crossEnd)) };
}

/**
 * Where a resized piece lands when its `handle` is pulled by `dx` and `dy`, and what to draw.
 * With `keep`, a corner keeps the piece's proportions: the side that went further leads (and
 * snaps), the other follows, and both stay inside the room and above the smallest side.
 */
export function snapResize(start: Rect, handle: Handle, dx: number, dy: number, others: Rect[], distance: number, more: SnapMore = {}): Snapped {
  const release = Math.max(more.release ?? distance, distance);
  const pulls = { x: handle.includes("e") ? "end" : handle.includes("w") ? "start" : null, y: handle.includes("s") ? "end" : handle.includes("n") ? "start" : null } as const;
  const moved = { x: dx, y: dy };
  const matched: { x: number | null; y: number | null } = { x: null, y: null };
  const held: Held = { x: null, y: null };
  const keep = Boolean(more.keep && pulls.x && pulls.y);
  const grown = { x: pulls.x === "end" ? dx : -dx, y: pulls.y === "end" ? dy : -dy };
  const lead: Axis = Math.abs(grown.x) / start.width >= Math.abs(grown.y) / start.length ? "x" : "y";
  const snapping: Axis[] = keep ? [lead] : ["x", "y"];
  for (const axis of snapping) {
    const pull = pulls[axis];
    if (!pull) continue;
    const span = spanOf(start, axis);
    const raw = pull === "end" ? end(span) + moved[axis] : span.start + moved[axis];
    const snap = snapEdge(raw, pull === "end" ? span.start : end(span), pull === "end", others.map((other) => spanOf(other, axis)), distance, axis, release, more.held?.[axis] ?? null);
    moved[axis] += snap.delta;
    matched[axis] = snap.size;
    held[axis] = snap.held;
  }
  const rect = keep ? inProportion(start, handle, lead, lead === "x" ? start.width + (pulls.x === "end" ? moved.x : -moved.x) : start.length + (pulls.y === "end" ? moved.y : -moved.y)) : resized(start, handle, moved.x, moved.y);

  const guides: Guide[] = [];
  const sizes: SizeMark[] = [];
  for (const axis of snapping) {
    const pull = pulls[axis];
    if (!pull) continue;
    const landed = spanOf(rect, axis);
    const guide = edgeGuide(pull === "end" ? end(landed) : landed.start, landed, others.map((other) => spanOf(other, axis)), axis);
    if (guide) guides.push(guide);
    const index = matched[axis];
    const side = axis === "x" ? "width" : "length";
    if (index !== null && same(spanOf(others[index], axis).size, landed.size)) sizes.push({ rect: others[index], side }, { rect, side });
  }
  return { rect, guides, gaps: [], sizes, held };
}

/** The piece pulled by a corner to `size` along `lead`, in its own proportions, in whole units inside the room. */
function inProportion(start: Rect, handle: Handle, lead: Axis, size: number): Rect {
  const ratio = start.width / start.length;
  const roomWidth = handle.includes("e") ? ROOM_WIDTH - start.x : start.x + start.width;
  const roomLength = handle.includes("s") ? ROOM_LENGTH - start.y : start.y + start.length;
  const low = Math.max(MIN_SIDE, MIN_SIDE * ratio);
  const high = Math.min(roomWidth, roomLength * ratio);
  // Too long and thin to change size in proportion and stay a piece the room takes.
  if (high < low) return start;
  const wide = Math.min(Math.max(lead === "x" ? size : size * ratio, low), high);
  const width = Math.min(Math.max(Math.round(wide), MIN_SIDE), roomWidth);
  const length = Math.min(Math.max(Math.round(wide / ratio), MIN_SIDE), roomLength);
  return { x: handle.includes("e") ? start.x : start.x + start.width - width, y: handle.includes("s") ? start.y : start.y + start.length - length, width, length };
}
