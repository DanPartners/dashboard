import { aiFieldMissing, aiMockOn } from "./ai-mode";
import { DanError } from "./errors";
import { parsePoundsToPence } from "./format";
import { AI_IMPORT_LIMIT_MS, graphql, SLOW_LIMIT_MS } from "./graphql-client";
import { normalizeServerUrl } from "./url";

/**
 * Menu imports (DAN-140, DAN-144): a menu read into a draft, matched against
 * the shop's menu, reviewed, then merged in by the owner, with Undo for the
 * latest. The contract is the cloud's `docs/ai-assistant.md`, Menu import.
 *
 * A CSV file, the review, publish and Undo work on every plan. Reading a
 * photo, PDF, page link or pasted text with AI is Dan Pro, with the owner's
 * own key (RK, 7 Dec 2026). Dishes on the menu that the import does not
 * mention stay; the owner may tick any to hide (kept, never deleted).
 */

/** A size or an extra on an imported line. Null price: not printed. */
export type ImportChoice = { nameEn: string; nameZh: string; pricePence: number | null };

/** A dish in a set meal, by its printed number. */
export type ImportPart = { number: number; qty: number };

/** What publishing would change on a dish (or did change). */
export type ImportChange = { field: string; before: string; after: string };

/** `new`: added on publish. `changed`: a dish on the menu changes. `same`: nothing changes. */
export type MatchState = "new" | "changed" | "same";

/** A new line stands on the number of a dish on the menu (DAN-211, text 40): that dish, and the set meals it is in. */
export type NumberTaken = { itemId: string; number: number; nameEn: string; nameZh: string; sets: { number: number; nameEn: string; nameZh: string }[] };

/** A line read off a menu, still a draft until the owner publishes it. */
export type ImportRow = {
  id: string;
  categoryEn: string;
  categoryZh: string;
  number: number | null;
  nameEn: string;
  nameZh: string;
  description: string;
  /** Null when the menu had no price. Dan never guesses one. With sizes, the first size's price. */
  pricePence: number | null;
  /** The price, or a size's price, is missing: publishing is refused until it is filled in. */
  priceMissing: boolean;
  /** How sure the AI was, 0 to 1. Null when it did not say (a CSV line). */
  confidence: number | null;
  sizes: ImportChoice[];
  extras: ImportChoice[];
  /** For a set meal: the dishes in it. */
  includes: ImportPart[];
  /** Allergens printed on the menu, as the cloud names them (`gluten`, `soya`). Empty leaves a dish's own alone. */
  allergens: string[];
  /** The file, or the owner in the draft, says the dish has none of the 14 allergens (DAN-211, text 55). With no allergens and this false, the line is not filled in. */
  noAllergens?: boolean;
  matchState: MatchState;
  matchNumber: number | null;
  matchNameEn: string | null;
  changes: ImportChange[];
  /** The owner left this line out: it is neither checked nor published (DAN-211, text 40). */
  leaveOut: boolean;
  /** The owner said that this new dish replaces the one that has its number. */
  replace: boolean;
  /** Set while a new line stands on a number in use. */
  numberTaken: NumberTaken | null;
};

/** A dish on the menu that the import does not mention. It stays unless ticked to hide. */
export type ImportLeftover = { itemId: string; number: number; nameEn: string; nameZh: string; hide: boolean };

export type ImportUndo = {
  available: boolean;
  /** Why Undo cannot run, in the cloud's words. */
  reason: string | null;
  /** Dishes changed by hand since the publish: Undo puts them back too. */
  editedSince: string[];
};

export type MenuImport = {
  id: string;
  createdAt: string;
  sourceName: string;
  /** `draft`, `published`, `undone` or `discarded` (`publishing` and `undoing` for a moment). */
  status: string;
  /** `import` (read with AI here), `csv`, `chat`, `mcp` or `dan`. */
  origin: string;
  publishedAt: string | null;
  items: ImportRow[];
  notInImport: ImportLeftover[];
  /** Set once published. */
  undo: ImportUndo | null;
};

/** A fix the owner makes to one line before publishing. Prices are pence. */
export type ImportPatch = {
  number?: number;
  nameEn?: string;
  nameZh?: string;
  pricePence?: number;
  sizes?: ImportChoice[];
  extras?: ImportChoice[];
  leaveOut?: boolean;
  replace?: boolean;
  noAllergens?: boolean;
};

