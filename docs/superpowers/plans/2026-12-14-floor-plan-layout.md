# Floor plan layout editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner lays out each room of the floor plan by dragging and resizing rectangles (tables and room pieces), with smart-guide snapping, and the layout is saved in the Dan cloud and shown the same on every device; the Floor plan link shows only while table service is on.

**Architecture:** The cloud's floor plan gains an optional place per table and a list of room pieces, in whole units of a 1600 by 1000 room, checked on save and kept when an older client leaves them out. The dashboard turns each room into rectangles with one pure function used by both the live view and a new layout editor; snapping and the editor's changes are pure functions with unit tests; the editor uses Pointer Events on plain positioned elements.

**Tech Stack:** Rust (async-graphql 7, MongoDB) in `/home/user/cloud/server`; Next.js, React, TypeScript, Tailwind, Vitest and Playwright in `/home/user/dashboard`.

**Spec:** `docs/superpowers/specs/2026-12-14-floor-plan-layout-design.md` (dashboard repo).

## Global Constraints

- Room: `ROOM_WIDTH = 1600`, `ROOM_LENGTH = 1000` units; all positions and sizes are whole units.
- Smallest side `MIN_SIDE = 30` units; up to `MAX_PIECES = 100` room pieces; piece label up to 24 characters; up to 200 tables and 12 areas as now.
- Error code for a place or piece outside the room or too small: `bad_place`, message in English then Chinese.
- Snap distance 6 screen pixels; nudge 5 units, 25 with Shift; undo up to 100 changes.
- Add table: 120 by 120 units, square. Add piece: 320 by 120 units, no label.
- Copy in English and Traditional Chinese; "item(s)", never "dish(es)"; no em dashes anywhere.
- No new dependencies. No formatter run across files. No model names in code, commits or docs.
- Commits end with `Claude-Session: https://claude.ai/code/session_01DPRCTMuL8XqRhNm53nPRJt` only. Commit with `git -c core.hooksPath=/dev/null commit`. Push cloud and dashboard with `git push origin HEAD:main HEAD:claude/festive-galileo-yrt3y0`; on rejection, `git fetch origin main && git merge --no-edit FETCH_HEAD`, rerun tests, push.
- The cloud ships first: the dashboard builds against the new contract.

## Review Focus

1. A tablet that has not reloaded saves the tables list without places or pieces: the saved layout must survive. (Task 1 tests it.)
2. A table added from the tables list after a layout exists has no place: it must not land on top of a placed table. (Task 2 tests it.)
3. Dragging on a touch screen must not scroll the page, and a tap must not count as a drag. (Task 6 e2e on a touch context.)
4. A piece pulled or dragged past the room's edge, or resized below 30 units, must stop at the edge or the smallest side, never be saved outside (the cloud would refuse it). (Task 4 tests the clamps.)
5. Removing an area in the tables editor must not leave pieces pointing at it (the cloud refuses that). (Task 2 tests `removeArea`.)

---

### Task 1: Cloud contract for places and room pieces

**Files:**
- Modify: `/home/user/cloud/server/src/floor.rs`
- Modify: `/home/user/cloud/server/src/schema.rs` (`save_floor_plan` takes `FloorPlanInput`)
- Modify: `/home/user/cloud/server/src/tables.rs` (`FloorPlan { .. }` and `FloorTable { .. }` literals gain the new fields)
- Modify: `/home/user/cloud/server/schema.graphql` (regenerated)
- Modify: `/home/user/cloud/server/README.md` (Floor plan section, `saveFloorPlan` row, `bad_place` error row)
- Test: `/home/user/cloud/server/src/floor.rs` (unit), `/home/user/cloud/server/tests/floor.rs` (GraphQL round trip)

**Interfaces:**
- Produces (GraphQL, owner API):
  - `type FloorPlace { x: Int! y: Int! width: Int! length: Int! round: Boolean! }`, input `FloorPlaceInput` the same.
  - `FloorTable.place: FloorPlace` (nullable); `FloorTableInput.place: FloorPlaceInput` (nullable).
  - `type FloorPiece { id: String! areaId: String label: String x: Int! y: Int! width: Int! length: Int! }`, input `FloorPieceInput` the same.
  - `FloorPlan.pieces: [FloorPiece!]!`; `FloorPlanInput { areas: [FloorAreaInput!]! tables: [FloorTableInput!]! pieces: [FloorPieceInput!] }` (pieces nullable).
