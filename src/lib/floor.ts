import { graphql, NotKnownError } from "./graphql-client";
import { isToPay } from "./paying";
import { MAX_TABLES, parseTables, tooManyTables } from "./tables";
import type { CopyKey } from "./i18n";
import type { Locale } from "./storage";
import type { Order } from "./types";

/**
 * The floor plan (RK, 6 and 7 Dec 2026, DAN-81): a page of its own. The menu
 * link shows only while table service is on (RK, 14 Dec 2026, DAN-155); a
 * page opened from an old link says to switch it on in Settings, Ordering.
 * With it on, the page shows the shop's tables
 * as a room in the area chosen at the top (Inside, Outside, Bar), the
 * collection orders and a live bar along the bottom. The owner lists the
 * tables and puts each in an area.
 *
 * The owner lays out each room too (RK, 14 Dec 2026, DAN-155): each table is
 * a rectangle, square or round, moved and sized by hand, and the room's
 * other pieces (a bar, a wall, a door) are rectangles with a label. The
 * cloud keeps where each one stands (see floor-room). A table not laid out
 * yet takes its seat from today's derived room (see floor-layout).
 *
 * Tapping a table lights it and opens a small menu beside it: the area and
 * the table, then phones, time and the bill when those exist, then what can
 * be done there. A new order for it, Mark paid, Move to another table (the
 * other tables are outlined; tap the one to move to), Print the bill, Open
 * or Close the table, and a new key for its QR card (DAN-130). Tapping
 * anywhere else lets go of it.
 *
 * On Dan Pro, guests at a table call staff from their phone (RK, 8 Dec 2026,
 * DAN-132): for water, cutlery, napkins, someone to come over, or the bill.
 * The calls show here only, at the top of the page and on the table's tile,
 * with a sound, until staff tap Seen.
 *
 * The cloud keeps the plan and says how each table is doing (`tablesNow`):
 * a table is free again by itself once every order at it is served (or
 * cancelled) and nothing is left to pay. Tables and areas keep their ids when
 * they are renamed, so a booking can hold a table later.
 */

export type FloorArea = { id: string; name: string };
/** Where a table stands in its room, in room units (see floor-room). */
export type FloorPlace = { x: number; y: number; width: number; length: number; round: boolean };
/** `place`: where the owner put it; none until the room is laid out. */
/** `seats`: how many it seats, 1 to 30, for bookings (DAN-157); none when not set. */
export type FloorTable = { id: string; name: string; areaId: string | null; place?: FloorPlace | null; seats?: number | null };
/** A piece of a room that is not a table: a bar, a wall, a door. */
export type FloorPiece = { id: string; areaId: string | null; label: string | null; x: number; y: number; width: number; length: number };
/** `version` rises at every save (DAN-211, text 35); 0 for a plan from before, none from a cloud that does not count. */
export type FloorPlan = { areas: FloorArea[]; tables: FloorTable[]; pieces: FloorPiece[]; version?: number };

/** How one table is doing now, as the cloud says. */
export type TableNow = {
  /** Null for orders at a table that is not on the plan. */
  tableId: string | null;
  name: string;
  busy: boolean;
  /** Its open orders, oldest first. */
  orderIds: string[];
  totalPence: number;
  /** Still to pay in person: what Mark paid takes. */
  toPayPence: number;
  /** When its first open order was placed. */
  since: string | null;
  /** Its table session while it is open or paying (DAN-130); null when the table is closed or not on the plan. */
  session: TableSessionNow | null;
  /** Every order of the open table is paid and finished, nothing waits on its bill and nobody pays (DAN-275): it can be closed for the next guests. */
  allPaid?: boolean;
  /**
   * What an earlier party left open at this table (DAN-211, text 71): its
   * orders, a paid one that nobody served too, and what it still owes. Null
   * when nobody sits there now. `orderIds`, `totalPence` and `toPayPence`
   * above count both parties.
   */
  before?: { orderIds: string[]; toPayPence: number } | null;
};