/** One file for the AI to read: base64 without the `data:` prefix. */
export type ImportFile = { filename: string; mediaType: string; data: string };

/** What the AI reads: files (sent first, by their ids, or inside the call), a page link, or pasted text. */
export type AiImportInput = { attachments?: ImportFile[]; fileIds?: string[]; link?: string; text?: string; sourceName?: string };

/** The largest photo, PDF or text file the cloud takes. */
export const MAX_FILE_BYTES = 3_500_000;

/** The largest CSV file the cloud takes. */
export const MAX_CSV_BYTES = 1_000_000;

const CHOICE = "nameEn nameZh pricePence";
export const IMPORT_FIELDS = `id createdAt sourceName status origin publishedAt
  items { id categoryEn categoryZh number nameEn nameZh description pricePence priceMissing confidence
    sizes { ${CHOICE} } extras { ${CHOICE} } includes { number qty } allergens noAllergens
    matchState matchNumber matchNameEn changes { field before after }
    leaveOut replace numberTaken { itemId number nameEn nameZh sets { number nameEn nameZh } } }
  notInImport { itemId number nameEn nameZh hide }
  undo { available reason editedSince }`;
const IMPORTS_QUERY = `query MenuImports { menuImports { ${IMPORT_FIELDS} } }`;
const UPDATE_ROW = `mutation UpdateImportRow($importId: ID!, $itemId: ID!, $patch: MenuImportItemPatch!) {
  updateMenuImportItem(importId: $importId, itemId: $itemId, patch: $patch) { ${IMPORT_FIELDS} }
}`;
const SET_HIDDEN = `mutation SetImportHidden($id: ID!, $itemIds: [ID!]!) {
  setMenuImportHidden(id: $id, itemIds: $itemIds) { ${IMPORT_FIELDS} }
}`;
const IMPORT_AI = `mutation ImportMenu($input: MenuImportInput!) { importMenu(input: $input) { ${IMPORT_FIELDS} } }`;
const IMPORT_CSV = `mutation ImportMenuCsv($csv: String, $fileId: ID, $sourceName: String) {
  importMenuCsv(csv: $csv, fileId: $fileId, sourceName: $sourceName) { ${IMPORT_FIELDS} }
}`;
const PUBLISH = `mutation PublishImport($id: ID!) { publishMenuImport(id: $id) { ${IMPORT_FIELDS} } }`;
const DISCARD = "mutation DiscardImport($id: ID!) { discardMenuImport(id: $id) }";
const UNDO = `mutation UndoImport($id: ID!) { undoMenuImport(id: $id) { ${IMPORT_FIELDS} } }`;

/** The lines the stand-in reads off a menu, so the review can be seen without a model. */
export const SAMPLE_IMPORT: ImportRow[] = [
  sampleRow({
    id: "row-wings",
    categoryEn: "Starters",
    categoryZh: "小食",
    number: 12,
    nameEn: "Salt and pepper chicken wings",
    nameZh: "椒鹽雞翼",
    pricePence: 780,
    confidence: 0.91,
  }),
  sampleRow({
    id: "row-noodles",
    categoryEn: "Noodles",
    categoryZh: "麵",
    number: 31,
    nameEn: "House special noodles",
    nameZh: "招牌麵",
    pricePence: null,
    confidence: 0.42,
  }),
];

function sampleRow(row: Pick<ImportRow, "id" | "categoryEn" | "categoryZh" | "number" | "nameEn" | "nameZh" | "pricePence" | "confidence">): ImportRow {
  return {
    description: "",
    priceMissing: row.pricePence == null,
    sizes: [],
    extras: [],
    includes: [],
    allergens: [],
    matchState: "new",
    matchNumber: null,
    matchNameEn: null,
    changes: [],
    leaveOut: false,
    replace: false,
    numberTaken: null,
    ...row,
  };
}

const text = (value: unknown) => (typeof value === "string" ? value : "");
const whole = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

function choicesOf(raw: unknown): ImportChoice[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const choice = entry as Record<string, unknown>;
    const nameEn = text(choice.nameEn);
    const nameZh = text(choice.nameZh);
    if (!nameEn && !nameZh) return [];
    return [{ nameEn, nameZh, pricePence: whole(choice.pricePence) }];
  });
}

