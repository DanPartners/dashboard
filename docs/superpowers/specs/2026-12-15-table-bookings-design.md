# Table bookings (DAN-157)

Status: approved by RK on 15 Dec 2026 ("Approve the design"). Plan:
`docs/superpowers/plans/2026-12-15-table-bookings.md`.

Linear: DAN-157, under DAN-28, a follow-up to DAN-155 (the floor plan layout). Spans the cloud (`cloud/server`, `cloud/src`),
the dashboard and the ordering site (`order`).

## Intent

A restaurant on Dan Pro takes table bookings in Dan, not on paper or in a
separate booking app. Guests book on the shop's own ordering site; staff add
phone bookings and walk-ins in the dashboard. Dan gives each booking a table,
and the floor plan shows which tables are booked and when, so staff seat the
right party at the right table.

Today none of this exists. `/shop/bookings` is a locked "Coming soon" page
(DAN-109), `Feature::Bookings` is in the cloud's plan list with nothing behind
it, tables have no seats, and the marketing site says "Dan does not take table
reservations".

## RK's answers (15 Dec 2026)

1. **Who books:** guests and staff. Guests book on the shop's ordering site;
   staff add phone and walk-in bookings in the dashboard. The staff side and the
   floor plan come first, then online booking.
2. **Table pick:** Dan picks, staff move. Dan gives the booking the smallest free
   table with enough seats for the booking's length. Online booking offers only
   times when such a table is free. Staff can move a booking to another table.
3. **Deposit:** nothing up front. The guest gives a name, a phone number and an
   email address. The booking is confirmed by email with a cancel link. Staff
   mark no-shows. Deposits may come later.
4. **Confirming:** confirmed at once. The guest gets the email straight away and
   the booking shows in the dashboard with a sound. Staff can cancel it with a
   reason, which emails the guest.
5. **Table service:** bookings need table service on (Settings, Ordering), so
   the floor plan rule of 14 Dec stays: no table service, no floor plan, no
   bookings. Turning table service off stops online booking; bookings already
   made stay listed so staff can call the guests or cancel them.

## Goals

- Seats per table, set by the owner.
- Bookings with a party size, a start and a length, each held on one table.
- Booking hours per weekday and closed dates, since shops have no weekly
  opening hours today.
- Staff: a Bookings page for a day, New booking (phone), Walk-in, edit, move,
  seat, cancel with a reason, no-show.
- Floor plan: each table shows its next booking; its menu lists the table's
  bookings today with their actions.
- Guests: Book a table on the ordering site, a confirmation email, and a page
  from the email to see or cancel the booking.
- A new online booking plays a sound in the dashboard and is counted on the
  Bookings menu item until staff look.
- Dan Pro only.

## Non-goals (later, if ever)

- Deposits, card holds and no-show fees.
- Joining tables for a large party. A party larger than the largest table is
  for staff to place by hand (they may put it on any table).
- Choosing an area or a table when booking online.
- Reminder emails or texts, and texts of any kind.
- Guests changing a booking. They cancel and book again, or call the shop.
- A waiting list for full times.
- Appointments for shops that are not restaurants.
- Sample bookings in the demo shops.
- Bookings from Dan's AI assistant or the shop MCP tools.

## Anti-goals (a failure even if it works)

- **Two parties booked on one table at the same time.** The cloud must never
  let that happen, including when two guests book the last table at once.
- A guest is told "confirmed" and the shop never sees it.
- Email addresses or phone numbers of guests leaking to other guests, or kept
  longer than the shop needs them.
- Booking spam that fills a shop's evening (limits below).

## Approaches

1. **Bookings in the shop rules (chosen).** A `bookings` collection in each
   shop's database in `cloud/server`, beside tables and table sessions. Seats
   go on the floor plan's tables. The cloud picks tables and checks clashes, so
   the dashboard and the ordering site only show and ask. Guest pages live on
   the ordering site, like the order page. Fits every existing pattern: Pro
   gating with `require`, settings documents, live events, the activity log,
   rate limits and the email trait.
2. **Connect a booking service (ResDiary, OpenTable and similar).** Costs money
   per shop, needs sign-ups, and the floor plan could not hold tables by id or
   seat a booking into a table session. Rejected.
