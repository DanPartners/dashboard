import { KITCHEN_ROUTE } from "./focus";
import { graphql, KEPT_ALLERGENS } from "./graphql-client";
import type { CopyKey } from "./i18n";
import type { AppliedAddon, Category, ChosenOption, Fulfilment, KeptAllergens, MenuItem, OrderSource, TicketComponent } from "./types";

/**
 * Kitchen screens by station (RK, 8 Dec 2026, DAN-133), on Dan Pro. The
 * owner names the kitchen's stations (Wok, Fryer) in Settings, Kitchen, and
 * picks the menu categories each makes, as for a kitchen printer; a station
 * with none takes whole orders, for a pass. A tablet on the Kitchen page
 * shows the stations it picked, which it keeps itself.
 *
 * An order reaches the kitchen when the shop accepts it, the moment a kitchen
 * printer prints. Each station taps Done for its part; when every station is
 * done, the cloud moves the order to Ready by itself. A ticket on a screen
 * longer than the owner's delay turns red and says Late. Recall brings back a
 * station's last Done, within 10 minutes.
 *
 * Not part of DanClient: the kitchen is the cloud's, like the printers.
 */

export { KITCHEN_ROUTE };
export const MAX_STATIONS = 8;
/** A station's name, in characters. */
export const MAX_STATION_NAME = 24;
export const DEFAULT_DELAY = 15;
export const MAX_DELAY = 90;
/** The Kitchen page checks again this often, besides the live channel. */
export const CHECK_EVERY_MS = 30_000;

export type KitchenStation = {
  id: string;
  name: string;
  /** The categories it makes, by id. Empty: whole orders, for a pass. */
  categories: string[];
};

export type Kitchen = {
  stations: KitchenStation[];
  /** Minutes a ticket may wait before it is late. */
  delayMinutes: number;
  /** In use: Dan Pro, with a station set up. */
  on: boolean;
};

/** A line as a station's ticket shows it: one item of a set meal on its own when the set is split between stations. */
export type KitchenLine = {
  qty: number;
  number: number;
  nameEn: string;
  nameZh: string;
  options: ChosenOption[];
  addons: AppliedAddon[];
  components: TicketComponent[];
  /** How many of it this station had made at its last Done (DAN-211, text 37). 0 on an order not changed in the kitchen. */
  made: number;
  /** How many came with a change after the order reached the kitchen, and are still to make. */
  added: number;
  /** As the order kept them (DAN-308): of what this station makes, where a set is split. Null: nothing was kept. */
  allergens: KeptAllergens | null;
};

/** A station with something on an order, and whether it is done. */
export type KitchenPart = { stationId: string; name: string; done: boolean };

export type KitchenTicket = {
  orderId: string;
  number: number;
  stationId: string;
  /** When the order reached the kitchen: its wait counts from here. */
  since: string;
  source: OrderSource;
  fulfilment: Fulfilment;
  table: string | null;
  notes: string;
  /** Something the ticket shows was changed in the kitchen: its dishes, its note or its table (DAN-211, text 37). */
  changed: boolean;
  dishesChanged: boolean;
  noteChanged: boolean;
  tableChanged: boolean;
  /** Something on the order is only for people aged 18 or over (DAN-296): whoever hands it over checks their ID. */
  ageCheck: boolean;
  lines: KitchenLine[];
  stations: KitchenPart[];
};

export type KitchenProgress = { orderId: string; stations: KitchenPart[] };

/** A ticket that left a station's screen before the station was done with it, in the last 10 minutes (DAN-211, text 37). */
export type KitchenGone = { orderId: string; number: number; stationId: string; why: "cancelled" | "nothing_left"; at: string };

/** A station as the form holds it: no id for a new one. */
export type StationDraft = { id?: string; name: string; categories: string[] };

type Cloud = { url: string; token: string };

const STATION = "id name categories";
const KITCHEN = `stations { ${STATION} } delayMinutes on`;
const PART = "stationId name done";
const LINE = "qty number nameEn nameZh options { groupId choiceId groupEn groupZh nameEn nameZh pricePence } addons { id nameEn nameZh kind value amountPence } components { number nameEn nameZh qty } made added " + KEPT_ALLERGENS;
const TICKET = `orderId number stationId since source fulfilment table notes changed dishesChanged noteChanged tableChanged ageCheck lines { ${LINE} } stations { ${PART} }`;