function takenOf(raw: unknown): NumberTaken | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const number = whole(value.number);
  if (number == null) return null;
  const sets = Array.isArray(value.sets)
    ? value.sets.flatMap((entry) => {
        const set = (entry ?? {}) as Record<string, unknown>;
        const of = whole(set.number);
        return of == null ? [] : [{ number: of, nameEn: text(set.nameEn), nameZh: text(set.nameZh) }];
      })
    : [];
  return { itemId: text(value.itemId), number, nameEn: text(value.nameEn), nameZh: text(value.nameZh), sets };
}

function rowOf(raw: unknown): ImportRow | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.nameEn !== "string") return null;
  const pricePence = whole(row.pricePence);
  const sizes = choicesOf(row.sizes);
  const includes = Array.isArray(row.includes)
    ? row.includes.flatMap((entry) => {
        const part = (entry ?? {}) as Record<string, unknown>;
        const number = whole(part.number);
        return number == null ? [] : [{ number, qty: whole(part.qty) ?? 1 }];
      })
    : [];
  const state = row.matchState;
  return {
    id: row.id,
    categoryEn: text(row.categoryEn),
    categoryZh: text(row.categoryZh),
    number: whole(row.number),
    nameEn: row.nameEn,
    nameZh: text(row.nameZh),
    description: text(row.description),
    pricePence,
    // An older cloud does not send it: then only the dish's own price counts.
    priceMissing: typeof row.priceMissing === "boolean" ? row.priceMissing : pricePence == null || sizes.some((size) => size.pricePence == null),
    confidence: whole(row.confidence),
    sizes,
    extras: choicesOf(row.extras),
    includes,
    allergens: Array.isArray(row.allergens) ? row.allergens.filter((name): name is string => typeof name === "string").map((name) => name.toLowerCase()) : [],
    noAllergens: row.noAllergens === true,
    matchState: state === "changed" || state === "same" ? state : "new",
    matchNumber: whole(row.matchNumber),
    matchNameEn: typeof row.matchNameEn === "string" ? row.matchNameEn : null,
    changes: Array.isArray(row.changes)
      ? row.changes.flatMap((entry) => {
          const change = (entry ?? {}) as Record<string, unknown>;
          return typeof change.field === "string" ? [{ field: change.field, before: text(change.before), after: text(change.after) }] : [];
        })
      : [],
    leaveOut: row.leaveOut === true,
    replace: row.replace === true,
    numberTaken: takenOf(row.numberTaken),
  };
}

function leftoverOf(raw: unknown): ImportLeftover | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const number = whole(value.number);
  if (typeof value.itemId !== "string" || number == null) return null;
  return { itemId: value.itemId, number, nameEn: text(value.nameEn), nameZh: text(value.nameZh), hide: value.hide === true };
}

function undoOf(raw: unknown): ImportUndo | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  return {
    available: value.available === true,
    reason: typeof value.reason === "string" ? value.reason : null,
    editedSince: Array.isArray(value.editedSince) ? value.editedSince.filter((name): name is string => typeof name === "string") : [],
  };
}

export function readImport(raw: unknown): MenuImport | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.id !== "string") return null;
  const list = <T>(entries: unknown, read: (entry: unknown) => T | null): T[] =>
    Array.isArray(entries)
      ? entries.flatMap((entry) => {
          const found = read(entry);
          return found ? [found] : [];
        })
      : [];
  return {
    id: value.id,
    createdAt: text(value.createdAt),
    sourceName: text(value.sourceName),
    status: typeof value.status === "string" ? value.status : "draft",
    origin: text(value.origin),
    publishedAt: typeof value.publishedAt === "string" ? value.publishedAt : null,
    items: list(value.items, rowOf),
    notInImport: list(value.notInImport, leftoverOf),
    undo: undoOf(value.undo),
  };
}

/** The draft waiting for the owner, and the published import Undo can take back. */
export type ImportsNow = { draft: MenuImport | null; undoable: MenuImport | null; waiting: number };

/**
 * From the cloud's list, newest first: the newest draft, how many more drafts
 * wait behind it (a menu imported page by page, DAN-211, text 85), and the
 * latest published import if Undo can run on it.
 */
export function importsNow(list: MenuImport[]): ImportsNow {
  const drafts = list.filter((entry) => entry.status === "draft");
  const latest = list.find((entry) => entry.status === "published");
  return { draft: drafts[0] ?? null, undoable: latest?.undo?.available ? latest : null, waiting: Math.max(0, drafts.length - 1) };
}