3. **Bookings as notes on the floor plan, staff only.** Quick, but RK chose
   online booking by guests, and notes cannot stop clashes. Rejected.

## The design

### Seats

- `FloorTable` gains `seats: Option<u8>`, 1 to 30, beside `name` and `areaId`.
  It belongs to the table, not to its place, so the tables editor keeps it.
- Set in the layout editor's table menu: a **Seats** number field under Name.
  Empty means "not set". The tile in the layout editor shows the seats small
  under the name.
- Seats can be changed while a table has open orders or bookings. Changing
  seats never moves existing bookings.
- Only tables with seats set are offered online. Staff can put a booking on any
  table.

### Settings, Bookings (dashboard, owner only)

A new section after Tables in Settings (Basic shops see it locked, as Kitchen
screens are). Saved as one settings document `bookings` in the cloud. Each
change saves at once, as table calls do.

| Setting | Default | Allowed |
|---|---|---|
| Take bookings online | off | on or off |
| Booking hours, per weekday | none | up to 3 periods a day, each a first and a last start time on the slot grid, last after first |
| Closed dates | none | up to 60 dates, today or later (older ones drop off) |
| Booking length | 90 minutes | 30 to 300, in steps of 15 |
| Times every | 15 minutes | 15 or 30 |
| Book up to | 30 days ahead | 1 to 90 |
| Book at least | 60 minutes before | 0 to 1440 |
| Largest party online | 8 | 1 to 30 |

- Booking hours are when a booking may **start**. 17:00 to 21:00 means 21:00 is
  the last time offered. A period may run past midnight only as far as 23:45;
  later starts belong to the next day's hours.
- With table service off, the section says to switch it on in Settings,
  Ordering first, and its switches are disabled.
- The page shows a line when online booking is on but cannot work: no hours set,
  or no table has seats.
- Staff bookings ignore hours, closed dates, notice and the largest party, so
  staff can always take a booking the shop agrees to on the phone.
- The shop's Open switch (and its closing after 5 minutes with no dashboard)
  has nothing to do with bookings. A guest can book tomorrow while the shop is
  closed today.

### A booking

| Field | Notes |
|---|---|
| `id` | |
| `number` | short, per shop, for staff and emails ("Booking 0042"), four digits like orders |
| `name` | 1 to 60 characters |
| `phone` | 7 to 15 digits, as orders check them |
| `email` | optional for staff, required online; checked as the bill email is |
| `party` | 1 to 30 |
| `start` | a UTC time; shown and chosen in London time |
| `minutes` | the shop's booking length when made; staff can change it (30 to 300) |
| `tableId` | the table it holds, or none (only a staff booking for a party too large for any table, until staff place it) |
| `note` | optional, up to 200 characters ("high chair", "birthday") |
| `source` | `online`, `phone`, `walk_in` |
| `state` | `booked`, `seated`, `cancelled`, `no_show` |
| `cancelledBy`, `reason` | `guest` or `staff`; staff give a reason (up to 200 characters) |
| `seen` | false for a new online booking until staff open Bookings |
| `tokenKey` | SHA-256 of the guest's link token, like an order's tracking key |
| `madeAt`, `seatedAt`, `cancelledAt`, `changedAt` | |

A booking **holds** its table from `start` to `start + minutes` while it is
`booked` or `seated`. Cancelled and no-show bookings hold nothing.

### Dan picks the table

For a party of P at start S for M minutes, Dan picks among the tables on the
plan with `seats >= P` that no other holding booking overlaps in `[S, S+M)`:

1. the fewest seats;
2. then the table's order on the plan (area order, then the table list order).

No buffer between bookings: the booking length is the time a table is given.
Whether a table is busy right now does not count, except for walk-ins (below).
Online, a time is offered only when this pick finds a table.

The cloud does the pick and the clash check in one step that two requests at
once cannot both pass (a per-shop lock around "check and insert", or an
equivalent the builder proves with a test that books the last table twice at
once). A booking that loses gets `slot_taken`.

### Staff: the Bookings page (`/shop/bookings`)

Replaces the "Coming soon" page for Pro shops. A Basic shop with no bookings
keeps the locked page; a Basic shop with bookings sees them as "Dan Pro" below
says.