/** Which party at a table is meant: the one that sits there now, or the one before it (DAN-211, text 71). */
export type TablePart = "NOW" | "BEFORE";

/**
 * The party that sits at a table now, apart from an earlier one (DAN-211,
 * text 71): its own orders, what it owes, and what the earlier party still
 * owes. `part` is what Mark paid and the bill name to the cloud, and nothing
 * where no earlier party left anything: then the table is one party's, as before.
 */
export function partyNow(table: TableNow): { orderIds: string[]; toPayPence: number; beforePence: number; part: TablePart | undefined } {
  const before = table.before ?? null;
  if (!before) return { orderIds: table.orderIds, toPayPence: table.toPayPence, beforePence: 0, part: undefined };
  const earlier = new Set(before.orderIds);
  return {
    orderIds: table.orderIds.filter((id) => !earlier.has(id)),
    toPayPence: Math.max(0, table.toPayPence - before.toPayPence),
    beforePence: before.toPayPence,
    part: "NOW",
  };
}

/**
 * What the owner is told before closing the shop (DAN-275): closing ends
 * every table, so the tables that have items on their bill that are not sent,
 * and the tables that still have to pay with their sum.
 */
export function tablesAtClosing(tables: TableNow[]): { ordering: number; owing: number; owingPence: number } {
  const owing = tables.filter((table) => table.toPayPence > 0);
  return {
    ordering: tables.filter((table) => (table.session?.unsent ?? 0) > 0).length,
    owing: owing.length,
    owingPence: owing.reduce((sum, table) => sum + table.toPayPence, 0),
  };
}

/** Whether a party is seated at a table that keeps its bill or starts a new one (DAN-275). */
export type Sitting = "KEEP" | "NEW";

/**
 * Seating a party at a table that is still open asks first (DAN-275). Null:
 * the table is not open, nothing to ask. `canStartNew` is false while
 * anything there is to pay or somebody pays by card: the cloud refuses a new
 * bill then.
 */
export function sittingQuestion(table: TableNow | null | undefined): { canStartNew: boolean } | null {
  if (!table?.session) return null;
  return { canStartNew: table.toPayPence === 0 && !table.session.cardPayment };
}

/**
 * A table's session (RK, 8 Dec 2026, DAN-130): the party at the table, from
 * the first scan of its QR card (or staff opening it) until it is paid.
 * `paying`: its bill was printed, so phones order nothing new until staff
 * reopen it.
 */
export type TableSessionNow = {
  id: string;
  status: "open" | "paying";
  openedBy: "guest" | "staff";
  openedAt: string;
  phones: number;
  calls: TableCallNow[];
  /** A guest paying for the table's cart by card (DAN-146); null otherwise. */
  cardPayment: TableCardPayment | null;
  /** Items on the table's bill that are not sent (DAN-275): portions, not lines. */
  unsent?: number;
};

/**
 * A guest paying for the table's shared cart by card (RK, 9 Dec 2026,
 * DAN-146): who (as the table knows them: a first name, or Guest 2), since
 * when, and until when it holds the cart at the latest.
 */
export type TableCardPayment = { by: { number: number; name: string }; since: string; until: string };

/** What a guest can call staff for (DAN-132), in Dan's order. */
export const TABLE_CALL_KINDS = ["water", "cutlery", "napkins", "come_over", "bill"] as const;
export type TableCallKind = (typeof TABLE_CALL_KINDS)[number];

/** What each call says, in English and Chinese. */
export const CALL_WORDS: Record<TableCallKind, CopyKey> = {
  water: "callWater",
  cutlery: "callCutlery",
  napkins: "callNapkins",
  come_over: "callComeOver",
  bill: "callBill",
};

/** A call from a table that staff have not seen yet. */
export type TableCallNow = { id: string; kind: TableCallKind; at: string };

/** Calls from tables, as the owner set them: `offered` is what guests can call for now (Dan Pro, eat-in on). */
export type TableCallSettings = { on: boolean; kinds: TableCallKind[]; offered: TableCallKind[] };