- Produces (Rust): `pub const ROOM_WIDTH: i32 = 1600; pub const ROOM_LENGTH: i32 = 1000; pub const MIN_SIDE: i32 = 30; pub const MAX_PIECES: usize = 100; pub const MAX_LABEL_CHARS: usize = 24;` `pub struct FloorPlanInput`, `pub fn merged(input: FloorPlanInput, before: &FloorPlan) -> FloorPlan`, `pub async fn save_floor_plan(store, input: FloorPlanInput) -> DanResult<FloorPlan>`.

- [ ] **Step 1: Write the failing unit tests in `floor.rs`**

```rust
#[test]
fn places_and_pieces_stay_inside_the_room() {
    // inside: kept, label tidied, empty label becomes None
    // x + width > 1600, y + length > 1000, x < 0, width < 30: each bad_place
    // a piece in an area not on the plan: invalid; two pieces with one id: invalid
    // MAX_PIECES + 1 pieces: invalid
}

#[test]
fn an_older_client_keeps_the_saved_layout() {
    // before: table t1 placed, pieces p1 (area in) and p2 (no area)
    // input: t1 with place None, pieces None -> t1 keeps its place, both pieces kept
    // input without area "in" and pieces None -> p1 dropped, p2 kept
    // input pieces Some(vec![]) -> no pieces
    // input t1 with a new place -> the new place
}
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd /home/user/cloud/server && cargo test -q --lib floor`
Expected: does not compile (no `place`, `pieces`, `merged`).

- [ ] **Step 3: Implement in `floor.rs`**

`FloorPlace` derives `SimpleObject, InputObject` (input name `FloorPlaceInput`), `Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize`. `FloorTable.place: Option<FloorPlace>` with `#[serde(default, skip_serializing_if = "Option::is_none")]`. `FloorPiece` derives like `FloorArea` (input name `FloorPieceInput`), `area_id` and `label` optional with the same serde attributes. `FloorPlan` keeps `SimpleObject` and serde, gains `pieces: Vec<FloorPiece>`, and loses `InputObject`. New `FloorPlanInput` (`InputObject`) with `areas`, `tables`, `pieces: Option<Vec<FloorPiece>>`. `merged` fills each table's `None` place from `before` by id and `None` pieces from `before.pieces` filtered to areas still in the input (or no area). `checked` adds: each place and piece inside the room with each side at least `MIN_SIDE` (`bad_place`: "Keep every table and piece inside the room, at least 30 units a side. 請把枱和物件放在房間內。"), pieces at most `MAX_PIECES`, piece ids by `good_id` and unique, a piece's area on the plan, labels tidied by whitespace and at most `MAX_LABEL_CHARS` (`bad_label`). `save_floor_plan` loads `before`, calls `merged`, then `checked`, then the busy-table check as now.

- [ ] **Step 4: Update `schema.rs` and `tables.rs`**

`save_floor_plan(&self, ctx, plan: crate::floor::FloorPlanInput)`; doc comment names `bad_place` and the keeping rules. In `tables.rs`, every `FloorPlan { .. }` literal gains `pieces: Vec::new()`, and every `FloorTable { .. }` literal gains `place: None`. Also the unit-test helpers in `floor.rs`.

- [ ] **Step 5: Add the GraphQL round trip to `tests/floor.rs`**

`a_layout_is_saved_checked_and_kept_by_an_older_client`: save a plan with `t1` placed `{x:100,y:200,width:120,length:80,round:true}` and a piece `{id:"p1", label:" Bar ", x:0,y:0,width:400,length:100}`; read `floorPlan { tables { id place { x y width length round } } pieces { id areaId label x y width length } }` and see both, the label as `Bar`. Save again with `tables` only (no `place`, no `pieces`): both kept. Save a piece with `x: 1500, width: 200`: error `bad_place`. Save with `pieces: []`: none left.

- [ ] **Step 6: Run the cloud tests**

Run: `cd /home/user/cloud/server && DAN_TEST_MONGODB_URI=mongodb://127.0.0.1:27017 cargo test -q 2>&1 | grep -E "test result|FAILED|panicked"`
Expected: the schema file test fails until Step 7; every other test passes.

