# Floor plan layout: pick several, move and line up (DAN-156)

Approved by RK on 15 Dec 2026 ("Go", on the design below). Linear: DAN-156,
under DAN-28, a follow-up to DAN-155.

## Intent

The layout editor (DAN-155) works on one table or piece at a time. Laying out a
real room means moving a row of tables together and lining them up. The owner
should pick several at once, move them as one, and line them up or space them
evenly, on a computer or an iPad.

## Design (as approved)

**Picking several**

- Drag a box on empty floor, with a mouse or a finger: everything the box
  touches is picked.
- Shift-click (or Ctrl or Cmd and click) adds or takes away one piece.
- Ctrl or Cmd and A picks everything in the room. Escape lets go.

**With two or more picked**, a bar shows above the room:

- **Line up:** Left, Centre, Right, Top, Middle, Bottom. They line up with the
  outline of what is picked: Left moves each to the leftmost edge.
- **Space evenly:** Across and Down, for three or more. The first and the last
  stay where they are; the others move so the gaps between them are equal.
- **Delete** takes them all off, except tables with open orders. It says how
  many stayed.

**Moving**

- Drag any picked piece: they all move, and their outline snaps as one block
  to the other pieces and the room, with the same guides as one piece.
- The arrow keys nudge them all (5 units, 25 with Shift).
- Undo puts back a whole move, line-up or spacing in one step.

**Rules**

- Everything stays inside the room. A group stops at the room's edge as a
  whole, so the pieces keep their places relative to each other.
- The name or label menu, and the eight handles, show only when one piece is
  picked.
- A tap on a picked piece, without dragging, picks only that piece and opens
  its menu.

## Approaches

1. **Extend the editor's own pointer handling (chosen).** The pick becomes a
   list. Group moves, lining up and spacing are pure functions beside the
   other draft changes, each unit tested. No new dependency.
2. **A selection library.** Nothing in the project uses one. The work that
   matters, which is snapping a group and keeping it in the room, would still
   be ours.

## Left to the builder

- Icons come from lucide's align icons. Every button has a visible name or a
  label for screen readers.
- The Chinese wording.

## Plan

| Step | What | Check |
|------|------|-------|
| 1 | `src/lib/floor-draft.ts`: `rectIn`, `boxOf`, `pickedBy`, `boundsOf`, `shifted`, `moveMany`, `lineUp`, `spaceOut`, `removeMany`; tests first in `floor-draft.test.ts` | vitest |
| 2 | `src/components/floor-layout-editor.tsx`: a list of picked pieces, the drag box, group drag with snapping, the group bar, arrow keys and Delete for the group, Ctrl or Cmd and A | tsc, eslint |
| 3 | `src/lib/i18n.ts`: the bar's words in English and Chinese; the hint names the box | tsc |
| 4 | `e2e/floor-layout.spec.ts`: box-pick three tables, drag them together, Top, Space across, Shift-click, Delete with a busy table, Undo; an iPad box pick with a finger | Playwright on the local cloud |
| 5 | README, wiki, decision log, Linear with pictures | link check |
