import { graphql } from "./graphql-client";
import type { CopyKey } from "./i18n";

/**
 * Kitchen printers that print by themselves (RK, 6 Dec 2026, DAN-129):
 * Star printers with CloudPRNT ask the Dan cloud for tickets, so no device
 * in the shop has to stay open. A ticket prints when the shop accepts an
 * order or makes one here, the same moment as DAN-107's printing on this
 * device; one turned down never prints. Each printer takes the whole order
 * or chosen categories, in both languages, English or Chinese, and can open
 * the cash drawer for an order paid at the shop.
 *
 * Not part of DanClient: the printers are the cloud's, like the shop's web
 * addresses. Setting them up is the owner's; every signed-in device sees how
 * they are doing (`printing`) and can try a ticket again.
 */

export type Paper = "mm58" | "mm80";
export type TicketLanguage = "both" | "english" | "chinese";

export type Printer = {
  id: string;
  name: string;
  paper: Paper;
  /** The categories it prints, by id. Empty: the whole order, with the bill. */
  categories: string[];
  language: TicketLanguage;
  copies: number;
  /** Opens the cash drawer for an order paid at the shop. Off unless switched on. */
  drawer: boolean;
  enabled: boolean;
  /** Its private address, after the cloud's: `shops/<id>/cloudprnt/<key>`. */
  link: string;
};

/** A printer as the form holds it: no id for a new one. */
export type PrinterDraft = Omit<Printer, "id" | "link"> & { id?: string };

export type PrinterState = "not_connected" | "online" | "paper_low" | "paper_out" | "cover_open" | "paper_jam" | "error" | "offline";

export type PrinterStatus = {
  printerId: string;
  name: string;
  enabled: boolean;
  state: PrinterState;
  /** What it last said ("410 Paper Out"); none if it never asked. */
  code: string | null;
  seenAt: string | null;
  /** Tickets not printed yet, still being tried. */
  waiting: number;
  /** Of those, the tickets of orders and tables' bills: no test tickets (DAN-211, text 38). */
  waitingOrders: number;
};

/** A ticket given up: not printed within 30 minutes, or fetched three times without printing. */
export type FailedTicket = {
  id: string;
  printerId: string;
  printerName: string;
  /** None for a test ticket or a table's bill. */
  orderId: string | null;
  orderNumber: number | null;
  /** The table, for a table's bill from the floor plan (DAN-81). */
  table: string | null;
  /** Why, in English and Chinese, from the cloud. */
  reason: string;
  at: string;
};

export type Printing = { printers: PrinterStatus[]; failed: FailedTicket[] };

export const MAX_COPIES = 3;
export const MAX_NAME = 40;
/** The Printers page and the strip check again this often, besides the live channel. */
export const CHECK_EVERY_MS = 30_000;

const PRINTER = "id name paper categories language copies drawer enabled link";
const PRINTING = "printers { printerId name enabled state code seenAt waiting waitingOrders } failed { id printerId printerName orderId orderNumber table reason at }";

export async function getPrinters(cloudUrl: string, token: string): Promise<Printer[]> {
  return (await graphql<{ printers: Printer[] }>(cloudUrl, `query { printers { ${PRINTER} } }`, {}, { token })).printers;
}

export async function getPrinting(cloudUrl: string, token: string): Promise<Printing> {
  return (await graphql<{ printing: Printing }>(cloudUrl, `query { printing { ${PRINTING} } }`, {}, { token })).printing;
}

export async function savePrinter(cloudUrl: string, token: string, draft: PrinterDraft): Promise<Printer> {
  const input = {
    ...(draft.id ? { id: draft.id } : {}),
    name: draft.name.trim(),
    paper: draft.paper,
    categories: draft.categories,
    language: draft.language,
    copies: draft.copies,
    drawer: draft.drawer,
    enabled: draft.enabled,
  };
  const data = await graphql<{ savePrinter: Printer }>(cloudUrl, `mutation($input: PrinterInput!) { savePrinter(input: $input) { ${PRINTER} } }`, { input }, { token });
  return data.savePrinter;
}

export async function removePrinter(cloudUrl: string, token: string, id: string): Promise<void> {
  await graphql<{ removePrinter: boolean }>(cloudUrl, `mutation($id: String!) { removePrinter(id: $id) }`, { id }, { token });
}

/** A new private address: the old one stops working at once. */
export async function newPrinterLink(cloudUrl: string, token: string, id: string): Promise<Printer> {
  return (await graphql<{ newPrinterLink: Printer }>(cloudUrl, `mutation($id: String!) { newPrinterLink(id: $id) { ${PRINTER} } }`, { id }, { token })).newPrinterLink;
}