export async function getKitchen(cloud: Cloud): Promise<Kitchen> {
  return (await graphql<{ kitchen: Kitchen }>(cloud.url, `query { kitchen { ${KITCHEN} } }`, {}, { token: cloud.token })).kitchen;
}

/** The tickets for the stations this screen shows, oldest first. Dan Pro. */
export async function getKitchenTickets(cloud: Cloud, stations: string[]): Promise<KitchenTicket[]> {
  if (stations.length === 0) return [];
  const data = await graphql<{ kitchenTickets: KitchenTicket[] }>(cloud.url, `query($s: [String!]!) { kitchenTickets(stations: $s) { ${TICKET} } }`, { s: stations }, { token: cloud.token });
  return data.kitchenTickets;
}

/** What left these stations' screens in the last 10 minutes before they were done with it, newest first. Dan Pro. */
export async function getKitchenGone(cloud: Cloud, stations: string[]): Promise<KitchenGone[]> {
  if (stations.length === 0) return [];
  const data = await graphql<{ kitchenGone: KitchenGone[] }>(cloud.url, `query($s: [String!]!) { kitchenGone(stations: $s) { orderId number stationId why at } }`, { s: stations }, { token: cloud.token });
  return data.kitchenGone;
}

/** Which stations are done, for each order in the kitchen. Empty unless the screens are in use. */
export async function getKitchenProgress(cloud: Cloud): Promise<KitchenProgress[]> {
  return (await graphql<{ kitchenProgress: KitchenProgress[] }>(cloud.url, `query { kitchenProgress { orderId stations { ${PART} } } }`, {}, { token: cloud.token })).kitchenProgress;
}

/** Owner only. Adds a station, or changes one by its id. */
export async function saveKitchenStation(cloud: Cloud, draft: StationDraft): Promise<Kitchen> {
  const input = { ...(draft.id ? { id: draft.id } : {}), name: draft.name.trim(), categories: draft.categories };
  const data = await graphql<{ saveKitchenStation: Kitchen }>(cloud.url, `mutation($input: KitchenStationInput!) { saveKitchenStation(input: $input) { ${KITCHEN} } }`, { input }, { token: cloud.token });
  return data.saveKitchenStation;
}

/** Owner only. */
export async function removeKitchenStation(cloud: Cloud, id: string): Promise<Kitchen> {
  return (await graphql<{ removeKitchenStation: Kitchen }>(cloud.url, `mutation($id: String!) { removeKitchenStation(id: $id) { ${KITCHEN} } }`, { id }, { token: cloud.token })).removeKitchenStation;
}

/** Owner only. 1 to 90 minutes. */
export async function setKitchenDelay(cloud: Cloud, minutes: number): Promise<Kitchen> {
  return (await graphql<{ setKitchenDelay: Kitchen }>(cloud.url, `mutation($m: Int!) { setKitchenDelay(minutes: $m) { ${KITCHEN} } }`, { m: minutes }, { token: cloud.token })).setKitchenDelay;
}

/** The station's part of the order is done. The cloud moves the order to Ready once every station is. */
export async function kitchenDone(cloud: Cloud, orderId: string, stationId: string): Promise<void> {
  await graphql<{ kitchenDone: { id: string } }>(cloud.url, `mutation($o: String!, $s: String!) { kitchenDone(orderId: $o, stationId: $s) { id } }`, { o: orderId, s: stationId }, { token: cloud.token });
}

/** Brings back the station's last Done, within 10 minutes. Answers the order's number. */
export async function kitchenRecall(cloud: Cloud, stationId: string): Promise<number> {
  const data = await graphql<{ kitchenRecall: { number: number } }>(cloud.url, `mutation($s: String!) { kitchenRecall(stationId: $s) { number } }`, { s: stationId }, { token: cloud.token });
  return data.kitchenRecall.number;
}

// ------------------------------------------------------------------ on the screen