- [ ] **Step 7: Regenerate the schema and update the README**

Run: `cd /home/user/cloud/server && cargo run -q -- schema > schema.graphql && cargo run -q -- schema --public > public.graphql && git diff --stat`
Expected: `schema.graphql` changes (FloorPlace, FloorPiece, FloorPlanInput); `public.graphql` unchanged. README: the `saveFloorPlan` row, the Floor plan section ("The layout", the room in units, places, pieces, the keeping rules, DAN-155) and a `bad_place`, `bad_label` row.

- [ ] **Step 8: Full cloud suites and clippy, then commit and push**

Run: `DAN_TEST_MONGODB_URI=mongodb://127.0.0.1:27017 cargo test -q` in `/home/user/cloud/server` and `/home/user/cloud`; `cargo clippy -q --all-targets` in both. Expected: all pass; clippy shows only the existing `large_enum_variant` warning in `public.rs`. Commit "The floor plan keeps where each table is and the room's pieces (DAN-155)" and push to main and the branch. Rebuild `target/debug/dan-cloud` and restart the local cloud (`bash $S/o/stack.sh cloud`).

---

### Task 2: Dashboard plan types and rooms as rectangles

**Files:**
- Modify: `src/lib/floor.ts` (types, `PLAN`, `saveFloorPlan`, `removeArea`, `roomChoices`, `EMPTY_PLAN`, header comment)
- Create: `src/lib/floor-room.ts`
- Test: `src/lib/floor-room.test.ts`, `src/lib/floor.test.ts`

**Interfaces:**
- Produces in `floor.ts`: `export type FloorPlace = { x: number; y: number; width: number; length: number; round: boolean }`; `FloorTable` gains `place: FloorPlace | null`; `export type FloorPiece = { id: string; areaId: string | null; label: string | null; x: number; y: number; width: number; length: number }`; `FloorPlan` gains `pieces: FloorPiece[]`; `newId(prefix: "t" | "a" | "p")`.
- Produces in `floor-room.ts`:
  - `export const ROOM_WIDTH = 1600, ROOM_LENGTH = 1000, MIN_SIDE = 30, MAX_PIECES = 100, MAX_LABEL_CHARS = 24;`
  - `export type Rect = { x: number; y: number; width: number; length: number };`
  - `export type RoomTable = Rect & { id: string; round: boolean; placed: boolean };`
  - `export function roomKeyOf(areaId: string | null, plan: FloorPlan): string` ("none" for no area or an area not on the plan).
  - `export function piecesIn(plan: FloorPlan, key: string): FloorPiece[]`.
  - `export function tablesIn(plan: FloorPlan, key: string): FloorTable[]`.
  - `export function roomRects(tables: FloorTable[], pieces: FloorPiece[]): RoomTable[]` (same order as `tables`).
  - `export function freeSpot(size: { width: number; length: number }, taken: Rect[], near?: { x: number; y: number }): { x: number; y: number }`.
  - `export function nextTableName(names: string[], from?: string): string`.
  - `export function percentOf(rect: Rect): { left: string; top: string; width: string; height: string }`.

- [ ] **Step 1: Write failing tests**

```ts
// floor-room.test.ts
it("uses a table's place, and derives the rest from today's room", ...)
  // 3 tables, none placed -> centres match placeTables(3) seats, square sides = size% of 1600
it("moves a derived table that would sit on a placed one to a free spot", ...)
  // t1 placed exactly where t2's derived square would go -> t2 does not overlap t1
it("finds the first free spot nearest the middle, inside the room", ...)
  // empty room -> centred; room full along the middle -> another spot, still inside 0..1600 x 0..1000
it("names the next table after the one copied, or after the highest number", ...)
  // ["1","2","5"] -> "6"; from "A1" with ["A1"] -> "A2"; from "5" with ["5","6"] -> "7"; [] -> "1"
it("turns a rectangle into percentages of the room", ...)
  // {x:160,y:100,width:320,length:200} -> left 10%, top 10%, width 20%, height 20%

// floor.test.ts
it("removing an area drops its pieces and keeps its tables' places", ...)
it("lists the room for no area when a piece is there, even with every table in an area", ...)
it("sends the layout from the layout editor, and none from the tables editor", ...) // planInput(plan, true) has places and pieces; planInput(plan, false) has no place keys and pieces null
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run src/lib/floor-room.test.ts src/lib/floor.test.ts`
Expected: FAIL (module and exports missing).

