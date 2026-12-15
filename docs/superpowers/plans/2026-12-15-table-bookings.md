# Table bookings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A restaurant on Dan Pro takes table bookings in Dan: staff add phone bookings and walk-ins, guests book on the ordering site, Dan picks each booking's table, and the floor plan shows what is booked and when.

**Architecture:** The cloud's per-shop rules (`cloud/server`) gain seats on floor plan tables, a `bookings` settings document, a `bookings` collection with a pure table pick and a per-shop lock around check-and-insert, staff mutations, a guest API, booking emails through the existing mailer trait, a live `booking` notice and activity lines. The dashboard adds Seats in the layout editor, Settings, Bookings, a Bookings page and booking lines on the floor plan. The ordering site adds Book a table and the guest's booking page. Cloud first, then the dashboard, then online booking.

**Tech Stack:** Rust (async-graphql 7, MongoDB, chrono-tz) in `/home/user/cloud`; Next.js, React, TypeScript, Tailwind, Vitest and Playwright in `/home/user/dashboard` and `/home/user/order`.

**Spec:** `docs/superpowers/specs/2026-12-15-table-bookings-design.md` (dashboard repo). Read it with this plan: its tables of settings, fields, limits and the Basic matrix are the requirements.

## Global Constraints

- Seats 1 to 30 per table, optional. Party 1 to 30. Name 1 to 60 characters. Phone 7 to 15 digits (`rules::phone_digits`). Email checked by `auth::valid_email` plus the bill email's refused characters. Note and cancel reason up to 200 characters.
- Settings defaults and ranges exactly as the spec's table: online off; up to 3 periods per weekday, start times on the slot grid, last start at most 23:45; up to 60 closed dates; length 90 (30 to 300, step 15); every 15 (15 or 30); days ahead 30 (1 to 90); notice 60 (0 to 1440); largest party online 8 (1 to 30).
- Times are stored in UTC and shown, chosen and grouped by day in `Europe/London` (`chrono_tz::Europe::London`). A "day" is a London calendar day, `YYYY-MM-DD`.
- A booking holds its table over `[start, start + minutes)` while `booked` or `seated`. No buffer. Pick: `seats >= party`, fewest seats, then plan order (areas in order, then the tables list order).
- Error codes, each with an English then Chinese message as existing errors have: `slot_taken`, `no_table`, `table_held`, `table_off`, `not_in_plan`, `already_booked`, `bookings_full`, `rate_limited`, `booking_gone`, `too_late`, `table_booked`, `too_early`, `bookings_off`, `bad_booking` (a booking field, named in the message), `bad_seats`, `bad_booking_settings`.
- Online limits: 5 bookings an hour per address, 3 a day per phone (digits), 3 a day per email (lowercased), 300 online bookings made per shop per London day, cancel 20 an hour per address.
- Guest details (name, phone, email, note) cleared 90 days after the booking's day.
- Copy in English and Traditional Chinese, 訂座 for bookings in the dashboard and the ordering site; "item(s)", never "dish(es)"; no em dashes anywhere.
- No real email, Stripe, Uber or AI call in tests: use the Outbox and stand-ins. Demo shops send no booking emails and get no sample bookings.
- No new dependencies. No formatter run across files. No model names in code, commits or docs.
- Commits end with `Claude-Session: https://claude.ai/code/session_01DPRCTMuL8XqRhNm53nPRJt` only. Commit with `git -c core.hooksPath=/dev/null commit`. Push cloud, dashboard and order with `git push origin HEAD:main HEAD:claude/festive-galileo-yrt3y0`; on rejection, `git fetch origin main && git merge --no-edit FETCH_HEAD`, rerun tests, push.
- Cloud tests: `DAN_TEST_MONGODB_URI=mongodb://127.0.0.1:27017 cargo test -q` in `cloud/server` and in `cloud`. `schema.graphql` and `public.graphql` are checked by tests: regenerate them in the same task that changes the schema.

## Review Focus

1. **Clock changes.** On 28 March 2027 London skips 01:00 to 02:00 and on 31 October 2027 repeats 01:00 to 02:00. Booking hours of 00:00 to 03:00 must offer each real time once and never a time that does not exist. (Task 3 tests both days.)
2. **Two guests take the last table at once.** Two `bookTable` calls for the same time and party, with one table left, run together: exactly one is booked, the other gets `slot_taken`. (Task 4 tests it with staff calls, Task 10 with guest calls.)
3. **A booking that crosses midnight.** A 23:30 booking for 90 minutes holds its table until 01:00 the next day: a 00:30 booking on that table is refused, and the floor plan at 23:15 shows it on the tile. (Task 3 tests the hold; Task 9 tests the tile.)
4. **The guest's cancel link after the start, after a change, and after the shop moves to Basic.** After the start, Cancel is refused (`too_late`); after staff change the booking, the old link is gone (`booking_gone`) and the new email's link works; on Basic the guest can still see and cancel. (Task 5 and Task 10 test them.)
5. **Phone numbers written differently.** "07700 900123", "+44 7700 900123" and "07700900123" count as one phone for the daily limit and `already_booked`. (Task 10 tests it; the key is `rules::phone_digits` with a leading 44 turned into 0.)

---

### Task 1: Seats on tables (cloud)