/** How many lines publishing adds and changes, and how many dishes it hides. */
export function importCounts(draft: MenuImport, out: (row: ImportRow) => boolean = (row) => row.leaveOut): { added: number; changed: number; same: number; hidden: number; out: number } {
  const kept = draft.items.filter((row) => !out(row));
  return {
    added: kept.filter((row) => row.matchState === "new").length,
    changed: kept.filter((row) => row.matchState === "changed").length,
    same: kept.filter((row) => row.matchState === "same").length,
    hidden: draft.notInImport.filter((left) => left.hide).length,
    out: draft.items.length - kept.length,
  };
}

/** The cloud refuses a publish while this is true: a price, or the price of a size or an extra, is blank. A line left out needs none. */
export function rowNeedsPrice(row: Pick<ImportRow, "pricePence" | "sizes"> & Partial<Pick<ImportRow, "extras" | "leaveOut">>): boolean {
  if (row.leaveOut) return false;
  return row.pricePence == null || row.sizes.some((size) => size.pricePence == null) || (row.extras ?? []).some((extra) => extra.pricePence == null);
}

// ---------------------------------------------------------------- the owner's edits

/** A line as the owner is editing it: what is typed, prices in pounds. */
export type ImportEdit = { number: string; nameEn: string; nameZh: string; price: string; sizes: string[]; extras: string[]; leaveOut: boolean; replace: boolean; none?: boolean };

const money = (pence: number | null) => (pence == null ? "" : (pence / 100).toFixed(2));

export function editOf(row: ImportRow): ImportEdit {
  return {
    number: row.number == null ? "" : String(row.number),
    nameEn: row.nameEn,
    nameZh: row.nameZh,
    price: money(row.pricePence),
    sizes: row.sizes.map((size) => money(size.pricePence)),
    extras: row.extras.map((extra) => money(extra.pricePence)),
    leaveOut: row.leaveOut,
    replace: row.replace,
    none: row.noAllergens === true,
  };
}

/** Digits typed with a Chinese keyboard (６.80) are digits (DAN-211, text 40). */
export function plainDigits(value: string): string {
  return value.replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0)).replace(/[．。]/g, ".");
}

const typedPence = (value: string) => (value.trim() ? parsePoundsToPence(plainDigits(value)) : null);

/** The number typed on a line: null when it is not a whole number. */
function typedNumber(value: string): number | null {
  const typed = plainDigits(value).trim();
  return /^\d+$/.test(typed) ? Number.parseInt(typed, 10) : null;
}

/** What the owner changed on one line, or null when nothing changed. Prices are pence. */
export function patchOf(row: ImportRow, edit: ImportEdit): ImportPatch | null {
  const patch: ImportPatch = {};
  if (edit.leaveOut !== row.leaveOut) patch.leaveOut = edit.leaveOut;
  // A line left out is not checked, so what was typed on it is not sent either.
  if (edit.leaveOut) return Object.keys(patch).length ? patch : null;
  const number = typedNumber(edit.number);
  if (number != null && number >= 1 && number <= 999 && number !== row.number) patch.number = number;
  const nameEn = edit.nameEn.trim();
  const nameZh = edit.nameZh.trim();
  if (nameEn && nameEn !== row.nameEn) patch.nameEn = nameEn;
  if (nameZh && nameZh !== row.nameZh) patch.nameZh = nameZh;
  // "None of the 14" is the owner's to say, only of a line that lists no allergen.
  if (edit.none !== undefined && row.allergens.length === 0 && edit.none !== (row.noAllergens === true)) patch.noAllergens = edit.none;
  if (row.sizes.length > 0) {
    const sizes: ImportChoice[] = row.sizes.map((size, index) => ({ ...size, pricePence: typedPence(edit.sizes[index] ?? "") ?? size.pricePence }));
    if (sizes.some((size, index) => size.pricePence !== row.sizes[index]?.pricePence)) patch.sizes = sizes;
  } else {
    const pence = typedPence(edit.price);
    if (pence != null && pence !== row.pricePence) patch.pricePence = pence;
  }
  if (row.extras.length > 0) {
    const extras: ImportChoice[] = row.extras.map((extra, index) => ({ ...extra, pricePence: typedPence(edit.extras[index] ?? "") ?? extra.pricePence }));
    if (extras.some((extra, index) => extra.pricePence !== row.extras[index]?.pricePence)) patch.extras = extras;
  }
  // The cloud forgets it when the number changes: said again with the new number.
  if (edit.replace && (!row.replace || patch.number != null)) patch.replace = true;
  if (!edit.replace && row.replace) patch.replace = false;
  return Object.keys(patch).length ? patch : null;
}