/** A table's card code (owner only): the card's address is the ordering address with `/t/<code>`. */
export type TableCode = { tableId: string; code: string; generation: number; issuedAt: string };

/** One key a table was given (owner only): only the current one works. */
export type TableKeyIssue = { generation: number; tableName: string; issuedAt: string; byName: string; current: boolean };

/** Who opens a table: the first guest to scan its card, or staff on the floor plan. */
export type TableOpener = "guest" | "staff";

/** The page, in the menu after Orders while table service is on. */
export const FLOOR_ROUTE = "/shop/floor";

export const EMPTY_PLAN: FloorPlan = { areas: [], tables: [], pieces: [] };
export const MAX_AREAS = 12;
export const MAX_AREA_CHARS = 24;
/** The page checks again this often, besides the live channel. */
export const CHECK_EVERY_MS = 30_000;

const PLAN = "version areas { id name } tables { id name areaId seats place { x y width length round } } pieces { id areaId label x y width length }";
const NOW_BEFORE = "tableId name busy orderIds totalPence toPayPence since session { id status openedBy openedAt phones calls { id kind at } cardPayment { by { number name } since until } }";
let nowKnown = true;
const NOW =
  "tableId name busy orderIds totalPence toPayPence since allPaid before { orderIds toPayPence } session { id status openedBy openedAt phones unsent calls { id kind at } cardPayment { by { number name } since until } }";
const CODE = "tableId code generation issuedAt";

type Cloud = { url: string; token: string };

export async function getFloorPlan(cloud: Cloud): Promise<FloorPlan> {
  return (await graphql<{ floorPlan: FloorPlan }>(cloud.url, `query { floorPlan { ${PLAN} } }`, {}, { token: cloud.token })).floorPlan;
}

export async function getTablesNow(cloud: Cloud): Promise<TableNow[]> {
  const ask = async (fields: string) => (await graphql<{ tablesNow: TableNow[] }>(cloud.url, `query { tablesNow { ${fields} } }`, {}, { token: cloud.token })).tablesNow;
  try {
    return await ask(nowKnown ? NOW : NOW_BEFORE);
  } catch (caught) {
    // A cloud from before the unsent items, All paid and an earlier party's debt (DAN-275): asked as before from now on.
    // Only on the cloud's own refusal: an answer that broke off is asked again whole (DAN-211, text 49).
    if (!nowKnown || !(caught instanceof NotKnownError)) throw caught;
    const found = await ask(NOW_BEFORE);
    nowKnown = false;
    return found;
  }
}

/** The table with this id as it is now, for a question before a party is seated at it (DAN-275). Null when it cannot be read: the party is seated as before. */
export async function tableNowById(cloud: Cloud, tableId: string): Promise<TableNow | null> {
  try {
    return (await getTablesNow(cloud)).find((table) => table.tableId === tableId) ?? null;
  } catch {
    return null;
  }
}

/**
 * What Save sends. The layout editor (`layout`) sends each table's place,
 * seats (DAN-157) and the room pieces. The tables editor sends the seats too
 * (DAN-211, text 24: a phone has no layout editor), but no places and no
 * pieces, so the cloud keeps the layout as last saved, even if the page is
 * out of date.
 */
export function planInput(plan: FloorPlan, layout: boolean) {
  const place = (table: FloorTable) => (table.place ? { x: table.place.x, y: table.place.y, width: table.place.width, length: table.place.length, round: table.place.round } : null);
  return {
    areas: plan.areas.map(({ id, name }) => ({ id, name })),
    tables: plan.tables.map((table) =>
      layout ? { id: table.id, name: table.name, areaId: table.areaId, place: place(table), seats: table.seats ?? null } : { id: table.id, name: table.name, areaId: table.areaId, seats: table.seats ?? null },
    ),
    pieces: layout ? plan.pieces.map(({ id, areaId, label, x, y, width, length }) => ({ id, areaId, label, x, y, width, length })) : null,
    withSeats: true,
    // The version the editor was opened with: the cloud refuses the save (`plan_changed`) when another device has saved since.
    ...(typeof plan.version === "number" ? { version: plan.version } : {}),
  };
}