**Files:**
- Modify: `/home/user/cloud/server/src/floor.rs` (`FloorTable`, `checked`, `merged`)
- Modify: `/home/user/cloud/server/src/tables.rs` (`FloorTable { .. }` literals)
- Modify: `/home/user/cloud/server/src/schema.rs` (`save_floor_plan` resolver: `seats_changed` lines)
- Regenerate: `/home/user/cloud/server/schema.graphql`
- Test: `/home/user/cloud/server/tests/floor.rs`

**Interfaces:**
- Produces: `FloorTable.seats: Option<i32>` (GraphQL `seats: Int`), input and output; `FloorPlanInput.with_seats: Option<bool>` (GraphQL `withSeats`); `pub fn plan_order(plan: &FloorPlan) -> Vec<FloorTable>` in `floor.rs` (areas in their order, each area's tables in list order, tables with no area last). Later tasks read seats from `floor::floor_plan(store).await?`.

- [ ] **Step 1: Write the failing test** `seats_are_kept_checked_and_logged` in `tests/floor.rs`: save a plan where T1 has `seats: 4` and T2 none; read back `seats` 4 and null; save T1 with `seats: 0` and with `31`: error code `bad_seats`; save T1 with `seats: 6`: the activity list has `seats_changed` with detail `T1: 4 to 6`; an input without `withSeats` (an older client) keeps 6; with `withSeats: true` and no `seats` on T1, T1's seats are cleared. Unit test `plan_order_follows_areas_then_the_list` in `floor.rs`.
- [ ] **Step 2: Run it:** `cargo test -q --test floor seats_are` in `cloud/server`. Expected: FAIL, unknown field `seats`.
- [ ] **Step 3: Implement.** `seats: Option<i32>` with `#[serde(default, skip_serializing_if = "Option::is_none")]` on `FloorTable` and its input. `checked` refuses outside 1 to 30 with `bad_seats` ("Seats must be 1 to 30. 座位數須為 1 至 30。"). `merged` takes each table's seats from the input when `with_seats == Some(true)`, and otherwise keeps the saved seats (an older dashboard knows nothing of seats; the new one always sends `withSeats: true`). In the resolver, after saving, record one `seats_changed` line per table whose seats changed, detail `<name>: <old or "none"> to <new or "none">`.
- [ ] **Step 4: Run** the floor tests, then the whole `cloud/server` suite. Expected: PASS.
- [ ] **Step 5: Commit** "Tables have seats, checked and logged (DAN-157)" and push.

### Task 2: Bookings settings (cloud)

**Files:**
- Create: `/home/user/cloud/server/src/booking_settings.rs`
- Modify: `/home/user/cloud/server/src/lib.rs`, `/home/user/cloud/server/src/schema.rs` (query `bookingSettings`, mutation `setBookingSettings`), `/home/user/cloud/server/src/activity.rs` (`NOTED_ELSEWHERE` gains `setBookingSettings`)
- Regenerate: `schema.graphql`
- Test: `/home/user/cloud/server/tests/bookings.rs` (new; copy `world`, `gql_as`, `gql`, `the_plan` helpers from `tests/floor.rs`)

**Interfaces:**
- Produces, in `booking_settings`:
  - `pub struct BookingRules { pub online: bool, pub hours: Vec<BookingPeriod>, pub closed: Vec<NaiveDate>, pub minutes: i32, pub every: i32, pub days_ahead: i32, pub notice_minutes: i32, pub largest_party: i32 }` (serde camelCase, `default`, `Default` gives the spec's defaults). Stored as settings document `bookings`.
  - `pub struct BookingPeriod { pub weekday: i32 /* 1 Monday to 7 Sunday */, pub from: String /* "HH:MM" */, pub to: String }`, GraphQL `BookingPeriod` and `BookingPeriodInput`.
  - `pub async fn rules(store: &Store) -> DanResult<BookingRules>`
  - `pub async fn offered(app: &AppState) -> DanResult<bool>`: Pro (`plan.unlocks(Feature::Bookings)`), `plan.table_service()`, `ordering::settings(..).table`, `online`, at least one period, at least one table with seats.
  - GraphQL `BookingSettings { online, hours, closed, minutes, every, daysAhead, noticeMinutes, largestParty, offered, problems: [String!]! }` where `problems` holds `no_hours`, `no_seats`, `table_off` when they apply.
  - `BookingSettingsInput { online, hours: [BookingPeriodInput!]!, closed: [String!]! /* YYYY-MM-DD */, minutes, every, daysAhead, noticeMinutes, largestParty }`, every field required (the dashboard sends the whole setting each time).
  - `pub async fn set(app: &AppState, input: BookingSettingsInput, by: Actor<'_>) -> DanResult<BookingSettings>`: `require(Feature::Bookings)`, refuses `table_off` while table service is off, checks every range (`bad_booking_settings` naming the field), drops closed dates before today, publishes `Event::Settings`, records `booking_settings` with a short detail.

- [ ] **Step 1: Write the failing tests** in `tests/bookings.rs`: `booking_settings_start_with_the_defaults` (online false, minutes 90, every 15, daysAhead 30, noticeMinutes 60, largestParty 8, problems contain `no_hours` and `no_seats`); `booking_settings_are_checked` (minutes 95 refused, every 20 refused, a period `21:00` to `17:00` refused, `00:10` with every 15 refused, a fourth period on one weekday refused, 61 closed dates refused, a closed date yesterday dropped); `booking_settings_need_pro_and_table_service` (Basic: `not_in_plan`; Pro with table service off: `table_off`); `offered_needs_hours_and_seats` (online on, hours set, no seats: offered false; seats on T1: offered true).
- [ ] **Step 2: Run** `cargo test -q --test bookings`. Expected: FAIL, unknown field `bookingSettings`.
- [ ] **Step 3: Implement** the module and the resolvers (`bookingSettings` for anyone signed in, `setBookingSettings` owner only, as `setTableCalls` is).
- [ ] **Step 4: Run** the bookings tests and the full `cloud/server` suite (the schema file test). Expected: PASS.
- [ ] **Step 5: Commit** "Bookings settings in the cloud (DAN-157)" and push.

### Task 3: The booking model, the pick and the times (cloud, pure)

**Files:**
- Create: `/home/user/cloud/server/src/bookings.rs` (this task: types and pure functions with `#[cfg(test)] mod tests`)

**Interfaces:**
- Produces:
  - `pub struct TableBooking { id, number: i32, name: String, phone: String, email: Option<String>, party: i32, start: DateTime<Utc>, minutes: i32, table_id: Option<String>, note: Option<String>, source: BookingSource, state: BookingState, cancelled_by: Option<CancelledBy>, reason: Option<String>, seen: bool, token_key: Option<String>, language: String /* "en" or "zh-Hant" */, email_failed: bool, forgotten: bool, made_at, made_by: String, seated_at, cancelled_at, changed_at, history: Vec<BookingStep> }`, serde camelCase, stored in collection `bookings`. (`uber::Booking` exists: never name this type `Booking`.)
  - `pub enum BookingState { Booked, Seated, Cancelled, NoShow }`, `pub enum BookingSource { Online, Phone, WalkIn }`, `pub enum CancelledBy { Guest, Staff }`, GraphQL enums in snake_case.
  - `pub struct BookingStep { at, by: String, action: String, detail: String }`, at most 50 kept per booking (Details shows them).
  - `pub fn holds(b: &TableBooking) -> bool` (booked or seated)
  - `pub fn overlaps(a_start, a_minutes, b_start, b_minutes) -> bool` on half-open ranges
  - `pub fn pick_table(tables: &[FloorTable], holding: &[TableBooking], party: i32, start: DateTime<Utc>, minutes: i32, except: Option<&str>) -> Option<String>`: `tables` in `floor::plan_order` order (the caller passes it), `seats >= party`, none of `holding` (minus `except`) on that table overlaps; fewest seats first, ties by order.
  - `pub fn held_tables(holding: &[TableBooking], start, minutes, except: Option<&str>) -> Vec<String>`
  - `pub fn starts_on(rules: &BookingRules, day: NaiveDate) -> Vec<DateTime<Utc>>`: the day's periods for its weekday on the `every` grid, from `from` to `to` inclusive, in London time; a local time that does not exist is skipped, an ambiguous one taken once (the earlier). Empty on a closed date.
  - `pub fn bookable_starts(rules, day, now) -> Vec<DateTime<Utc>>`: `starts_on` minus those before `now + notice`, and nothing on a day after `today + days_ahead`.
  - `pub fn london_day(t: DateTime<Utc>) -> NaiveDate` and `pub fn day_range(day: NaiveDate) -> (DateTime<Utc>, DateTime<Utc>)` (use `rules::london_midnight`).
  - `pub fn phone_key(phone: &str) -> String`: `rules::phone_digits`, a leading `44` becomes `0`.

- [ ] **Step 1: Write the failing unit tests:** `pick_takes_the_fewest_seats_then_plan_order` (tables 2, 4, 4, 6 seats; party 3 gets the first 4); `pick_skips_held_and_unseated_tables` (a 19:00 for 90 holds until 20:30; 20:30 is free, 20:15 is not; a table with no seats is never picked); `pick_ignores_the_booking_being_changed` (`except`); `cancelled_and_no_show_hold_nothing`; `a_late_booking_holds_past_midnight` (23:30 for 90 overlaps 00:30 next day); `starts_follow_the_grid_and_periods` (Monday 17:00 to 18:00 every 15 gives 5 starts; every 30 gives 3); `spring_forward_skips_the_missing_hour` (Sunday 28 March 2027, 00:00 to 03:00 every 30: 00:00, 00:30, 02:00, 02:30, 03:00 local; no 01:00 or 01:30); `fall_back_offers_each_time_once` (Sunday 31 October 2027, 00:00 to 03:00 every 30 gives 7 starts, strictly increasing); `closed_dates_and_notice_and_days_ahead` (a closed Monday has no starts; Monday 17:00 to 21:00 every 15 with notice 60 at 17:10 starts at 18:15; with days ahead 30, today + 30 has starts and today + 31 has none); `phone_key_joins_the_ways_of_writing_one_number` ("07700 900123", "+44 7700 900123", "07700900123" give one key).
- [ ] **Step 2: Run** `cargo test -q --lib bookings` in `cloud/server`. Expected: FAIL to compile.
- [ ] **Step 3: Implement** the types and functions.
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Commit** "Bookings: the table pick and booking times (DAN-157)" and push.

### Task 4: Staff booking actions (cloud)

**Files:**
- Modify: `/home/user/cloud/server/src/bookings.rs` (store functions), `plans.rs` (`Feature::Bookings` built: `built()` at :147-158 and its test at :246-258), `schema.rs` (queries and mutations; `AppState.booking_lock`), `store.rs` (`ensure_indexes` calls `bookings::ensure_index`), `events.rs` (`Event::Booking`), `live.rs` (`ShopEventKind::Booking`, GraphQL name `booking`, in the shop channel's match at :243-257; a phone's table feed at :477 ignores it), `activity.rs` (`NOTED_ELSEWHERE` gains every booking mutation; update the array length), `floor.rs` (`save_floor_plan` refuses `table_booked`)
- Regenerate: `schema.graphql`
- Test: `/home/user/cloud/server/tests/bookings.rs`

**Interfaces:**
- Consumes: Task 1 seats, Task 2 `rules`, Task 3 types and pure functions.
- Produces (GraphQL, staff schema):
  - Query `bookings(day: String!, days: Int = 1): [TableBooking!]!` (days 1 to 7; bookings whose start falls in those London days, by start).
  - Query `bookingPick(party: Int!, start: DateTime!, minutes: Int!, except: ID): BookingPick!` with `BookingPick { tableId: ID, held: [ID!]! }`.
  - Query `bookingsUnseen: Int!` and `bookingsAhead: Int!` (`booked` bookings starting from 30 minutes ago on; the dashboard shows the Bookings page on Basic while it is above 0).
  - Mutations, all anyone signed in unless noted: `makeBooking(input: BookingInput!): TableBooking!`, `walkIn(party: Int!, name: String, tableId: ID): TableBooking!`, `changeBooking(id: ID!, input: BookingInput!): TableBooking!`, `moveBooking(id: ID!, tableId: ID!): TableBooking!`, `seatBooking(id: ID!): TableBooking!`, `cancelBooking(id: ID!, reason: String!): TableBooking!`, `noShowBooking(id: ID!): TableBooking!`, `markBookingsSeen: Int!`.
  - `BookingInput { name, phone, email, party, start, minutes, tableId, note }` (`minutes` and `tableId` optional).
  - The GraphQL `TableBooking` leaves out `tokenKey`; it carries `emailFailed`.
  - `Event::Booking` (no fields) and `pub fn ensure_index(store)`: index `{ start: 1 }`, `{ tableId: 1, start: 1 }`, unique `{ tokenKey: 1 }` partial on `tokenKey` existing.
  - `AppState.booking_lock: Arc<tokio::sync::Mutex<()>>`, created in `AppState::new` (one `AppState` per shop, one cloud instance: a lock in memory is enough, per the spec).
  - Numbers from `counters` `{ _id: "bookings" }` with `$inc`, as `next_order_number` does; shown as four digits.

Rules each mutation keeps (from the spec; the tests below pin them):
- New bookings, walk-ins and changes need Pro (`not_in_plan`) and table service on (`table_off`). Seat, Cancel, No-show and Move work on Basic and with table service off.
- Staff bookings ignore hours, closed dates, notice and largest party.
- With no `tableId`, Dan picks; if nothing fits and the party is larger than every table's seats, the booking is saved with no table; otherwise `no_table` ("No table is free then. Pick one."). A given `tableId` held at that time: `table_held`.
- Check and insert run inside `booking_lock`.
- Walk-in: starts now (rounded down to the minute), `seated`, picks a table not busy now (no live table session, no open orders: `tables::live_sessions`, `floor::open_orders`) and not held from now for the length; opens it with `tables::open_table`.
- Seat: `booked` to `seated`, opens the table unless busy. No-show: from the start time only (`too_early`). Cancel: reason 1 to 200 characters. Move: target not held (`table_held`); no email.
- Change: keeps the table if it is free for the new time and has enough seats (or none set), else re-picks; a table change also writes `booking_moved`.
- Every action appends a `BookingStep`, records its activity line (`booking_made` with source, `booking_changed`, `booking_moved`, `booking_seated`, `booking_cancelled` with `staff: <reason>` or `guest`, `booking_no_show`; detail starts with the booking's number), and publishes `Event::Booking`.
- `markBookingsSeen` sets `seen` on every unseen online booking and returns how many.
- `save_floor_plan` refuses to drop a table that holds a future `booked` booking: `table_booked`, "Table T4 has 2 bookings to come. Move them first. T4 仍有 2 個訂座，請先移走。"

- [ ] **Step 1: Write the failing tests** in `tests/bookings.rs`: `staff_book_and_dan_picks_the_smallest_table`; `a_held_table_is_refused_and_pick_says_what_is_held`; `a_party_larger_than_every_table_waits_for_a_table` (no table, then `moveBooking` places it); `two_bookings_for_the_last_table_at_once_give_one_refusal` (two `makeBooking` with no `tableId` joined with `tokio::join!`: one booked, the other `no_table`; with the same `tableId`, the other `table_held`; the guest version is in Task 10); `walk_in_seats_a_free_table_now_and_opens_it`; `seat_cancel_no_show_and_move` (states, `too_early`, reason required, the table freed after cancel); `change_keeps_the_table_when_it_still_fits_and_logs_a_move_when_not`; `on_basic_staff_wind_down_but_take_nothing_new` (the spec's matrix row by row); `table_service_off_refuses_new_bookings_and_keeps_the_list`; `a_table_with_bookings_to_come_stays_on_the_plan`; `booking_actions_write_activity_and_a_live_notice` (subscribe as `tests/live.rs` does; kind `booking`).
- [ ] **Step 2: Run** `cargo test -q --test bookings`. Expected: FAIL.
- [ ] **Step 3: Implement** the store functions in `bookings.rs` and thin resolvers in `schema.rs`.
- [ ] **Step 4: Run** the bookings, floor and live tests, then the full `cloud/server` and `cloud` suites. Expected: PASS.
- [ ] **Step 5: Commit** "Staff bookings in the cloud: book, walk in, seat, move, change, cancel, no-show (DAN-157)" and push.

### Task 5: Booking emails (cloud)

**Files:**
- Create: `/home/user/cloud/server/src/booking_email.rs`
- Modify: `/home/user/cloud/server/src/schema.rs` (`AppState.mailer: Option<Arc<dyn BillMailer>>`, `with_mailer`), `/home/user/cloud/server/src/bookings.rs` (send after each action), `/home/user/cloud/src/sync.rs` (`.with_mailer(..)` beside the bills wiring at :169-186 and :645-658, never for a demo)
- Test: `/home/user/cloud/server/tests/bookings.rs` (an `Outbox` as in `tests/public.rs:136-148`)

**Interfaces:**
- Produces:
  - `pub enum BookingMail { Booked, Changed, CancelledByStaff, CancelledByGuest }`
  - `pub fn compose(shop: &Shop, booking: &TableBooking, mail: BookingMail, link: Option<&str>) -> BillEmail`: from the shop's name (Chinese name when `language` is `zh-Hant` and the shop has one), plain text and simple HTML, the day and time in London time, party, number, the shop's address and phone; `Booked` and `Changed` carry the link; `CancelledByStaff` carries the reason and the phone. Never the table.
  - `pub async fn link(app: &AppState, token: &str) -> Option<String>`: `CloudOwner::addresses()` `path_address` plus `/booking/<token>`; `None` without a cloud owner.
  - Tokens: `auth::new_token()`, stored as `auth::token_key`. Every booking with an email gets one; every online booking gets one. A change by staff that sends `Changed` issues a new token, so the newest email's link works and the old one is gone (Claude's call: the cloud keeps only the token's hash, as for orders, so it cannot send the old link again).
  - A failed send sets `emailFailed: true` and is logged; the booking stands.

- [ ] **Step 1: Write the failing tests:** `a_staff_booking_with_an_email_is_confirmed_by_email` (one mail, subject has the shop's name and "Booking 0001", body has the link, no table name); `a_change_of_time_emails_the_new_details_and_a_new_link` (old token's `booking(token)` gives `booking_gone`); `a_move_sends_nothing`; `a_staff_cancel_emails_the_reason`; `no_email_no_mail`; `a_failed_email_marks_the_booking` (an Outbox that fails); `a_demo_shop_sends_no_booking_email`.
- [ ] **Step 2: Run** `cargo test -q --test bookings email`. Expected: FAIL.
- [ ] **Step 3: Implement** the module, the field, the wiring in `sync.rs`.
- [ ] **Step 4: Run** the full `cloud/server` and `cloud` suites. Expected: PASS.
- [ ] **Step 5: Commit** "Booking emails from the shop's name (DAN-157)" and push.

### Task 6: Seats in the layout editor (dashboard)

**Files:**
- Modify: `/home/user/dashboard/src/lib/floor.ts` (`FloorTable.seats?: number | null`, `planInput` sends each table's `seats` and `withSeats: true`, the GraphQL fields), `/home/user/dashboard/src/lib/floor-draft.ts` (`setSeats`), `/home/user/dashboard/src/components/floor-layout-editor.tsx` (the table's item menu: a Seats number field under Name; the tile shows seats small under the name), `/home/user/dashboard/src/lib/i18n.ts`
- Test: `/home/user/dashboard/src/lib/floor-draft.test.ts`, `/home/user/dashboard/src/lib/floor.test.ts`

**Interfaces:**
- Produces: `setSeats(plan: FloorPlan, tableId: string, seats: number | null): FloorPlan` (clamped to 1 to 30, `null` clears), applied through `change(draft, ..)` like `setRound`, so it is one undo step. `FloorTable.seats` for Tasks 7 to 9.

- [ ] **Step 1: Write the failing tests:** `setSeats sets, clamps and clears, and undo through change brings the old seats back`; `planInput sends seats and withSeats`.
- [ ] **Step 2: Run** `npx vitest run src/lib/floor-draft.test.ts src/lib/floor.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; the field uses the existing number input pattern of the piece size fields. Copy: "Seats" / "座位", hint "Leave empty if not set" / "未設定可留空".
- [ ] **Step 4: Run** vitest, `npx tsc --noEmit`, `npx eslint` on the changed files. Expected: clean.
- [ ] **Step 5: Commit** "Seats per table in the layout editor (DAN-157)" and push.

### Task 7: Bookings client and Settings, Bookings (dashboard)

**Files:**
- Create: `/home/user/dashboard/src/lib/bookings.ts`, `/home/user/dashboard/src/lib/bookings.test.ts`, `/home/user/dashboard/src/components/booking-settings.tsx`, `/home/user/dashboard/src/app/shop/settings/bookings/page.tsx`
- Modify: `/home/user/dashboard/src/lib/settings.ts` (`SETTINGS_SECTIONS` gains `bookings` after `tables`; the `SettingsSection` type), `/home/user/dashboard/src/lib/i18n.ts`, `/home/user/dashboard/src/lib/activity-details.ts` (the booking actions and `seats_changed`, `booking_settings`)
- Test: `/home/user/dashboard/src/lib/bookings.test.ts`, `/home/user/dashboard/src/lib/settings.test.ts`

**Interfaces:**
- Produces, in `lib/bookings.ts`:
  - Types `Booking`, `BookingState`, `BookingSource`, `BookingSettings`, `BookingPeriod`, `BookingPick` matching Task 2 and Task 4.
  - Calls, each `(cloud: { url: string; token: string }, ...)`: `getBookings(day, days?)`, `getBookingPick(party, start, minutes, except?)`, `getBookingsUnseen()`, `getBookingsAhead()`, `makeBooking(input)`, `walkIn(party, name?, tableId?)`, `changeBooking(id, input)`, `moveBooking(id, tableId)`, `seatBooking(id)`, `cancelBooking(id, reason)`, `noShowBooking(id)`, `markBookingsSeen()`, `getBookingSettings()`, `setBookingSettings(input)`.
  - Pure: `londonDay(now: Date): string`, `addDays(day: string, n: number): string`, `londonTime(iso: string): string` ("19:00"), `sortForDay(list: Booking[]): Booking[]` (by start; cancelled and no-show last), `dayTotals(list): { bookings: number; guests: number }` (booked and seated only), `periodProblem(from: string, to: string, every: 15 | 30): CopyKey | null`.
- The Settings section: owner only; locked for Basic as Kitchen screens are (`featureState`); with table service off, the line "Switch on table service in Settings, Ordering first" and every switch disabled; each change saves at once; the line from `problems` when online is on and `no_hours` or `no_seats`. Weekday hours: per weekday up to 3 periods, each two time selects on the `every` grid; closed dates with a date input and a list.

- [ ] **Step 1: Write the failing tests:** `sortForDay puts cancelled and no-shows last`; `dayTotals counts booked and seated only`; `londonDay and londonTime use London time across the clock change` (`2027-03-28T00:30:00Z` is "00:30", `2027-03-28T01:30:00Z` is "02:30"); `periodProblem refuses a last start before the first and off-grid times`; `SETTINGS_SECTIONS lists bookings after tables`.
- [ ] **Step 2: Run** vitest on those files. Expected: FAIL.
- [ ] **Step 3: Implement** the client, the section and the page (in `SettingsFrame`, as `/shop/settings/tables` is). Every new copy key in both `en` and `zhHant`.
- [ ] **Step 4: Run** vitest, tsc, eslint. Expected: clean.
- [ ] **Step 5: Commit** "Settings, Bookings (DAN-157)" and push.

### Task 8: The Bookings page (dashboard)

**Files:**
- Modify: `/home/user/dashboard/src/app/shop/bookings/page.tsx` (Pro, or Basic with `bookingsAhead > 0`: `BookingsView`; otherwise `ProFeaturePage` as now)
- Create: `/home/user/dashboard/src/components/bookings-view.tsx` (day list, totals, day switcher), `/home/user/dashboard/src/components/booking-form.tsx` (New booking and Change), `/home/user/dashboard/src/components/booking-menu.tsx` (Seat, Move, Change, Cancel, No-show, Details; used by Task 9 too)
- Modify: `/home/user/dashboard/src/lib/i18n.ts`

**Interfaces:**
- Consumes: Task 7 client. `BookingMenu` props: `{ booking: Booking; tables: FloorTable[]; plan: ShopPlan; onDone: () => void }`.
- Behaviour to build (from the spec, Staff: the Bookings page): today by default with previous, next and a date input; rows by start with time, party, name, table, source, note, state, and "Email not sent" when `emailFailed`; totals; New booking and Walk-in buttons (hidden on Basic and with table service off, where the line "Switch table service on to take bookings" shows); the form asks `getBookingPick` when party, date, time and length are filled and shows the picked table, held tables marked and refused, "No table fits. Pick one." when `tableId` is null; time is any 15 minutes; opening the page calls `markBookingsSeen`; reload on the live `booking` and `floorplan` kinds and every 30 seconds.
- Move lists the tables with enough seats that are not held at the booking's time first, then the others marked held and refused (from `getBookingPick(.., except: id)`).
- Test ids: `bookings-day`, `bookings-prev`, `bookings-next`, `bookings-totals`, `booking-row` with `data-state`, `booking-new`, `booking-walk-in`, `booking-form`, `booking-pick`, `booking-menu`, `booking-cancel-reason`.

- [ ] **Step 1: Write the failing e2e** `e2e/bookings.spec.ts` test `staff take a phone booking, Dan picks the table, and the day list shows it` (against the local cloud built after Task 5): a plan with T1 2 seats, T2 4 seats; New booking for 3 at 19:00 shows T2 picked; Book; the row shows T2 and totals "1 booking · 3 guests".
- [ ] **Step 2: Run** `DAN_PICTURES=$S/p157 bash $S/d143.sh e2e e2e/bookings.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the page and components with the shared pieces in `src/components` (`Button`, `TextField`, `SelectField`, `Dialog`, `IconButton`) and lucide icons (`CalendarDays`, `UserPlus`, `Armchair`).
- [ ] **Step 4: Run** the e2e, vitest, tsc, eslint. Expected: PASS and clean.
- [ ] **Step 5: Commit** "The Bookings page (DAN-157)" and push.

### Task 9: Bookings on the floor plan, the sound and the count (dashboard)

**Files:**
- Modify: `/home/user/dashboard/src/lib/bookings.ts` (`tileBooking`, `restOfToday`), `/home/user/dashboard/src/components/floor-plan.tsx` (`TableTile` :474-541 line or badge; `TableMenu` :610+ "Bookings today" opening `BookingMenu`), `/home/user/dashboard/src/lib/shop-events.ts` (`booking` kind reloads `"bookings"`), `/home/user/dashboard/src/lib/nav.ts`, `/home/user/dashboard/src/components/shop-frame.tsx`, `/home/user/dashboard/src/components/phone-menu.tsx` (a count on the Bookings item), `/home/user/dashboard/src/lib/i18n.ts`
- Test: `/home/user/dashboard/src/lib/bookings.test.ts`, `/home/user/dashboard/src/lib/shop-events.test.ts`, `/home/user/dashboard/src/lib/nav.test.ts`

**Interfaces:**
- Produces: `tileBooking(list: Booking[], tableId: string, now: Date): { booking: Booking; late: boolean } | null` (the next `booked` booking starting within 2 hours, or started up to 30 minutes ago; `late` once past the start); `restOfToday(list: Booking[], tableId: string, now: Date): Booking[]` (booked and seated on that table whose start is later today, or which still hold the table now). `Reload` gains `"bookings"`; `SHOP_EVENT_KINDS` gains `"booking"`.
- The floor plan fetches `getBookings(today, 2)` so a booking after midnight shows before it (Review Focus 3). Tile: "Booked 19:00 · 4" or "Late 19:00 · 4" under the name on a free tile; on a busy tile a calendar badge top left with the time. Seat from the table menu opens the table unless busy (the cloud does it).
- Sound and count: the shop frame polls `getBookingsUnseen` on the `booking` kind and every 30 seconds; when it goes up, `queueSound("bookings-unseen:" + count, "order")`; the Bookings nav item shows the count while above 0.

- [ ] **Step 1: Write the failing tests:** `tileBooking shows a booking within two hours, late up to thirty minutes, then nothing`; `tileBooking at 23:15 shows a 00:30 booking from the next day`; `restOfToday keeps a seated booking that still holds the table`; `a booking event reloads bookings`; and the e2e `the floor plan shows the next booking and seats it` in `e2e/bookings.spec.ts` (tile line, menu, Seat, the table busy).
- [ ] **Step 2: Run** vitest and the e2e. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** vitest, tsc, eslint, `e2e/bookings.spec.ts`, and the floor-plan, floor-layout, table-session and smoke specs. Expected: PASS and clean.
- [ ] **Step 5: Commit** "Bookings on the floor plan, with the sound and count (DAN-157)" and push.

### Task 10: The guest API, limits and forgetting (cloud)

**Files:**
- Modify: `/home/user/cloud/server/src/public.rs`, `/home/user/cloud/server/src/bookings.rs`, `/home/user/cloud/src/sync.rs` (`run_jobs`: `bookings::forget_old` once an hour)
- Regenerate: `public.graphql`, `schema.graphql`
- Test: `/home/user/cloud/server/tests/public.rs` and `tests/bookings.rs`

**Interfaces:**
- Produces (GraphQL, public schema):
  - `PublicShop.bookings: PublicBookingOffer! { offered: Boolean!, largestParty: Int!, daysAhead: Int! }`
  - `bookingDays(party: Int!): [BookingDayOpen!]!` with `{ day: String!, full: Boolean! }`: today to `daysAhead`, without closed dates and days with no starts.
  - `bookingTimes(day: String!, party: Int!): [DateTime!]!`: `bookable_starts` where `pick_table` finds a table.
  - `bookTable(input: BookTableInput!): BookedTable!` with input `{ party, start, name, phone, email, note, locale }` and `BookedTable { token: String!, booking: PublicBooking! }`.
  - `booking(token: String!): PublicBooking!` and `cancelMyBooking(token: String!): PublicBooking!` (named apart from the staff `cancelBooking`).
  - `PublicBooking { number, name, party, start, minutes, state, cancelledBy, canCancel }`: no phone, email or table.
  - `pub async fn forget_old(store: &Store, now: DateTime<Utc>) -> DanResult<u64>`: clears name to "", phone, email and note, sets `forgotten`, for bookings whose London day is more than 90 days before `now`'s.
- `bookTable` checks, in order: offered (`bookings_off`), party 1 to `largestParty`, `start` is one of `bookingTimes` for its day, fields (email required online), limits (`book-ip`, `book-phone` by `phone_key` hash, `book-email` by hash; `rate_limited`), `already_booked` (a holding booking with the same `phone_key` overlapping), `bookings_full` (300 online made today), then under `booking_lock` the pick (`slot_taken` when none). Source `online`, `seen` false, activity by `ONLINE`, `Event::Booking { new_online: true }`, the Booked email.
- `cancelMyBooking`: `cancel-ip` limit, `too_late` from the start, cancels as `guest`, emails `CancelledByGuest`, works on Basic and with table service off.

- [ ] **Step 1: Write the failing tests:** `book_a_table_online_end_to_end` (offer, days, times, book, the booking in staff `bookings` unseen with source online, one email, the guest page, cancel, the email); `times_offered_leave_out_held_tables_and_notice`; `the_last_table_twice_at_once_gives_slot_taken`; `online_limits_count_one_phone_however_written` (Review Focus 5); `already_booked_for_an_overlapping_time`; `three_hundred_a_day_then_call_us` (insert 300 online bookings directly, then `bookings_full`); `the_guest_cannot_cancel_after_the_start`; `a_guest_on_basic_can_still_cancel`; `nothing_offered_on_basic_or_with_table_service_off`; `details_are_forgotten_after_ninety_days` (`forget_old` with a `now` 91 days on).
- [ ] **Step 2: Run** `cargo test -q --test public book` and `--test bookings`. Expected: FAIL.
- [ ] **Step 3: Implement** the resolvers, `forget_old` and the job.
- [ ] **Step 4: Run** the full `cloud/server` and `cloud` suites; `cargo build -q` in `cloud` for the local stack. Expected: PASS.
- [ ] **Step 5: Commit** "Guests book a table online; details forgotten after 90 days (DAN-157)" and push.

### Task 11: Book a table on the ordering site (order)

**Files:**
- Create: `/home/user/order/src/lib/bookings.ts`, `/home/user/order/src/lib/bookings.test.ts`, `/home/user/order/src/app/book/page.tsx`, `/home/user/order/src/app/booking/[token]/page.tsx`, `/home/user/order/src/components/book-table.tsx`, `/home/user/order/src/components/booking-status.tsx`, `/home/user/order/e2e/bookings.spec.ts`
- Modify: `/home/user/order/src/components/menu-screen.tsx` (Hero :111-152: Book a table beside the address and phone pills, when `shop.bookings.offered`), `/home/user/order/src/lib/i18n.ts` (every key in `en` and `zhHant`), `/home/user/order/src/lib/api.ts` (shop fields: `bookings { offered largestParty daysAhead }`, tolerated as missing from an older cloud)

**Interfaces:**
- Consumes: Task 10 public API.
- Produces: `getBookingDays(party)`, `getBookingTimes(day, party)`, `bookTable(input)`, `getBooking(token)`, `cancelMyBooking(token)`; pure `partyChoices(largest: number): number[]`, `dayLabel(day: string, locale: Locale, today: string): string` ("Today", "Tomorrow", "Sat 19 Dec").
- Routing: `/book` and `/booking/<token>` work in path mode as `/order/<token>` does (`use-site-path.ts`); `/booking/<token>` is noindex as the order page is. The form says the shop uses the details to manage the booking and Dan emails the confirmation. "More than <largest>? Call us on <phone>." `slot_taken` shows "That time has just gone. Pick another." and reloads the times. After booking: number, day, time, party, the shop's name, address and phone, "Your email is on its way", a link to the booking page. The booking page: state, and Cancel booking until the start.

- [ ] **Step 1: Write the failing tests:** unit `partyChoices` and `dayLabel`; e2e `a guest books a table and cancels it from the booking page` and `a time that has just gone says so and shows the times again` (two contexts book the last table), against the local cloud with pictures to `$S/p157`.
- [ ] **Step 2: Run** `npx vitest run src/lib/bookings.test.ts` and the e2e. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** vitest, tsc, eslint, the new e2e and `e2e/ordering.spec.ts`. Expected: PASS and clean.
- [ ] **Step 5: Commit** "Book a table on the ordering site (DAN-157)" and push.

### Task 12: Docs, wiki and Linear

**Files:**
- Modify: `/home/user/cloud/README.md` (or the server README section listing features), `/home/user/dashboard/README.md` (Bookings and Settings rows, e2e list), `/home/user/order/README.md` (Book a table, the booking page)
- Modify (wiki): `Shop-Dashboard.md`, `Customer-Ordering.md`, `Plans-and-Tiers.md` (Bookings built), `Cloud-GraphQL-API.md`, `Product-Overview.md`, the decision log (RK's five answers of 15 Dec 2026 and the approval; the calls marked as Claude's), each with `last_updated`
- Linear: DAN-157 comment with pictures from `$S/p157`

- [ ] **Step 1:** Update the READMEs and wiki pages. Prose says "Ryan"; decisions say "RK".
- [ ] **Step 2: Run** `python3 .agents/scripts/check-wiki-links.py` in the wiki. Expected: 0 broken.
- [ ] **Step 3: Commit** each repo and push (wiki to main and the branch).
- [ ] **Step 4:** Upload the pictures and comment on DAN-157, ending with `_Posted by Claude Code_`. Leave the ticket for RK to move.