/**
 * The boxes of a line as they stand once one is left (DAN-211, text 25): an
 * emptied price is not saved, as the cloud keeps the old one when none is
 * sent, so the last saved price goes back into its box. The page then always
 * shows the price that will be published.
 */
export function pricesBack(row: ImportRow, edit: ImportEdit): ImportEdit {
  const saved = editOf(row);
  return {
    ...edit,
    price: edit.price.trim() ? edit.price : saved.price,
    sizes: edit.sizes.map((size, index) => (size.trim() ? size : (saved.sizes[index] ?? ""))),
    extras: edit.extras.map((extra, index) => (extra.trim() ? extra : (saved.extras[index] ?? ""))),
  };
}

/** The first extra of a line that still has no price, as typed on screen. */
export function blankExtra(row: ImportRow, edit: ImportEdit): ImportChoice | null {
  if (edit.leaveOut) return null;
  return row.extras.find((extra, index) => (typedPence(edit.extras[index] ?? "") ?? extra.pricePence) == null) ?? null;
}

/** A line still needs a price, as typed on screen: publishing is refused until it has one. A line left out needs none. */
export function blankPrice(row: ImportRow, edit: ImportEdit): boolean {
  if (edit.leaveOut) return false;
  if (blankExtra(row, edit)) return true;
  if (row.sizes.length > 0) return row.sizes.some((size, index) => (typedPence(edit.sizes[index] ?? "") ?? size.pricePence) == null);
  return typedPence(edit.price) == null;
}

/** The cloud's limits for a name: letters of an English one, characters of a Chinese one. */
export const MAX_NAME_EN = 120;
export const MAX_NAME_ZH = 60;

/** What is wrong with one line of a draft, found before anything is sent (DAN-211, text 40). `row` is the line's id. */
export type DraftProblem =
  | { kind: "number_twice"; row: string; other: string; number: number }
  | { kind: "number_range"; row: string }
  | { kind: "no_name"; row: string; number: string }
  | { kind: "name_en_long"; row: string }
  | { kind: "name_zh_long"; row: string }
  | { kind: "price"; row: string }
  | { kind: "extra_price"; row: string; extra: ImportChoice };

/** Every line as typed, checked as the cloud would check it, in the order of the draft. Lines left out are not looked at. */
export function checkDraft(rows: ImportRow[], editFor: (row: ImportRow) => ImportEdit): DraftProblem[] {
  const problems: DraftProblem[] = [];
  const byNumber = new Map<number, string>();
  for (const row of rows) {
    const edit = editFor(row);
    if (edit.leaveOut) continue;
    const number = typedNumber(edit.number);
    const nameEn = edit.nameEn.trim();
    const nameZh = edit.nameZh.trim();
    if (!nameEn && !nameZh) problems.push({ kind: "no_name", row: row.id, number: plainDigits(edit.number).trim() });
    if (number == null || number < 1 || number > 999) problems.push({ kind: "number_range", row: row.id });
    else if (byNumber.has(number)) problems.push({ kind: "number_twice", row: row.id, other: byNumber.get(number) ?? "", number });
    else byNumber.set(number, row.id);
    if ([...nameEn].length > MAX_NAME_EN) problems.push({ kind: "name_en_long", row: row.id });
    if ([...nameZh].length > MAX_NAME_ZH) problems.push({ kind: "name_zh_long", row: row.id });
    const extra = blankExtra(row, edit);
    const own = row.sizes.length > 0 ? row.sizes.some((size, index) => (typedPence(edit.sizes[index] ?? "") ?? size.pricePence) == null) : typedPence(edit.price) == null;
    if (own) problems.push({ kind: "price", row: row.id });
    else if (extra) problems.push({ kind: "extra_price", row: row.id, extra });
  }
  return problems;
}

// ---------------------------------------------------------------- a file on its way

/** What the cloud calls a CSV, whatever the computer names it: Windows with Excel says `application/vnd.ms-excel`. */
export const CSV_TYPE = "text/csv";

/** A file sent a moment ago keeps its id for the cloud's hour, so "Try again" sends nothing twice (DAN-211, text 40). */
const sent = new WeakMap<Blob, string>();