/** The most seats a table may have. */
export const MAX_SEATS = 30;

/** Seats as typed in a box: 1 to 30, or null for not set. */
export function seatsTyped(text: string): number | null {
  const digits = text.replace(/[\uff10-\uff19]/g, (digit) => String(digit.charCodeAt(0) - 0xff10)).replace(/\D/g, "");
  if (!digits) return null;
  const seats = Number(digits);
  return seats < 1 ? null : Math.min(seats, MAX_SEATS);
}

/** The seats of the shop's biggest table, or null while no table has its seats (DAN-211, text 24). */
export function biggestTable(plan: Pick<FloorPlan, "tables">): number | null {
  const seats = plan.tables.map((table) => table.seats ?? 0).filter((n) => n > 0);
  return seats.length > 0 ? Math.max(...seats) : null;
}

/** Owner only. The whole plan as it should be now; `layout` when it comes from the layout editor. */
export async function saveFloorPlan(cloud: Cloud, plan: FloorPlan, { layout = false }: { layout?: boolean } = {}): Promise<FloorPlan> {
  const data = await graphql<{ saveFloorPlan: FloorPlan }>(cloud.url, `mutation($plan: FloorPlanInput!) { saveFloorPlan(plan: $plan) { ${PLAN} } }`, { plan: planInput(plan, layout) }, { token: cloud.token });
  return data.saveFloorPlan;
}

/**
 * Everything still to pay at the table, once the shop has seen `expectedPence`. Answers how many orders were marked.
 * With `part`, only that party's, and `expectedPence` is its sum (DAN-211, text 71). The cloud closes the table
 * only at the end of the meal (DAN-274): where tables pay at the end and nothing is still New or Preparing.
 */
export async function markTablePaid(cloud: Cloud, table: string, expectedPence: number, part?: TablePart): Promise<number> {
  const data = await graphql<{ markTablePaid: { id: string }[] }>(
    cloud.url,
    part
      ? "mutation($t: String!, $p: Int!, $part: TablePart) { markTablePaid(table: $t, expectedPence: $p, part: $part) { id } }"
      : "mutation($t: String!, $p: Int!) { markTablePaid(table: $t, expectedPence: $p) { id } }",
    part ? { t: table, p: expectedPence, part } : { t: table, p: expectedPence },
    { token: cloud.token },
  );
  return data.markTablePaid.length;
}

/** Owner only. Every open order at `from` goes to `to`. Answers how many moved. */
export async function moveTable(cloud: Cloud, from: string, to: string): Promise<number> {
  const data = await graphql<{ moveTable: { id: string }[] }>(cloud.url, "mutation($f: String!, $t: String!) { moveTable(from: $f, to: $t) { id } }", { f: from, t: to }, { token: cloud.token });
  return data.moveTable.length;
}

/** What a move of a party did (DAN-211, text 52): `bookingLeft` is a seated booking that stays, because the new table is held for another booking. */
export type PartyMoved = { orders: number; bookingLeft: { number: number; name: string } | null };

/**
 * Moves a party whole (DAN-211, text 52), owner only: its open orders, the
 * ones that wait for their payment, its phones with the bill they share, and
 * its seated booking when the new table is free for it. The new table is
 * open to phones afterwards when the old one was.
 */
export async function moveParty(cloud: Cloud, from: string, to: string): Promise<PartyMoved> {
  const data = await graphql<{ moveParty: { orders: { id: string }[]; bookingLeft: { number: number; name: string } | null } }>(
    cloud.url,
    "mutation($f: String!, $t: String!) { moveParty(from: $f, to: $t) { orders { id } bookingLeft { number name } } }",
    { f: from, t: to },
    { token: cloud.token },
  );
  return { orders: data.moveParty.orders.length, bookingLeft: data.moveParty.bookingLeft };
}