- **A day at a time.** Today by default, with previous and next day and a date
  picker. Bookings listed by start time: time, party, name, table, source,
  note, state. Totals for the day: bookings and guests. Cancelled and no-show
  ones are listed last, greyed.
- **New booking** (a phone booking): name, phone, email (optional), party,
  date, time (any 15 minutes, not only the shop's hours), length (the shop's,
  changeable), note. As party, date and time are filled in, Dan shows the table
  it would pick, which staff may change to any table on the plan; a table
  already held at that time is marked and refused. If no table fits, the form
  says so and staff pick one by hand. With an email, the guest gets the
  confirmation email.
- **Walk-in:** party size, and optionally a name. Dan picks a table that is
  free now (not busy on the floor plan) and not held from now for the booking
  length. The booking starts now, is `seated` at once, and the table opens as
  Open table does. Staff can pick another table.
- **A booking's menu:** Seat, Move to another table, Change (time, length,
  party, table, name, phone, email, note), Cancel (reason required; the guest
  is emailed when there is an email), No-show (from its start time), and
  Details (who made it and when, the activity lines).
- **Change and the table** (Claude's call): the Change form has the table, as
  New booking does. When the time, length or party changes, Dan keeps the
  booking's table if it is still free for the new time and has enough seats
  (or no seats set), and otherwise shows the table it would pick now. Staff may
  pick any table not held at the new time. A table changed this way is logged
  as `booking_moved` too, and sends the guest nothing about the table.
- Opening the page marks every online booking `seen`.
- The page follows the live channel and reloads every 30 seconds, as the floor
  plan does.

### Staff: the floor plan

- **Tile:** a table's next `booked` booking shows when it starts within the
  next 2 hours, or started up to 30 minutes ago and nobody is seated: a small
  line under the name, "Booked 19:00 · 4" (party), on a free tile; on a busy
  tile, a small calendar badge in the top-left corner with the time (the bell
  stays top right). Past its start without being seated, the line says
  "Late 19:00 · 4".
- **Menu:** a **Bookings today** part lists the table's bookings for the rest
  of today with time, party and name, each opening that booking's menu (Seat,
  Move, Change, Cancel, No-show). The table's **New order** and **Open table**
  stay as they are.
- **Seat:** marks the booking `seated` and opens the table session as Open
  table does, unless the table is already busy, in which case it only marks the
  booking seated.
- **Move to another table:** lists tables with enough seats that are not held
  for the booking's time first, then the others as "held" and refused.
- Removing a table from the plan (tables editor or layout editor) is refused
  while it holds a future `booked` booking, as a busy table is today, with a
  message saying how many. Staff move them first.

### Staff: a new online booking

- The dashboard plays the new-order sound once per device (the same mute) when
  a new online booking arrives on any page, and shows how many unseen online
  bookings there are on the Bookings menu item (side menu and phone menu).
- The live channel gets a `booking` notice. The Bookings page and the floor
  plan reload on it.

### Guests: Book a table (ordering site)

Shown only when the cloud says bookings are offered: Pro, table service on,
Take bookings online on, at least one booking period, and at least one table
with seats.

- **Where:** a **Book a table** button in the shop home's hero, beside the
  address and phone, and a `/book` page (path mode too).
- **Steps on one page:**
  1. How many people: 1 to the largest party online, then "More than 8? Call
     us on <phone>."
  2. Which day: the days from today to Book up to, without closed dates and
     days with no hours; days with no free time show as full.
  3. Which time: the times that day with a table free for the party, from the
     cloud.
  4. Name, phone, email, and a note (optional).
  5. **Book**. The cloud picks the table again; if the time has gone meanwhile
     the page says so and shows the day's times again.
- **Booked:** the page shows the booking (number, day, time, party, the shop's
  name, address and phone) and says the email is on its way, with a link to the
  booking page. The table is not shown to the guest.
- **The booking page** `/booking/<token>` (not indexed, like the order page):
  the booking and its state, and **Cancel booking** until its start time. A
  cancelled booking says so. After its start, it shows the booking only.
- The shop's languages apply, as on the rest of the ordering site.

### Emails

