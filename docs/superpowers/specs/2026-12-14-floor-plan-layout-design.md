# Floor plan layout editor: design (DAN-155)

Approved by RK on 14 Dec 2026 ("okay go"). Linear: DAN-155, under DAN-28.

## Intent

RK: "for the floorplan in dashboard, i need owner able to draw their own
restaurant with drag and drop like in a canvas, also hide the floorplan if it
is not active in setting from the nav." Then: "not Free drawing, but free
moving, we provide rectangle for them to edit the width and length, and free
placement", and "can we have snapping effect to help the owner setting the
layout".

Today the dashboard works out where each table sits from its place in the
list (`src/lib/floor-layout.ts`). The owner cannot say where the bar is, or put
table 5 by the window. The owner should be able to lay out each room the way
it really is, quickly, on a tablet or a computer, and staff should see that
room on every device.

## Goals

- **Edit layout** on the Floor plan page opens a layout editor. Each area is
  its own room, chosen with the same area tabs the page has.
- **Free placement.** There is no grid. Every piece is a rectangle. Drag it
  anywhere in the room; pull an edge or a corner to change its width and
  length.
- **Tables** are rectangles with their name, square-cornered or round. A
  round table with unequal sides is an oval.
- **Room pieces** are plain rectangles with an optional label, such as Bar,
  Kitchen, Wall or Door. They do not rotate.
- **Tap a piece** for its menu: Name (tables) or Label (room pieces),
  Round or Square (tables only), Copy, Delete.
- **Undo, Save, Cancel.** Leaving with unsaved changes asks first.
- **Existing tables** start where today's derived room puts them.
- **The live view** draws the room pieces faintly behind the tables. Tapping a
  table works as now. The layout is the same on every device, and touch works.
- **Snapping (smart guides):**
  - a piece's edges and centre snap to other pieces' edges and centres, with a
    thin guide line;
  - pieces snap to the room's edges and centre lines;
  - gaps in a row snap to equal spacing, with markers;
  - on resize, the width and length snap to match other pieces, and the edges
    snap to the room's edges;
  - the snap distance is a few screen pixels;
  - a Snap switch is on by default, and holding Alt while dragging skips
    snapping;
  - the arrow keys nudge the chosen piece; Shift with an arrow moves it further.
- **Menu:** the Floor plan link shows only while table service is on. This
  reverses the 13 Dec decision to keep the link in the menu, at RK's request.

## Non-goals

- Free drawing, lines, polygons or rotation.
- Seats, chairs or covers per table.
- A grid, or rooms of different shapes. Every room has the same size.
- Bookings. Tables keep their ids, as before, so bookings can come later.
- Changing the tables-and-areas editor ("Edit floor plan"), except where it
  must carry the new data through when it saves.

## Anti-goals

- A layout that looks different on a phone, a tablet and a computer.
- Losing a saved layout because an older dashboard tab saved the plan.
- Snapping that fights the owner: a piece that will not go where it is put.
- A drawing library, or a canvas element that a screen reader cannot read.

## Constraints

- RK's rule: the cloud contract comes first, then the dashboard. The
  dashboard does not work around a missing field.
- The cloud keeps the plan as one document (`floor_plan` setting).
  `saveFloorPlan` takes the whole plan and is for the owner only.
- Up to 200 tables and 12 areas, as now.
- Touch must work on an iPad. Mouse and keyboard must work on a computer.
- No new dependencies.
- Copy in English and Traditional Chinese. Use "item(s)", never "dish(es)".
  No em dashes.

## Approaches considered

1. **Extend the existing page with plain elements and pointer events (chosen).**
   Each piece is a positioned button, as tables are today. Dragging uses
   Pointer Events with pointer capture, which covers mouse, pen and touch.
   Snapping is pure functions with unit tests. No new dependency, and screen
   readers keep reading the tables as buttons.
2. **A canvas library (Konva, Fabric).** Gives dragging and handles for free,
   but adds a large dependency, draws to a canvas that screen readers cannot
   read, and the live view would need a second renderer.
3. **A drag-and-drop library (dnd-kit).** Built for lists and sortable boxes,
   not free placement with resize and guides. Most of the work would still be
   ours.

RK left the how to me. Approach 1 was chosen because it builds on what the
page already does and keeps one renderer for the editor and the live view.

## The cloud contract