/** After a move on the floor plan: where the party is now, and the booking that stayed behind, by its name or, for a walk-in without one, its number. */
export function movedWords(moved: PartyMoved, from: string, to: string, t: (key: "floorMoved" | "floorMovedBookingLeft") => string): string {
  const left = moved.bookingLeft;
  if (!left) return t("floorMoved").replace("{table}", to);
  return t("floorMovedBookingLeft")
    .replaceAll("{table}", to)
    .replace("{from}", from)
    .replace("{name}", left.name.trim() || String(left.number).padStart(4, "0"));
}

/** The table's bill on a kitchen printer (DAN-129). An open table then takes no new orders (DAN-130). */
export async function printTableBill(cloud: Cloud, table: string, printerId: string, part?: TablePart): Promise<void> {
  await graphql<{ printTableBill: boolean }>(
    cloud.url,
    part ? "mutation($t: String!, $p: String!, $part: TablePart) { printTableBill(table: $t, printerId: $p, part: $part) }" : "mutation($t: String!, $p: String!) { printTableBill(table: $t, printerId: $p) }",
    part ? { t: table, p: printerId, part } : { t: table, p: printerId },
    { token: cloud.token },
  );
}

// ------------------------------------------------------------------ table sessions and cards (DAN-130)

/** Opens a table for a party: phones that scan its card join. */
export async function openTable(cloud: Cloud, tableId: string): Promise<void> {
  await graphql<{ openTable: { id: string } }>(cloud.url, "mutation($t: String!) { openTable(tableId: $t) { id } }", { t: tableId }, { token: cloud.token });
}

/** Closes a table: its phones go back to the first screen. Its orders stay. */
export async function closeTable(cloud: Cloud, tableId: string): Promise<void> {
  await graphql<{ closeTable: boolean }>(cloud.url, "mutation($t: String!) { closeTable(tableId: $t) }", { t: tableId }, { token: cloud.token });
}

/** Stops a table's new orders while its bill is dealt with (`paying`), or lets them start again. */
export async function setTablePaying(cloud: Cloud, tableId: string, paying: boolean): Promise<void> {
  await graphql<{ setTablePaying: { id: string } }>(cloud.url, "mutation($t: String!, $p: Boolean!) { setTablePaying(tableId: $t, paying: $p) { id } }", { t: tableId, p: paying }, { token: cloud.token });
}

/** Owner only. Each table's card code, in the plan's order. */
export async function getTableCodes(cloud: Cloud): Promise<TableCode[]> {
  return (await graphql<{ tableCodes: TableCode[] }>(cloud.url, `query { tableCodes { ${CODE} } }`, {}, { token: cloud.token })).tableCodes;
}

/** Owner only. A new key for the table: old links stop, phones scan again, the card still works. */
export async function reissueTableKey(cloud: Cloud, tableId: string): Promise<TableCode> {
  return (await graphql<{ reissueTableKey: TableCode }>(cloud.url, `mutation($t: String!) { reissueTableKey(tableId: $t) { ${CODE} } }`, { t: tableId }, { token: cloud.token })).reissueTableKey;
}

/** Owner only. The keys a table was given, newest first. */
export async function getTableKeyLog(cloud: Cloud, tableId: string): Promise<TableKeyIssue[]> {
  return (
    await graphql<{ tableKeyLog: TableKeyIssue[] }>(cloud.url, "query($t: String!) { tableKeyLog(tableId: $t) { generation tableName issuedAt byName current } }", { t: tableId }, { token: cloud.token })
  ).tableKeyLog;
}

export async function getTableOpening(cloud: Cloud): Promise<TableOpener> {
  return (await graphql<{ tableOpening: { by: TableOpener } }>(cloud.url, "query { tableOpening { by } }", {}, { token: cloud.token })).tableOpening.by;
}

/** Owner only. */
export async function setTableOpening(cloud: Cloud, by: TableOpener): Promise<TableOpener> {
  return (await graphql<{ setTableOpening: { by: TableOpener } }>(cloud.url, "mutation($b: TableOpener!) { setTableOpening(by: $b) { by } }", { b: by }, { token: cloud.token })).setTableOpening.by;
}

// ------------------------------------------------------------------ calls from tables (DAN-132)