- [ ] **Step 3: Implement**

`PLAN = "areas { id name } tables { id name areaId place { x y width length round } } pieces { id areaId label x y width length }"`. Export `planInput(plan: FloorPlan, layout: boolean)` used by `saveFloorPlan(cloud, plan, { layout })`: with `layout` it sends each table's `place` (null when none) and `pieces`; without it (the tables editor) it sends no `place` and `pieces: null`, so the cloud keeps the latest layout. `EMPTY_PLAN` gains `pieces: []`. `addTables` gives `place: null`. `removeArea` also drops pieces with that `areaId`. `roomChoices` lists "none" when any table or piece is in no area (or in an area not on the plan). In `roomRects`, a derived seat becomes a square of side `round(seat.size / 100 * ROOM_WIDTH)` centred at `(seat.x% of 1600, seat.y% of 1000)`, clamped inside the room, `round` true only for `"round"`; derived tables are taken in order, and any that overlaps an already placed rect is moved by `freeSpot`. `freeSpot` scans candidate positions in rings outward from `near` (default the room's middle) in steps of 20 units and returns the first that stays inside the room and overlaps nothing in `taken`, with a 10-unit margin; if none, `near` clamped inside. Update the header comment of `floor.ts` and of `floor-layout.ts` (the cloud now keeps a place; derived seats are for tables without one).

- [ ] **Step 4: Run the tests, typecheck and lint**

Run: `npx vitest run src/lib && npx tsc --noEmit -p . && npx eslint src/lib/floor.ts src/lib/floor-room.ts`
Expected: PASS, no type or lint errors. (The page still compiles: fix any `FloorTable` literal missing `place`.)

- [ ] **Step 5: Commit**

---

### Task 3: Snapping

**Files:**
- Create: `src/lib/floor-snap.ts`
- Test: `src/lib/floor-snap.test.ts`

**Interfaces:**
- Consumes: `Rect`, `ROOM_WIDTH`, `ROOM_LENGTH`, `MIN_SIDE` from `floor-room.ts`.
- Produces:
  - `export type Guide = { axis: "x" | "y"; at: number; from: number; to: number }` (a line at `x = at` from `y = from` to `to`, or the other way round).
  - `export type GapMark = { axis: "x" | "y"; from: number; to: number; at: number }` (one equal gap, drawn across at `at`).
  - `export type SizeMark = { rect: Rect; side: "width" | "length" }`.
  - `export type Snapped = { rect: Rect; guides: Guide[]; gaps: GapMark[]; sizes: SizeMark[] }`.
  - `export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw"`.
  - `export function snapDistance(roomPixelsWide: number, pixels?: number): number` (units for 6 px by default).
  - `export function snapMove(moving: Rect, others: Rect[], distance: number): Snapped`.
  - `export function snapResize(start: Rect, handle: Handle, dx: number, dy: number, others: Rect[], distance: number): Snapped`.
  - `export function clampMove(rect: Rect): Rect`, `export function resized(start: Rect, handle: Handle, dx: number, dy: number): Rect` (no snapping; keeps `MIN_SIDE` and the room).

- [ ] **Step 1: Write failing tests**

```ts
it("snaps a left edge to another piece's left edge within the distance, with a guide", ...)
  // other {x:100,y:0,w:100,l:100}; moving {x:104,y:300,...}, distance 6 -> x 100, a guide axis "x" at 100 from 0 to 300+l
it("does not snap past the distance", ...) // moving x 107 -> stays 107, no guides
it("snaps centres and to the room's edges and centre lines", ...)
  // moving centre 803 across -> 800; moving right edge 1597 -> 1600
it("snaps across and down separately", ...)
it("snaps to the middle of two pieces in a row, and to a gap the row already has", ...)
  // A {x:0,w:100}, B {x:400,w:100}, moving w 100 at x 197 -> 200, two GapMarks of 100
  // A {x:0,w:100}, B {x:150,w:100} (gap 50), moving at x 298 -> 300 (gap 50 again), GapMarks for both gaps
it("ignores pieces that are not in the same row for gaps", ...)
it("snaps a pulled edge to another edge and the room's edge, and the size to another piece's", ...)
  // resize "e" so width 118 near other's width 120 -> 120 with a SizeMark; right edge 1596 -> 1600
it("keeps the smallest side and the room when resizing", ...) // resized(... "w", dx 5000) -> width 30, inside
it("turns 6 screen pixels into units for the room's width on screen", ...) // snapDistance(800) === 12
```

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run src/lib/floor-snap.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement**