/** After these the cloud has let the file go: it must be chosen and sent again. */
const FILE_GONE = ["bad_csv", "import_unread", "import_too_long", "file_gone"];

/** Forgets the ids of files the cloud no longer has. */
export function forgetSent(files: Blob[], error: unknown): void {
  if (error instanceof DanError && FILE_GONE.includes(error.code)) files.forEach((file) => sent.delete(file));
}

/**
 * Sends one file of a menu by the cloud's route for them, `POST /menu-files`,
 * and gives its id (DAN-211, text 40): `/graphql` takes 64 KB, this takes a
 * photo of 3.5 MB. The bytes go as they are, so a CSV in Big5 arrives as Big5.
 */
export async function sendMenuFile(base: string, token: string, file: Blob, mediaType: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const known = sent.get(file);
  if (known) return known;
  let response: Response;
  try {
    response = await fetchImpl(`${normalizeServerUrl(base)}/menu-files`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": mediaType, authorization: `Bearer ${token}` },
      body: file,
      cache: "no-store",
    });
  } catch {
    throw new DanError("unreachable", "The Dan cloud could not be reached. Check the internet connection.");
  }
  let body: Record<string, unknown> | null = null;
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }
  if (response.ok && typeof body?.id === "string") {
    sent.set(file, body.id);
    return body.id;
  }
  // The cloud's gateway refuses in another shape than the shop's own API: both are read.
  const refusal = ((body?.error as Record<string, unknown> | undefined) ?? body ?? {}) as Record<string, unknown>;
  if (typeof refusal.code === "string") throw new DanError(refusal.code, typeof refusal.message === "string" ? refusal.message : "The server could not do that.");
  if (response.status === 413) throw new DanError("file_too_large", "That file is too large.");
  throw new DanError("bad_response", "The server answered in a way Dan could not read.");
}

// ---------------------------------------------------------------- the stand-in

let held: MenuImport[] = [];

/** For unit tests, so one case does not leave imports for the next. */
export function resetMenuImportForTests(): void {
  held = [];
}

function copy(entry: MenuImport): MenuImport {
  return structuredClone(entry);
}

/** The stand-in saves a draft, newest first, as the cloud would. */
export function holdMockImport(rows: ImportRow[], sourceName: string, origin: string): MenuImport {
  const entry: MenuImport = {
    id: `import-${held.length + 1}`,
    createdAt: new Date().toISOString(),
    sourceName,
    status: "draft",
    origin,
    publishedAt: null,
    items: rows.map((row) => ({ ...row })),
    notInImport: [],
    undo: null,
  };
  held.unshift(entry);
  return copy(entry);
}

function heldImport(id: string): MenuImport {
  const found = held.find((entry) => entry.id === id);
  if (!found) throw new DanError("not_found", "That menu import is not here.");
  return found;
}

function heldDraft(id: string): MenuImport {
  const found = heldImport(id);
  if (found.status !== "draft") throw new DanError("import_closed", "That import is no longer a draft.");
  return found;
}

/** A plain CSV with the menu's columns, read well enough for the stand-in: no quoted commas. */
function mockCsvRows(csv: string): ImportRow[] {
  const [head = "", ...lines] = csv.replace(/^﻿/, "").split(/\r?\n/);
  const names = head.split(",").map((name) => name.trim().toLowerCase());
  const at = (cells: string[], name: string) => cells[names.indexOf(name)]?.trim() ?? "";
  const rows = lines
    .filter((line) => line.trim())
    .map((line, index) => {
      const cells = line.split(",");
      const price = Number.parseFloat(at(cells, "price"));
      return sampleRow({
        id: `row-${index + 1}`,
        categoryEn: at(cells, "category_en") || "Menu",
        categoryZh: at(cells, "category_zh"),
        number: Number.parseInt(at(cells, "number"), 10) || null,
        nameEn: at(cells, "name_en"),
        nameZh: at(cells, "name_zh"),
        pricePence: Number.isFinite(price) ? Math.round(price * 100) : null,
        confidence: null,
      });
    });
  if (!names.includes("name_en") || rows.length === 0) {
    throw new DanError("bad_csv", "Fix the file and try again: it needs the menu’s columns and at least one item.");
  }
  return rows;
}

// ---------------------------------------------------------------- the cloud