/** Staff saw a call (`callId`), or every call the table has waiting. */
export async function seeTableCalls(cloud: Cloud, tableId: string, callId?: string): Promise<void> {
  await graphql<{ seeTableCalls: { id: string } }>(cloud.url, "mutation($t: String!, $c: String) { seeTableCalls(tableId: $t, callId: $c) { id } }", { t: tableId, c: callId ?? null }, { token: cloud.token });
}

export async function getTableCalls(cloud: Cloud): Promise<TableCallSettings> {
  return (await graphql<{ tableCalls: TableCallSettings }>(cloud.url, "query { tableCalls { on kinds offered } }", {}, { token: cloud.token })).tableCalls;
}

/** Owner only, on Dan Pro. `kinds` are the calls switched on. */
export async function setTableCalls(cloud: Cloud, on: boolean, kinds: TableCallKind[]): Promise<TableCallSettings> {
  return (
    await graphql<{ setTableCalls: TableCallSettings }>(cloud.url, "mutation($on: Boolean!, $k: [TableCallKind!]!) { setTableCalls(on: $on, kinds: $k) { on kinds offered } }", { on, k: kinds }, { token: cloud.token })
  ).setTableCalls;
}

/** A waiting call with its table, for the list at the top of the page. */
export type WaitingCall = TableCallNow & { tableId: string; table: string };

/** Every waiting call, oldest first. */
export function waitingCalls(now: TableNow[]): WaitingCall[] {
  return now
    .flatMap((entry) => (entry.tableId && entry.session ? (entry.session.calls ?? []).map((call) => ({ ...call, tableId: entry.tableId!, table: entry.name })) : []))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
}

/** Calls not in `known`: the ones to sound for. */
export function newCalls(known: ReadonlySet<string>, calls: WaitingCall[]): WaitingCall[] {
  return calls.filter((call) => !known.has(call.id));
}

// ------------------------------------------------------------------ the page's rules

export type Tab = "all" | "busy" | "free";

/** A tile: the table on the plan, and how it is doing (free until the cloud says otherwise). */
export type Tile = { table: FloorTable | null; now: TableNow };

/** A part of the page: an area's tiles, the tiles in no area, or tables not on the plan. */
export type Section = { key: string; area: FloorArea | null; offPlan: boolean; tiles: Tile[] };

const free = (table: FloorTable): TableNow => ({ tableId: table.id, name: table.name, busy: false, orderIds: [], totalPence: 0, toPayPence: 0, since: null, session: null });

/**
 * The plan's tiles, area by area in the plan's order, then the tables in no
 * area, then the tables with open orders that are not on the plan. Empty
 * sections are left out; a tab keeps only busy or free tiles.
 */
export function sections(plan: FloorPlan, now: TableNow[], tab: Tab = "all"): Section[] {
  const byId = new Map(now.filter((entry) => entry.tableId).map((entry) => [entry.tableId!, entry]));
  const tileOf = (table: FloorTable): Tile => ({ table, now: byId.get(table.id) ?? free(table) });
  const keep = (tile: Tile) => tab === "all" || (tab === "busy" ? tile.now.busy : !tile.now.busy);
  const areaIds = new Set(plan.areas.map((area) => area.id));
  const out: Section[] = plan.areas.map((area) => ({
    key: area.id,
    area,
    offPlan: false,
    tiles: plan.tables.filter((table) => table.areaId === area.id).map(tileOf).filter(keep),
  }));
  out.push({ key: "none", area: null, offPlan: false, tiles: plan.tables.filter((table) => !table.areaId || !areaIds.has(table.areaId)).map(tileOf).filter(keep) });
  out.push({ key: "off-plan", area: null, offPlan: true, tiles: now.filter((entry) => !entry.tableId && entry.busy).map((entry) => ({ table: null, now: entry })).filter(keep) });
  return out.filter((section) => section.tiles.length > 0);
}

/** One room the area tabs can show: a named area, tables in no area, or busy tables that are not on the plan. */
export type RoomChoice = { key: string; area: FloorArea | null; offPlan: boolean };