### The room

Every room (each area, and the room for tables in no area) is
**1600 units wide and 1000 units long**: the same 16 by 10 shape the page
draws today. A unit is the same length across and down, so a square table is
square on every screen. All positions and sizes are whole units.

### A table's place

`FloorTable` gains `place: FloorPlace` (nullable).

```graphql
type FloorPlace { x: Int!  y: Int!  width: Int!  length: Int!  round: Boolean! }
```

- `x` and `y` are the table's top left corner, in units from the room's top
  left corner.
- `width` runs across the room and `length` runs down it, as RK named them.
- `round`: drawn round (an oval when the sides differ); otherwise square
  cornered.
- No place (null): the dashboard places the table itself, as today.

### Room pieces

`FloorPlan` gains `pieces: [FloorPiece!]!`.

```graphql
type FloorPiece { id: String!  areaId: String  label: String  x: Int!  y: Int!  width: Int!  length: Int! }
```

- `areaId` null: the piece is in the room for tables in no area.
- `label` is optional: up to 24 characters, tidied like an area name; empty
  becomes null.

### Checks (`saveFloorPlan`)

- Every table place and every piece lies inside the room:
  `0 <= x`, `0 <= y`, `x + width <= 1600`, `y + length <= 1000`.
- Each side is at least 30 units.
- Up to 100 room pieces. Each piece has an id of its own (the same id rules as
  tables) and is in an area on the plan, or in none.
- Refused with `bad_place`, in English and Chinese, when a table or piece is
  outside the room or too small.
- Pieces may overlap each other and tables. Nothing checks for overlap.

### Older dashboards keep the layout

`FloorPlanInput` becomes its own input type. A tablet that has not reloaded
since the change may save the tables list with no places and no pieces. So:

- a table sent with no `place` keeps the place it has saved, matched by id;
- `pieces` left out (null) keeps the saved pieces, minus any in an area that
  is no longer on the plan;
- `pieces: []` clears them, as asked.

A place cannot be taken away by the API. Nothing needs that: a new table has a
new id.

## The dashboard

### One way to draw a room

`src/lib/floor-room.ts` (new) turns a room's tables and pieces into
rectangles, in units:

- A table with a place uses it.
- A table with no place gets today's derived seat (`placeTables`), turned into
  a square of the same size at the same centre. `round` stays round; `square`
  and `soft` become square cornered. If that square overlaps a placed table,
  it goes in the first free spot nearby instead (the same search that Add
  table uses).

The live view and the editor both use it, so a room looks the same in both.

The live view draws each rectangle with `left`, `top`, `width` and `height` as
percentages of the room, so it scales with the screen. Room pieces are drawn
first, faint (the rule colour, a light tint, the label in small soft text),
and do not take taps. Tables are drawn on top and keep every state they show
today: busy, calls, paying, card payment, the total.

### The layout editor

- The page has two buttons for the owner: **Edit floor plan** (the tables and
  areas list, as now) and **Edit layout** (new). A demo's visitor sees
  neither, as now.
- The editor shows the area tabs, a toolbar and the room:
  - **Add table**: the next free table number, 120 by 120 units, square, in
    the first free spot from the middle of the room.
  - **Add piece**: 320 by 120 units, no label, in the first free spot.
  - **Snap** switch, on by default; it stays on for this device.
  - **Undo**: back one change, up to 100 changes.
- **Moving:** press and drag a piece. It follows the pointer and stays inside
  the room.
- **Resizing:** the chosen piece shows 8 handles (4 corners and 4 edges). Each
  side stays at least 30 units and inside the room. The handles are at least
  24 screen pixels to touch, even when the piece is small.
- **Tap a piece** (a press with no drag) to choose it and open its menu beside
  it, placed the way the table menu is today:
  - tables: **Name** (the same rules as the cloud; two tables cannot share a
    name), **Round** or **Square**, **Copy**, **Delete**;
  - room pieces: **Label**, with Bar, Kitchen, Wall and Door to tap, then
    **Copy**, **Delete**. A tapped word is saved in the language the
    dashboard is showing (吧枱, 廚房, 牆, 門 in Chinese); the owner can type
    any label.
  - **Copy** makes the same size and shape beside the original, in the first
    free spot. A copied table takes the next free name (5 gives 6; A1 gives
    A2).
  - **Delete** is not offered for a table with open orders. It says why, as
    the cloud would (`table_busy`).