/** The newest 20 imports. `unsupported` when the cloud has no imports yet. */
export async function loadImports(base: string, token: string, fetchImpl: typeof fetch = fetch): Promise<MenuImport[] | "unsupported"> {
  if (aiMockOn()) return held.map(copy);
  try {
    const data = await graphql<{ menuImports: unknown }>(base, IMPORTS_QUERY, {}, { token, fetchImpl });
    const list = Array.isArray(data.menuImports) ? data.menuImports : [];
    return list.flatMap((entry) => {
      const found = readImport(entry);
      return found ? [found] : [];
    });
  } catch (error) {
    if (aiFieldMissing(error)) return "unsupported";
    throw error;
  }
}

/** The newest draft still waiting for the owner, or null. `unsupported` when the cloud has no imports. */
export async function loadDraftImport(base: string, token: string, fetchImpl: typeof fetch = fetch): Promise<MenuImport | null | "unsupported"> {
  const list = await loadImports(base, token, fetchImpl);
  return list === "unsupported" ? list : importsNow(list).draft;
}

function readOrFail(raw: unknown): MenuImport {
  const read = readImport(raw);
  if (!read) throw new DanError("bad_response", "The Dan cloud sent an import it could not read.");
  return read;
}

/** Dan Pro: the owner's AI reads files, a page link or pasted text into a draft. */
export async function importWithAi(base: string, token: string, input: AiImportInput, fetchImpl: typeof fetch = fetch): Promise<MenuImport> {
  if (aiMockOn()) {
    const name = input.sourceName || input.link || input.attachments?.[0]?.filename || "Menu text";
    return holdMockImport(SAMPLE_IMPORT, name, "import");
  }
  const variables = {
    input: {
      attachments: input.attachments ?? [],
      ...(input.fileIds?.length ? { fileIds: input.fileIds } : {}),
      ...(input.link ? { link: input.link } : {}),
      ...(input.text ? { text: input.text } : {}),
      ...(input.sourceName ? { sourceName: input.sourceName } : {}),
    },
  };
  const data = await graphql<{ importMenu: unknown }>(base, IMPORT_AI, variables, { token, fetchImpl, limitMs: AI_IMPORT_LIMIT_MS });
  return readOrFail(data.importMenu);
}

/** Every plan: a CSV file with the menu's columns becomes a draft. No AI. */
export async function importCsv(base: string, token: string, csv: string, sourceName: string, fetchImpl: typeof fetch = fetch): Promise<MenuImport> {
  if (aiMockOn()) return holdMockImport(mockCsvRows(csv), sourceName || "CSV file", "csv");
  const data = await graphql<{ importMenuCsv: unknown }>(base, IMPORT_CSV, { csv, sourceName }, { token, fetchImpl });
  return readOrFail(data.importMenuCsv);
}

/** The same, from a file sent first by `sendMenuFile`: up to 1 MB, in whatever way Excel saved it (DAN-211, text 40). */
export async function importCsvFile(base: string, token: string, fileId: string, sourceName: string, fetchImpl: typeof fetch = fetch): Promise<MenuImport> {
  const data = await graphql<{ importMenuCsv: unknown }>(base, IMPORT_CSV, { fileId, sourceName }, { token, fetchImpl });
  return readOrFail(data.importMenuCsv);
}

export async function updateImportRow(
  base: string,
  token: string,
  importId: string,
  itemId: string,
  patch: ImportPatch,
  fetchImpl: typeof fetch = fetch,
): Promise<MenuImport> {
  if (aiMockOn()) {
    const draft = heldDraft(importId);
    draft.items = draft.items.map((row) => {
      if (row.id !== itemId) return row;
      const next = { ...row, ...patch };
      return { ...next, priceMissing: rowNeedsPrice(next) };
    });
    return copy(draft);
  }
  const data = await graphql<{ updateMenuImportItem: unknown }>(base, UPDATE_ROW, { importId, itemId, patch }, { token, fetchImpl });
  return readOrFail(data.updateMenuImportItem);
}

/** Which dishes not in the import to hide when it is published. The whole list each time. */
export async function setImportHidden(base: string, token: string, id: string, itemIds: string[], fetchImpl: typeof fetch = fetch): Promise<MenuImport> {
  if (aiMockOn()) {
    const draft = heldDraft(id);
    draft.notInImport = draft.notInImport.map((left) => ({ ...left, hide: itemIds.includes(left.itemId) }));
    return copy(draft);
  }
  const data = await graphql<{ setMenuImportHidden: unknown }>(base, SET_HIDDEN, { id, itemIds }, { token, fetchImpl });
  return readOrFail(data.setMenuImportHidden);
}