/**
 * The rooms, in the plan's order. An area is listed even while it has no
 * tables. Tables and room pieces in no area (or in an area that has gone)
 * share a room. Busy tables that are not on the plan are a room of their own.
 */
export function roomChoices(plan: FloorPlan, now: TableNow[]): RoomChoice[] {
  const areaIds = new Set(plan.areas.map((area) => area.id));
  const loose = (areaId: string | null) => !areaId || !areaIds.has(areaId);
  const choices: RoomChoice[] = plan.areas.map((area) => ({ key: area.id, area, offPlan: false }));
  if (plan.tables.some((table) => loose(table.areaId)) || (plan.pieces ?? []).some((piece) => loose(piece.areaId))) choices.push({ key: "none", area: null, offPlan: false });
  if (now.some((entry) => !entry.tableId && entry.busy)) choices.push({ key: "off-plan", area: null, offPlan: true });
  return choices;
}

/** The tiles of one room, in plan order. Empty when that room has nothing to show. */
export function roomTiles(plan: FloorPlan, now: TableNow[], key: string): Tile[] {
  return sections(plan, now).find((section) => section.key === key)?.tiles ?? [];
}

/** How many tables are busy and free, for the tabs and the live bar. Off-plan tables count as busy. */
export function counts(plan: FloorPlan, now: TableNow[]): { all: number; busy: number; free: number } {
  const all = sections(plan, now);
  const tiles = all.flatMap((section) => section.tiles);
  const busy = tiles.filter((tile) => tile.now.busy).length;
  return { all: tiles.length, busy, free: tiles.length - busy };
}

/** Whole minutes since `iso`, never below 0. */
/**
 * The card payment a table's guest is making now (DAN-146), or null. Its
 * `until` is when the cloud lets go of the cart at the latest: past it, the
 * page stops showing it, even if no word came.
 */
export function payingByCard(session: TableSessionNow | null, now: number): TableCardPayment | null {
  const card = session?.cardPayment ?? null;
  return card && Date.parse(card.until) > now ? card : null;
}

/** The guest as the table knows them: their first name, or "Guest 2". */
export function guestName(by: { number: number; name: string }, guestN: string): string {
  return by.name || guestN.replace("{n}", String(by.number));
}

export function minutesSince(iso: string | null, now: number): number | null {
  if (!iso) return null;
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
}

/** "12 min", "1 h 05"; 12 分, 1 小時 05 分. */
export function sinceLabel(minutes: number, locale: Locale = "en"): string {
  const zh = locale === "zh-Hant";
  // In Chinese as the kitchen screens and the bookings write it (DAN-211, text 56): 「12 分鐘」, 「1 小時 5 分鐘」.
  if (minutes < 60) return zh ? `${minutes} 分鐘` : `${minutes} min`;
  const rest = String(minutes % 60).padStart(2, "0");
  return zh ? `${Math.floor(minutes / 60)} 小時 ${minutes % 60} 分鐘` : `${Math.floor(minutes / 60)} h ${rest}`;
}

/** Collection orders still going, oldest first: not collected or cancelled yet, or still to pay. */
export function openCollection(orders: Order[]): Order[] {
  return orders
    .filter((order) => order.fulfilment === "collection" && order.status !== "cancelled" && (order.status !== "completed" || isToPay(order)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.number - b.number);
}

/** What the live bar along the bottom says: the board's columns and the tables. */
export type Live = { newOrders: number; preparing: number; ready: number; busy: number; tables: number; toPayPence: number; collection: number };

export function liveNow(plan: FloorPlan, now: TableNow[], orders: Order[]): Live {
  const going = orders.filter((order) => order.status !== "cancelled");
  const count = counts(plan, now);
  return {
    newOrders: going.filter((order) => order.status === "new").length,
    preparing: going.filter((order) => order.status === "preparing").length,
    ready: going.filter((order) => order.status === "ready").length,
    busy: count.busy,
    tables: count.all,
    toPayPence: now.reduce((sum, entry) => sum + entry.toPayPence, 0),
    collection: openCollection(orders).length,
  };
}

/** The tables a table's orders can move to: the plan's others, free ones first. */
export function moveTargets(plan: FloorPlan, now: TableNow[], from: string): { table: FloorTable; busy: boolean }[] {
  const busyIds = new Set(now.filter((entry) => entry.busy && entry.tableId).map((entry) => entry.tableId));
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  return plan.tables
    .filter((table) => !same(table.name, from))
    .map((table) => ({ table, busy: busyIds.has(table.id) }))
    .sort((a, b) => Number(a.busy) - Number(b.busy));
}

// ------------------------------------------------------------------ editing

/** A new id for a table, an area or a room piece: the cloud keeps it for good. */
export function newId(prefix: "t" | "a" | "p"): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "").slice(0, 16) : Math.random().toString(36).slice(2, 14);
  return `${prefix}${random}`;
}