/** Whole minutes the ticket has waited since it reached the kitchen. */
export function minutesWaiting(ticket: Pick<KitchenTicket, "since">, now: number): number {
  const since = Date.parse(ticket.since);
  if (Number.isNaN(since)) return 0;
  return Math.max(0, Math.floor((now - since) / 60_000));
}

/** Waited longer than the owner's delay: the screen shows it in red. */
export function isLate(ticket: Pick<KitchenTicket, "since">, delayMinutes: number, now: number): boolean {
  const since = Date.parse(ticket.since);
  if (Number.isNaN(since)) return false;
  return now - since > delayMinutes * 60_000;
}

/** The stations this screen picked that the shop still has, in the owner's order. */
export function pickedStations(picked: readonly string[], stations: readonly KitchenStation[]): KitchenStation[] {
  return stations.filter((station) => picked.includes(station.id));
}

export const ticketKey = (ticket: Pick<KitchenTicket, "orderId" | "stationId">) => `${ticket.orderId}:${ticket.stationId}`;

/** Tickets not on the screen before: each chimes once. */
export function newTickets(known: ReadonlySet<string>, tickets: readonly KitchenTicket[]): KitchenTicket[] {
  return tickets.filter((ticket) => !known.has(ticketKey(ticket)));
}

/** The other stations on the order, for the line under a ticket: who still has work on it. */
export function otherStations(ticket: KitchenTicket): KitchenPart[] {
  return ticket.stations.filter((part) => part.stationId !== ticket.stationId);
}

export const goneKey = (gone: Pick<KitchenGone, "orderId" | "stationId" | "at">) => `${gone.orderId}:${gone.stationId}:${gone.at}`;

/** This station has made the whole line already: it gets a tick (DAN-211, text 37). */
export function lineMade(line: Pick<KitchenLine, "qty" | "made">): boolean {
  return line.made > 0 && line.made >= line.qty;
}

/**
 * The categories that nobody takes (DAN-211, text 37): they hold dishes, and
 * no station makes them (or no printer prints them). None when a taker has
 * whole orders, and none when there are no takers at all. A category of set
 * meals only is not named: a set meal goes dish by dish, each to whoever
 * takes the dish's own category. A draft is on no order.
 */
export function untaken(takers: readonly { categories: readonly string[] }[], categories: readonly Category[], items: readonly Pick<MenuItem, "categoryId" | "kind" | "draft">[]): Category[] {
  if (takers.length === 0 || takers.some((taker) => taker.categories.length === 0)) return [];
  const taken = new Set(takers.flatMap((taker) => taker.categories));
  const holds = new Set(items.filter((item) => item.kind !== "set" && !item.draft).map((item) => item.categoryId));
  return categories.filter((category) => holds.has(category.id) && !taken.has(category.id));
}

/** What is wrong with a station before it is saved, if anything. */
export function stationProblem(draft: StationDraft, wholeOrders: boolean, stations: readonly KitchenStation[]): CopyKey | null {
  const name = draft.name.trim();
  if (!name || [...name].length > MAX_STATION_NAME) return "kitchenStationNameNeeded";
  const taken = stations.some((station) => station.id !== draft.id && station.name.trim().toLowerCase() === name.toLowerCase());
  if (taken) return "errStationNameTaken";
  if (!wholeOrders && draft.categories.length === 0) return "kitchenChooseCategory";
  if (!draft.id && stations.length >= MAX_STATIONS) return "kitchenStationsFull";
  return null;
}

/** The delay's choices in Settings: the usual ones, and the shop's own if it is another. */
export function delayChoices(current: number): number[] {
  const usual = [5, 10, 15, 20, 25, 30, 40, 45, 60, 75, 90];
  return usual.includes(current) || current < 1 || current > MAX_DELAY ? usual : [...usual, current].sort((a, b) => a - b);
}

// ------------------------------------------------------------------ the live channel

type Listener = () => void;
const listeners = new Set<Listener>();

/** The kitchen's settings may have changed (the live channel's `settings`): every kitchen screen loads again. */
export function tellKitchen() {
  for (const listener of [...listeners]) listener();
}

export function onKitchen(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