Across: candidates are the moving rect's left, centre and right against each other rect's left, centre and right and the room's 0, 800 and 1600; the smallest absolute difference within `distance` wins; ties prefer an edge over a centre. Then equal gaps across among others overlapping the moving rect top to bottom: between the nearest left and right neighbours (middle), or the moving rect's gap to one neighbour equal to an existing gap between two others in that row; a gap snap replaces an edge snap only when it is closer. Down is the same with top, middle, bottom and columns. Guides span from the smallest to the largest coordinate of the rects that line up on that line. After snapping, `clampMove`. Resizing moves only the pulled edges: each pulled edge snaps to other edges and the room's edges, then the width (for e, w and corners) snaps to another rect's width and the length to another rect's length; the closer of the edge or the size snap wins; then `MIN_SIDE` and the room.

- [ ] **Step 4: Run the tests and lint**

Run: `npx vitest run src/lib/floor-snap.test.ts && npx eslint src/lib/floor-snap.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

---

### Task 4: The layout draft and its changes

**Files:**
- Create: `src/lib/floor-draft.ts`
- Test: `src/lib/floor-draft.test.ts`

**Interfaces:**
- Consumes: `FloorPlan`, `FloorTable`, `FloorPiece`, `newId` (floor.ts); `roomRects`, `freeSpot`, `nextTableName`, `tablesIn`, `piecesIn`, `ROOM_*`, `MIN_SIDE`, `MAX_PIECES` (floor-room.ts); `MAX_TABLES` (tables.ts).
- Produces:
  - `export type Draft = { plan: FloorPlan; past: FloorPlan[] }` (at most 100 in `past`).
  - `export function startDraft(plan: FloorPlan): Draft` (every table in a room gets its rectangle from `roomRects` as its place, so the editor and Save have a place for each).
  - `export function change(draft: Draft, next: FloorPlan): Draft` (pushes the current plan to `past`; no push when equal).
  - `export function undo(draft: Draft): Draft`.
  - `export function changed(draft: Draft, saved: FloorPlan): boolean`.
  - `export type PieceRef = { kind: "table" | "piece"; id: string }`.
  - `export function setRect(plan: FloorPlan, ref: PieceRef, rect: Rect): FloorPlan`.
  - `export function addTable(plan: FloorPlan, roomKey: string): { plan: FloorPlan; id: string } | null` (null at 200 tables).
  - `export function addPiece(plan: FloorPlan, roomKey: string): { plan: FloorPlan; id: string } | null` (null at 100 pieces).
  - `export function copyOf(plan: FloorPlan, ref: PieceRef): { plan: FloorPlan; id: string } | null`.
  - `export function remove(plan: FloorPlan, ref: PieceRef): FloorPlan`.
  - `export function rename(plan: FloorPlan, tableId: string, name: string): FloorPlan | "same_table" | "bad_table"` (the cloud's rules: tidied, 1 to 10 letters, digits, spaces or hyphens; compared ignoring case and spaces).
  - `export function setRound(plan: FloorPlan, tableId: string, round: boolean): FloorPlan`.
  - `export function setLabel(plan: FloorPlan, pieceId: string, label: string): FloorPlan` (tidied, at most 24, empty becomes null).
  - `export function nudge(rect: Rect, key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown", far: boolean): Rect` (5 or 25 units, clamped).

- [ ] **Step 1: Write failing tests**

```ts
it("gives every table a place when the editor opens, where the room drew it", ...)
it("undoes up to 100 changes, one at a time", ...) // 101 changes -> 100 undos possible, then no-op
it("adds a table with the next number, square, 120 by 120, in a free spot of the room", ...)
it("adds a piece 320 by 120 with no label, in the room's area", ...) // roomKey "none" -> areaId null
it("copies a table beside it with the next free name, and a piece with its label", ...)
it("refuses a second table of the same name, or a name a new order would not take", ...) // "a1" vs "A1" -> same_table; "<b>" -> bad_table
it("tidies a label and drops an empty one", ...) // "  Bar  " -> "Bar"; "  " -> null
it("nudges by 5, or 25 with Shift, and stays in the room", ...)
it("says when the draft differs from what was saved", ...)
it("stops adding at 200 tables and 100 pieces", ...)
```

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run src/lib/floor-draft.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** the functions above, each returning a new plan.

- [ ] **Step 4: Run the tests and lint**

Run: `npx vitest run src/lib && npx eslint src/lib/floor-draft.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

---

### Task 5: The live view draws the saved layout; the menu link needs table service

**Files:**
- Modify: `src/components/floor-plan.tsx` (room rendering, `TableTile` positioning, room pieces behind)
- Modify: `src/lib/nav.ts`, `src/lib/nav.test.ts`
- Modify: `e2e/floor-plan.spec.ts` (first block: no link while table service is off)

**Interfaces:**
- Consumes: `roomRects`, `tablesIn`, `piecesIn`, `percentOf` (floor-room.ts).
- Produces: `TableTile` takes `rect: RoomTable` in place of `seat: Seat`; `data-shape` is `round` or `square`. A room piece in the live view is `<div data-testid="floor-piece" data-label=…>` with `aria-hidden` and `pointer-events-none`.

- [ ] **Step 1: Update `nav.test.ts` to the new rule and see it fail**

```ts
it("shows Floor plan only while table service is on", () => {
  expect(NAV_ITEMS.find((item) => item.href === FLOOR_ROUTE)?.tables).toBe(true);
  expect(visibleNav(NAV_ITEMS, { tables: false, kitchen: false }).some((item) => item.href === FLOOR_ROUTE)).toBe(false);
  expect(visibleNav(NAV_ITEMS, { tables: true, kitchen: false }).some((item) => item.href === FLOOR_ROUTE)).toBe(true);
});
```

Run: `npx vitest run src/lib/nav.test.ts` -> FAIL.

- [ ] **Step 2: Gate the link** (`tables: true` on the Floor plan item; update the comment: RK, 14 Dec 2026, DAN-155, reversing 13 Dec) and see the test pass.

- [ ] **Step 3: Draw rooms from rectangles**

For each room choice other than off-plan: `const rects = roomRects(tablesIn(shown, key), piecesIn(shown, key))`; the off-plan room keeps `placeTables` turned into rects the same way (no places there). Pieces first, each `percentOf(piece)`, `rounded-md border border-rule/70 bg-tint-2/60`, label centred in `type-hint text-ink-soft`. Tables by `percentOf(rect)`, `rounded-full` when round else `rounded-md`; drop `aspect-square` and the translate; the name stays centred and shrinks to fit (`overflow-hidden`, `min-h-0`). Remove the `Seat`/`TableShape` imports that are no longer used.

- [ ] **Step 4: Update the e2e's opening**

The first block of `e2e/floor-plan.spec.ts` checks the link is absent with table service off (`await expect(link).toHaveCount(0)`), a direct visit to `/shop/floor` still says "Switch it on in Settings, Ordering.", and the link is there after `tableService`.

- [ ] **Step 5: Verify**

Run: `npx tsc --noEmit -p . && npx vitest run && bash $S/d143.sh e2e e2e/floor-plan.spec.ts e2e/table-calls.spec.ts e2e/phone.spec.ts`
Expected: all pass.

- [ ] **Step 6: Commit**

---

### Task 6: The layout editor

**Files:**
- Create: `src/components/floor-layout-editor.tsx`
- Modify: `src/components/floor-plan.tsx` (the **Edit layout** button `data-testid="floor-layout"`, beside Edit floor plan, owner only; opens the editor in place of the live view)
- Modify: `src/lib/i18n.ts` (en and zh copy below)
- Create: `e2e/floor-layout.spec.ts`

**Interfaces:**
- Consumes: Tasks 2 to 4; `saveFloorPlan` (floor.ts); `placeBeside` (floor-layout.ts) for the piece menu; `useDock` and `Button` as `FloorEditor` uses them.
- Produces: `export function FloorLayoutEditor({ plan, now, cloud, onSaved, onCancel }: { plan: FloorPlan; now: TableNow[]; cloud: { url: string; token: string }; onSaved: (plan: FloorPlan) => void; onCancel: () => void })`.
- Test ids: `floor-layout-editor`, `floor-layout-room` (with `data-area`), `floor-layout-area-tab`, `floor-layout-add-table`, `floor-layout-add-piece`, `floor-layout-snap` (a switch, `aria-checked`), `floor-layout-undo`, `floor-layout-save`, `floor-layout-cancel`, `floor-layout-item` (with `data-kind`, `data-id`, `data-name` or `data-label`, `data-round`, `data-x`, `data-y`, `data-width`, `data-length` in units), `floor-layout-handle` (with `data-handle`), `floor-layout-guide`, `floor-layout-gap`, `floor-layout-size`, `floor-layout-menu`, `floor-layout-name`, `floor-layout-label`, `floor-layout-label-pick` (with `data-label`), `floor-layout-round`, `floor-layout-square`, `floor-layout-copy`, `floor-layout-delete`, `floor-layout-busy`, `floor-layout-error`.

Copy (en / zh):
- `floorLayout`: "Edit layout" / "編輯佈局"
- `floorLayoutHint`: "Drag a table or piece to move it. Pull its edges to change its size. Tap it for more." / "拖動枱或物件來移動，拉邊框改大小，點一下有更多選項。"
- `floorLayoutAddTable`: "Add table" / "加枱"
- `floorLayoutAddPiece`: "Add piece" / "加物件"
- `floorLayoutSnap`: "Snap" / "對齊"
- `floorLayoutUndo`: "Undo" / "復原"
- `floorLayoutSave`: "Save layout" / "儲存佈局"
- `floorLayoutSaving`: "Saving…" / "儲存中…"
- `floorLayoutLeave`: "Leave without saving your layout?" / "未儲存佈局，確定離開？"
- `floorLayoutName`: "Name" / "名稱"
- `floorLayoutLabel`: "Label" / "標籤"
- `floorLayoutRound`: "Round" / "圓形"; `floorLayoutSquare`: "Square" / "方形"
- `floorLayoutCopy`: "Copy" / "複製"; `floorLayoutDelete`: "Delete" / "刪除"
- `floorLayoutBusy`: "This table has open orders, so it stays." / "這張枱仍有未完成的單，不能刪除。"
- `floorLayoutPiece`: "Piece" / "物件"
- `floorLayoutBar`: "Bar" / "吧枱"; `floorLayoutKitchen`: "Kitchen" / "廚房"; `floorLayoutWall`: "Wall" / "牆"; `floorLayoutDoor`: "Door" / "門"
- `floorLayoutFull`: "Up to 200 tables and 100 pieces." / "最多 200 張枱及 100 件物件。"
- `floorLayoutSameName`: "Another table has this name." / "已有同名的枱。"
- `floorLayoutBadName`: "Up to 10 letters, numbers, spaces or hyphens." / "最多 10 個字母、數字、空格或連字號。"
- `floorLayoutWider`: "Edit the layout on a tablet or a computer." / "請用平板或電腦編輯佈局。"

- [ ] **Step 1: Write the e2e, failing** (`e2e/floor-layout.spec.ts`, against the local cloud like `floor-plan.spec.ts`)

Test 1 (desktop 1280 by 900): a shop with table service, areas Inside (tables 1-4) and Outside (5). Open Edit layout. Drag table 1 so its left edge comes within 3 px of table 2's left edge: on release its `data-x` equals table 2's, and a guide showed during the drag. Pull table 1's `e` handle: `data-width` grows. Menu, Round: `data-round="true"`. Add piece, label Bar (from the pick). Undo takes the label off; Undo again takes the piece away; Add piece and Bar again. Snap off: the same drag lands off the edge. Save. Reload the page: the live view shows table 1 round at the same place (`data-shape="round"`, its `style` percentages) and a `floor-piece` labelled Bar. Edit layout again, move a table, Cancel: the leave question shows (accept `dialog`), the live view is unchanged. A picture of the editor mid-drag with a guide, and of the saved live view (`DAN_PICTURES`).

Test 2 (touch, `hasTouch`, 834 by 1112, iPad size): drag a table with touch events (`page.touchscreen` or dispatched pointer events with `pointerType: "touch"`): it moves and the page does not scroll (`window.scrollY` unchanged). A tap opens its menu. Picture.

Test 3 (phone 390 by 844): the live view of the saved layout fits the width, Edit layout is not offered and the page says to use a tablet or a computer; a picture.

Run: `bash $S/d143.sh e2e e2e/floor-layout.spec.ts` -> FAIL (no Edit layout).

- [ ] **Step 2: Build the editor**

- Room: `relative aspect-[16/10] w-full touch-none select-none` with a `ResizeObserver` for its pixel width; `toUnits(px) = px * ROOM_WIDTH / width`.
- Items: absolutely positioned by `percentOf`; pieces first, tables on top; each a `button` with `aria-label` (table name, or the piece's label or "Piece").
- Drag: `pointerdown` on an item stores the start rect and pointer, calls `setPointerCapture`; `pointermove` past 3 px starts a drag and sets the live rect from `snapMove(clampMove(start + delta), others, distance)` unless Snap is off or `event.altKey`; `pointerup` commits with `change` (one undo step per drag) or, with no drag, chooses the item and opens its menu.
- Resize: 8 handles on the chosen item, each at least 24 px to touch; the same flow with `snapResize`.
- Guides, gap marks and size marks are drawn only while dragging, as thin accent lines in the room.
- Keyboard on a chosen item: arrows `nudge`, Delete or Backspace `remove` (not a busy table), Escape lets go.
- Menu beside the chosen item (`placeBeside`), `data-floor-keep`: name or label field (save on Enter or blur; errors shown under it), Round and Square, Copy, Delete (a busy table shows `floorLayoutBusy` instead).
- Below 768 px wide the Edit layout button is not shown; the page shows `floorLayoutWider` under the area tabs for the owner.
- Toolbar: area tabs (rooms from `roomChoices` without off-plan; "none" too when the plan has no areas), Add table, Add piece (disabled at the limits, with `floorLayoutFull`), Snap switch (kept in `localStorage` under `dan.floorSnap`, in try and catch), Undo (disabled with no past).
- Save and Cancel in the same dock as `FloorEditor`. Save calls `saveFloorPlan(cloud, draft.plan, { layout: true })` and shows the cloud's message on error. Cancel and leaving with changes: `window.confirm(t("floorLayoutLeave"))`; `beforeunload` while changed; a capture `click` listener on `a[href]` while changed asks the same and stops the click if declined.

- [ ] **Step 3: Run the e2e and the floor plan suites until they pass**

Run: `npx tsc --noEmit -p . && npx eslint src/components/floor-layout-editor.tsx src/components/floor-plan.tsx && bash $S/d143.sh e2e e2e/floor-layout.spec.ts e2e/floor-plan.spec.ts`
Expected: all pass. Look at every picture.

- [ ] **Step 4: Commit and push the dashboard** (Tasks 2 to 6 together are fine if pushed once the e2e is green).

---

### Task 7: Docs, wiki, Linear

**Files:**
- Modify: dashboard `README.md` (Floor plan row: Edit layout, snapping, the menu rule; the e2e list: `floor-layout.spec.ts`, the changed opening of `floor-plan.spec.ts`; a new picture `docs/screenshots/floor-layout.png` if it reads well)
- Modify: wiki `01-Product/Shop-Dashboard.md` (Floor plan: Edit layout and snapping; the link shows only with table service), `04-Business/Business-Decision-Log.md` (RK, 14 Dec 2026, DAN-155: the owner lays out the room; the link needs table service, reversing 13 Dec), `02-Engineering/Cloud-GraphQL-API.md` (the floor plan's places and pieces), and any page that says the Floor plan link stays in the menu.

- [ ] **Step 1:** Update the docs; `python3 .agents/scripts/check-wiki-links.py` in the wiki; `last_updated: 2026-12-14`; grep the wiki for "stays in the menu" and "No drawing".
- [ ] **Step 2:** Commit and push the dashboard README and the wiki.
- [ ] **Step 3:** Linear DAN-155: a comment with what was built, the checks, the commits and the pictures (prepare_file_upload, then `bash $S/lput.sh`), ending `_Posted by Claude Code_`. The ticket stays In Progress.
- [ ] **Step 4:** Stop the local stack processes this session started, by pid. Give the completion table.