/**
 * Adds tables the way an owner writes them ("1-12, 20, A1") to an area.
 * Tables already on the plan are left where they are, and said.
 */
export function addTables(plan: FloorPlan, input: string, areaId: string | null): { plan: FloorPlan; added: string[]; already: string[] } {
  const names = parseTables(input);
  const have = new Set(plan.tables.map((table) => table.name.toLowerCase()));
  const added = names.filter((name) => !have.has(name.toLowerCase()));
  const already = names.filter((name) => have.has(name.toLowerCase()));
  if (plan.tables.length + added.length > MAX_TABLES) throw tooManyTables();
  return { plan: { ...plan, tables: [...plan.tables, ...added.map((name) => ({ id: newId("t"), name, areaId, place: null }))] }, added, already };
}

/** Takes an area off: its tables stay, in no area, where they stood; its room pieces go with it. */
export function removeArea(plan: FloorPlan, areaId: string): FloorPlan {
  return {
    areas: plan.areas.filter((area) => area.id !== areaId),
    tables: plan.tables.map((table) => (table.areaId === areaId ? { ...table, areaId: null } : table)),
    pieces: (plan.pieces ?? []).filter((piece) => piece.areaId !== areaId),
  };
}

/**
 * The cards to print (DAN-130): one per table on the plan, in its order, with
 * its code. A table whose code has not come yet is left out.
 */
export function cardsOf(plan: FloorPlan, codes: TableCode[]): { table: FloorTable; code: string }[] {
  const byId = new Map(codes.map((entry) => [entry.tableId, entry.code]));
  return plan.tables.flatMap((table) => {
    const code = byId.get(table.id);
    return code ? [{ table, code }] : [];
  });
}

// ------------------------------------------------------------------ the live channel

type Listener = () => void;
const listeners = new Set<Listener>();

/**
 * The owner changed the floor plan, or a table opened, closed or had its key
 * reissued (the live channel's `floorplan`): every Floor plan page loads again.
 */
export function tellFloorPlan() {
  for (const listener of [...listeners]) listener();
}

export function onFloorPlan(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * A table's name for its tile (DAN-211, text 32): the last part, the one that
 * tells "Window 1" from "Window 2", is shown whole, and only the start is cut
 * to the room that is left. A name of one word, or one whose last part is
 * itself a long word, is cut at its end as before.
 */
export function tableNameParts(name: string): { start: string; last: string } {
  const found = /^(.*\S)([ -]+)(\S+)$/.exec(name.trim());
  if (!found || [...found[3]].length > 3) return { start: name, last: "" };
  // The hyphen stays with the last part, a space is kept before it.
  return { start: found[1], last: `${found[2].includes("-") ? "-" : " "}${found[3]}` };
}

/** When a card's key was made, in the language on the screen (DAN-211, text 56): "24 Dec 2026, 06:06", 「2026年12月24日 06:06」. */
export function keyDate(iso: string, locale: Locale = "en"): string {
  const at = new Date(iso);
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", ...options }).format(at);
  if (locale !== "zh-Hant") return part({ day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `${part({ year: "numeric" })}年${part({ month: "numeric" })}月${part({ day: "numeric" })}日 ${part({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
}