/** Merges a draft into the menu. The cloud refuses a blank price (`price_missing`), a number on two dishes (`duplicate_number`) and a set naming a missing dish (`bad_item`). */
export async function publishImport(base: string, token: string, id: string, fetchImpl: typeof fetch = fetch): Promise<MenuImport> {
  if (aiMockOn()) {
    const draft = heldDraft(id);
    if (draft.items.some(rowNeedsPrice)) {
      throw new DanError("price_missing", "Fill in every price before publishing. Dan does not guess a price.");
    }
    draft.items = draft.items.filter((row) => !row.leaveOut);
    draft.status = "published";
    draft.publishedAt = new Date().toISOString();
    draft.undo = { available: true, reason: null, editedSince: [] };
    held.forEach((entry) => {
      if (entry !== draft && entry.undo) entry.undo = { ...entry.undo, available: false };
    });
    return copy(draft);
  }
  const data = await graphql<{ publishMenuImport: unknown }>(base, PUBLISH, { id }, { token, fetchImpl, limitMs: SLOW_LIMIT_MS });
  return readOrFail(data.publishMenuImport);
}

export async function discardImport(base: string, token: string, id: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  if (aiMockOn()) {
    heldDraft(id).status = "discarded";
    return;
  }
  await graphql(base, DISCARD, { id }, { token, fetchImpl });
}

/** Takes back the latest published import, once. */
export async function undoImport(base: string, token: string, id: string, fetchImpl: typeof fetch = fetch): Promise<MenuImport> {
  if (aiMockOn()) {
    const entry = heldImport(id);
    if (entry.status !== "published" || !entry.undo?.available) throw new DanError("import_closed", "That import is no longer a draft.");
    entry.status = "undone";
    entry.undo = null;
    return copy(entry);
  }
  const data = await graphql<{ undoMenuImport: unknown }>(base, UNDO, { id }, { token, fetchImpl });
  return readOrFail(data.undoMenuImport);
}

/** Anyone showing the import review hears when a new draft was saved (by the chat or the Import button). */
const listeners = new Set<() => void>();

export function subscribeImports(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function noteImportsChanged(): void {
  listeners.forEach((listener) => listener());
}

/** For unit tests. */
export function clearImportListeners(): void {
  listeners.clear();
  readers.clear();
  reading = IDLE;
}

// ---------------------------------------------------------------- a reading under way

/** What was put into the Import a menu window, kept while Dan reads it. */
export type ReadingInput = { source: string; link: string; text: string; files: File[]; csv: File | null };

/**
 * The reading of a menu and how it ended (DAN-211, text 85). Kept here and
 * not in the window: Back or Escape puts the window away while Dan reads, and
 * another page of the dashboard takes it off the page altogether. The window
 * and the Menu page both read this, so the button brings the same reading
 * back and a failure is told on the page.
 */
export type Reading = { state: "idle" | "reading" | "failed"; error?: unknown; input?: ReadingInput };

const IDLE: Reading = { state: "idle" };
let reading: Reading = IDLE;
const readers = new Set<() => void>();

function setReading(next: Reading): void {
  reading = next;
  readers.forEach((reader) => reader());
}

export function readingNow(): Reading {
  return reading;
}

export function idleReading(): Reading {
  return IDLE;
}

export function subscribeReading(reader: () => void): () => void {
  readers.add(reader);
  return () => readers.delete(reader);
}

/** Forgets a reading that failed, once the owner has read why. Not one under way. */
export function clearReading(): void {
  if (reading.state === "failed") setReading(IDLE);
}

/** Runs one reading. True when a draft was saved: then everyone showing drafts hears of it. One at a time. */
export async function startReading(input: ReadingInput, run: () => Promise<unknown>): Promise<boolean> {
  if (reading.state === "reading") return false;
  setReading({ state: "reading", input });
  try {
    await run();
    setReading(IDLE);
    noteImportsChanged();
    return true;
  } catch (error) {
    setReading({ state: "failed", error, input });
    return false;
  }
}

/** The names of the files a draft was made from, as the cloud keeps them: its first 120 characters. */
export function sourceNames(files: { name: string }[]): string {
  return files.map((file) => file.name).join(", ").slice(0, 120);
}