- **Keyboard:** Tab reaches each piece. The arrow keys move the chosen piece
  by 5 units, and by 25 with Shift. Delete or Backspace deletes it. Escape lets
  go of it.
- **Save** sends the whole plan, every room at once. **Cancel** with changes
  asks "Leave without saving?" first. So does closing or reloading the tab,
  and following a link in the menu, while there are changes.
- After Save, the page goes back to the live view, and every other device
  loads the new plan from the live channel, as now.

### Snapping

`src/lib/floor-snap.ts` (new) holds pure functions, each tested on its own.
The snap distance is 6 screen pixels, turned into units for the room's size
on this screen.

- **Moving.** The piece's left, centre and right are compared with every
  other piece's left, centre and right in the same room, and with the room's
  left edge, centre line and right edge. The closest match within the snap
  distance wins. The same is done for top, middle and bottom. Across and down
  snap separately.
- **Equal gaps.** Among the pieces in the same row (they overlap the moving
  piece top to bottom): if the moving piece is between two, it snaps to the
  middle so both gaps match; or it snaps so its gap to its neighbour equals a
  gap already in the row. The same is done down a column. Equal gaps show
  small markers.
- **Resizing.** The edges being pulled snap to other pieces' edges and to the
  room's edges. The width snaps to another piece's width, and the length to
  another piece's length, with a marker on the piece it matches.
- **Guides.** A thin accent line along each edge or centre that snapped,
  running between the pieces it lines up. Guides show only while dragging.
- **Off.** With Snap off, or Alt held, nothing snaps and no guides show.
  Arrow key nudges never snap.

### The menu

The Floor plan item in `src/lib/nav.ts` gets `tables: true`, so it shows on
the side menu and the phone menu only while table service is on. A direct
link to the page with table service off still shows today's message, which
says to switch it on in Settings, Ordering.

### The tables-and-areas editor

It saves names and areas only: it sends no places and no pieces, so the cloud
keeps the latest layout (the keeping rules above). That way a tables list left
open on one device cannot undo a layout saved since on another. Removing an
area there also removes the room pieces in it (the cloud drops them); its
tables go to no area and keep their places.

Two layout editors open at once: the last one saved wins, as with the tables
editor today.

### Phones

Edit layout is offered on a tablet or a computer (768 screen pixels wide or
more). On a phone the room is too small to drag well, so the page says to use
a tablet or a computer for the layout. The phone still shows the layout, and
Edit floor plan stays.

## Tests

- Cloud: the checks (inside the room, at least 30 units, 100 pieces, ids,
  areas), the keeping rules (no place keeps the saved place; pieces left out
  keep the saved ones; a removed area drops its pieces; `[]` clears), and the
  plan round trip through GraphQL.
- Dashboard unit tests: `floor-room` (placed, derived, a derived table moved
  off a placed one), `floor-snap` (each rule, the snap distance, Alt and Snap
  off), next free names, free spots, undo, and the nav gate.
- End to end, on the local cloud: open Edit layout, drag a table so it snaps
  to another, resize it, make it round, add and label a room piece, undo,
  save; reload and see the same layout; see it on a phone-sized screen; touch
  drag on a tablet-sized screen; Cancel asks first; the Floor plan link goes
  when table service is off. Pictures for Linear.

## Left to the builder

- Exact colours, line widths and handle look, within the dashboard's design
  tokens.
- The order of pieces when saved, and how the undo history is stored.
- How the free-spot search steps through the room.
- The exact words of the hint lines, kept short, in both languages.

## Calls I made (not decided by RK)

- The room is fixed at 1600 by 1000 units, the shape it is today.
- The live view drops today's "soft" table corner; tables are round or square.
- Older dashboards cannot wipe a saved layout (the keeping rules above).
- The two editors stay separate: Edit floor plan for names and areas, Edit
  layout for where things are.
- Add table and Add piece buttons in the editor, since the owner needs a way to
  make new pieces.
- Nudge steps of 5 and 25 units, a snap distance of 6 screen pixels, and a
  smallest side of 30 units.
- The tables editor sends no layout, so it never undoes a newer one; between
  two layout editors the last save wins.
- Edit layout is for a tablet or a computer; a phone says so.
- A quick label is saved in the dashboard's language at the time.