Sent through the cloud's existing Resend mailer, from the shop's name, as the
bill email is. Plain text and simple HTML, in the language the guest booked in
(the ordering site has English and Chinese; English for staff bookings). Demo shops send none. No email in tests: the
existing stand-ins and outbox are used.

| When | To | Says |
|---|---|---|
| Booked (online, or by staff with an email) | guest | the booking, the shop's address and phone, the link to see or cancel it |
| Changed by staff (day, time or party) | guest, if there is an email | the new details and the link |
| Cancelled by staff | guest, if there is an email | the reason and the shop's phone |
| Cancelled by the guest | guest | that it is cancelled |

Moving a booking to another table sends nothing; the guest never sees tables.
The per-shop rules gain the mailer for staff actions too (today only the guest
API has it). A failed email does not undo the booking: the dashboard shows
"Email not sent" on that booking, and the guest still has the page they booked
on.

### Limits

- Online: 5 bookings an hour from one address, 3 a day for one phone number,
  3 a day for one email address, and no second booking for the same phone at
  an overlapping time (`already_booked`).
- Each shop: at most 300 future bookings made online in a day; beyond that,
  online booking says to call.
- A cancel link works for its booking only; cancelling is rate limited like
  other guest actions.

### Dan Pro

- `Feature::Bookings` becomes built.
- **On Pro**, everything above, while table service is on. With table service
  off (RK, 15 Dec 2026), the cloud refuses new bookings (`table_off`, as table
  actions do), online booking is not offered, and the Bookings page lists the
  bookings already made with Cancel and the line "Switch table service on to
  take bookings". The floor plan is hidden, as it is today.
- **On Basic** (Claude's call; this only matters for a shop that moved down
  from Pro, since a Basic shop cannot make bookings):

  | Action | On Basic |
  |---|---|
  | See bookings (Bookings page, floor plan tiles and menu) | yes |
  | Seat, Cancel, No-show, Move to another table | yes, so the shop can wind down and free tables |
  | New booking, Walk-in, Change | no (`not_in_plan`) |
  | Settings, Bookings | locked; online booking stops |
  | The guest's booking page and its Cancel | yes, always, so a guest can still cancel |
  | Book a table on the ordering site | not offered |

  The Bookings page on Basic shows the bookings with the Dan Pro line on top
  and without New booking and Walk-in.

### Guests' details

- Names, phone numbers and emails on bookings are kept for 90 days after the
  booking's day, then cleared; the booking stays for counts.
- The ordering site's booking form says the shop uses the details to manage
  the booking and that Dan emails the confirmation. The shop's privacy notice
  pages need a line about bookings (see "For RK" below).

### Activity

Every booking action writes an activity line: `booking_made` (with source),
`booking_changed`, `booking_moved`, `booking_seated`, `booking_cancelled` (with
who and the reason), `booking_no_show`, `seats_changed`. Guest actions are
logged as Online.

## Left to the builder

- GraphQL names and shapes, following the existing schema's style.
- How the cloud composes the booking link from the shop's ordering-site
  address (`CloudOwner::addresses()`).
- The lock or index that makes check-and-insert safe, with its test. The cloud
  runs as one instance (`cloud/DEPLOY-CLOUD-RUN.md`), so a per-shop lock in
  memory is enough.
- The dashboard's day list layout and the date picker, using existing pieces.
- Icons from lucide, the Chinese wording (訂座 throughout the dashboard and the
  ordering site).
- The order of work, within: cloud and staff side and floor plan first, then
  online booking.

## For RK, outside this ticket

- The marketing site says "Dan takes orders. It does not take table
  reservations." (restaurants) and "Dan does not keep a booking diary."
  (cafes). Those lines need changing when bookings ship, with RK's OK.
- Privacy and terms wording for guest bookings.

## Plan outline (the full plan follows approval)

| Step | What |
|---|---|
| B1 | Cloud: seats on tables, the bookings settings, the booking model and pick, staff actions, the mailer for staff actions, live notice, activity, limits, Pro gating, tests |
| B2 | Dashboard: Seats in the layout editor, Settings, Bookings, the Bookings page, the floor plan tile and menu, sound and count, tests |
| B3 | Cloud guest API and the ordering site: Book a table, booking page, cancel, emails, tests |
| B4 | Browser tests on the local cloud with pictures, READMEs, wiki, decision log, Linear |