export async function testPrinter(cloudUrl: string, token: string, id: string): Promise<void> {
  await graphql<{ testPrinter: boolean }>(cloudUrl, `mutation($id: String!) { testPrinter(id: $id) }`, { id }, { token });
}

export async function retryPrintJob(cloudUrl: string, token: string, id: string): Promise<void> {
  await graphql<{ retryPrintJob: boolean }>(cloudUrl, `mutation($id: String!) { retryPrintJob(id: $id) }`, { id }, { token });
}

export async function dismissPrintJob(cloudUrl: string, token: string, id: string): Promise<void> {
  await graphql<{ dismissPrintJob: boolean }>(cloudUrl, `mutation($id: String!) { dismissPrintJob(id: $id) }`, { id }, { token });
}

/**
 * Sends an order to a kitchen printer once more (DAN-211, text 38). The cloud
 * refuses an order still in New or cancelled, a printer that is switched off,
 * and one that takes nothing of the order.
 */
export async function printOrderAgain(cloudUrl: string, token: string, orderId: string, printerId: string): Promise<void> {
  await graphql<{ printOrderAgain: boolean }>(cloudUrl, `mutation($o: String!, $p: String!) { printOrderAgain(orderId: $o, printerId: $p) }`, { o: orderId, p: printerId }, { token });
}

/** The address the owner puts in the printer: the cloud's, then the printer's link. */
export function printerAddress(cloudUrl: string, link: string): string {
  return `${cloudUrl.replace(/\/+$/, "")}/${link.replace(/^\/+/, "")}`;
}

/** A new printer: 80 mm, the whole order in both languages, once, no drawer, on. */
export function blankPrinter(): PrinterDraft {
  return { name: "", paper: "mm80", categories: [], language: "both", copies: 1, drawer: false, enabled: true };
}

export function draftOf(printer: Printer): PrinterDraft {
  const { link: _link, ...draft } = printer;
  void _link;
  return { ...draft, categories: [...printer.categories] };
}

/** What is wrong with a printer before it is saved, if anything. */
export function printerProblem(draft: PrinterDraft, wholeOrder: boolean): CopyKey | null {
  const name = draft.name.trim();
  if (!name || [...name].length > MAX_NAME) return "printerNameNeeded";
  if (!wholeOrder && draft.categories.length === 0) return "printerChooseCategory";
  if (draft.copies < 1 || draft.copies > MAX_COPIES) return "errGeneric";
  return null;
}

export const STATE_WORDS: Record<PrinterState, CopyKey> = {
  not_connected: "printerStateNotConnected",
  online: "printerStateOnline",
  paper_low: "printerStatePaperLow",
  paper_out: "printerStatePaperOut",
  cover_open: "printerStateCoverOpen",
  paper_jam: "printerStatePaperJam",
  error: "printerStateError",
  offline: "printerStateOffline",
};

const NOT_READY: PrinterState[] = ["offline", "paper_out", "cover_open", "paper_jam", "error"];

/** An order's ticket or a table's bill waits for a printer that has never been in touch (DAN-211, text 38). A test alone does not count. */
export function neverConnected(status: PrinterStatus): boolean {
  return status.state === "not_connected" && (status.waitingOrders ?? 0) > 0;
}

/**
 * Printing needs someone: it went quiet, or has no paper, its cover open, a
 * jam or another problem. Also, at once, a printer that an order or a bill
 * waits for and that is not ready: one never connected, and one that does not
 * print orders but was given a table's bill (DAN-211, text 38).
 */
export function printerDown(status: PrinterStatus): boolean {
  if (neverConnected(status)) return true;
  if ((status.waitingOrders ?? 0) > 0 && NOT_READY.includes(status.state)) return true;
  return status.enabled && NOT_READY.includes(status.state);
}

/** What the strip on every device shows: printers that need someone, and tickets given up. */
export function needsSomeone(printing: Printing | null): { down: PrinterStatus[]; failed: FailedTicket[] } {
  if (!printing) return { down: [], failed: [] };
  return { down: printing.printers.filter(printerDown), failed: printing.failed };
}

// ------------------------------------------------------------------ the live channel

type Listener = () => void;
const listeners = new Set<Listener>();

/** Something about printing changed (the live channel's `printing`): every strip and Printers page loads again. */
export function tellPrinting() {
  for (const listener of [...listeners]) listener();
}

export function onPrinting(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
