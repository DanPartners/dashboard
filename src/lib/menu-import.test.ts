import { afterEach, describe, expect, it, vi } from "vitest";
import { DanError } from "./errors";
import {
  blankExtra,
  clearImportListeners,
  clearReading,
  readingNow,
  sourceNames,
  startReading,
  subscribeImports,
  subscribeReading,
  blankPrice,
  checkDraft,
  editOf,
  forgetSent,
  importCsvFile,
  plainDigits,
  sendMenuFile,
  importCounts,
  importCsv,
  importsNow,
  importWithAi,
  patchOf,
  pricesBack,
  readImport,
  resetMenuImportForTests,
  rowNeedsPrice,
  setImportHidden,
  undoImport,
  type ImportRow,
  type MenuImport,
} from "./menu-import";

afterEach(() => {
  resetMenuImportForTests();
  vi.unstubAllGlobals();
});

/** A cloud that answers every GraphQL call with `data`, and keeps what was sent. */
function cloudAnswering(data: unknown) {
  const sent: { query: string; variables: Record<string, unknown> }[] = [];
  const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body ?? "{}")));
    return new Response(JSON.stringify({ data }), { status: 200, headers: { "content-type": "application/json" } });
  });
  return { sent, fetchImpl: fetchImpl as unknown as typeof fetch };
}

const CURRY = {
  id: "row-curry",
  categoryEn: "Chef's specials",
  categoryZh: "廚師推介",
  number: 501,
  nameEn: "Curry",
  nameZh: "咖喱",
  description: "",
  pricePence: 450,
  priceMissing: true,
  confidence: 0.5,
  sizes: [
    { nameEn: "Small", nameZh: "", pricePence: 450 },
    { nameEn: "Large", nameZh: "", pricePence: null },
  ],
  extras: [{ nameEn: "Egg", nameZh: "蛋", pricePence: 100 }],
  includes: [],
  allergens: ["CELERY"],
  matchState: "new",
  matchNumber: null,
  matchNameEn: null,
  changes: [],
};

const RICE = {
  id: "row-rice",
  categoryEn: "Rice",
  categoryZh: "飯",
  number: 81,
  nameEn: "Egg fried rice",
  nameZh: "蛋炒飯",
  description: "",
  pricePence: 420,
  priceMissing: false,
  confidence: null,
  sizes: [],
  extras: [],
  includes: [],
  allergens: [],
  matchState: "changed",
  matchNumber: 81,
  matchNameEn: "Egg fried rice",
  changes: [{ field: "price", before: "£3.90", after: "£4.20" }],
};

const SET = { ...RICE, id: "row-set", number: 301, nameEn: "Squid set", matchState: "same", changes: [], includes: [{ number: 81, qty: 1 }, { number: 300 }] };

function draft(extra: Partial<Record<string, unknown>> = {}): MenuImport {
  const read = readImport({
    id: "import-1",
    createdAt: "2026-12-08T10:00:00Z",
    sourceName: "menu.jpg",
    status: "draft",
    origin: "import",
    items: [CURRY, RICE, SET],
    notInImport: [
      { itemId: "item-5", number: 5, nameEn: "Crispy seaweed", nameZh: "脆紫菜", hide: true },
      { itemId: "item-6", number: 6, nameEn: "Prawn crackers", nameZh: "蝦片", hide: false },
      { number: 7, nameEn: "No id, dropped" },
    ],
    undo: null,
    ...extra,
  });
  if (!read) throw new Error("unread");
  return read;
}

describe("reading an import", () => {
  it("keeps sizes, extras, set contents, allergens and how each line matches the menu", () => {
    const read = draft();
    const [curry, rice, set] = read.items as [ImportRow, ImportRow, ImportRow];
    expect(curry).toMatchObject({ pricePence: 450, priceMissing: true, matchState: "new", allergens: ["celery"] });
    expect(curry.sizes[1]).toEqual({ nameEn: "Large", nameZh: "", pricePence: null });
    expect(curry.extras).toEqual([{ nameEn: "Egg", nameZh: "蛋", pricePence: 100 }]);
    expect(rice.changes).toEqual([{ field: "price", before: "£3.90", after: "£4.20" }]);
    expect(set.includes).toEqual([
      { number: 81, qty: 1 },
      { number: 300, qty: 1 },
    ]);
    expect(read.notInImport.map((left) => left.number)).toEqual([5, 6]);
    expect(read.undo).toBeNull();
    expect(importCounts(read)).toEqual({ out: 0, added: 1, changed: 1, same: 1, hidden: 1 });
  });

  it("reads a line from an older cloud as new, with its own price deciding what is missing", () => {
    const read = readImport({ id: "old", items: [{ id: "row-1", nameEn: "Wings", pricePence: null }] });
    expect(read?.items[0]).toMatchObject({ matchState: "new", priceMissing: true, sizes: [], changes: [] });
    expect(read?.notInImport).toEqual([]);
  });

  it("offers the newest draft, and Undo only for a published import the cloud says can be undone", () => {
    const published = { ...draft({ id: "import-2", status: "published", undo: { available: true, reason: null, editedSince: ["300 Squid"] } }) };
    const older = { ...draft({ id: "import-0", status: "published", undo: { available: false, reason: "Only the latest", editedSince: [] } }) };
    expect(importsNow([published, draft(), older])).toEqual({ draft: draft(), undoable: published, waiting: 0 });
    expect(importsNow([older]).undoable).toBeNull();
    expect(importsNow([]).draft).toBeNull();
  });
});

describe("the owner's edits", () => {
  it("an emptied price is not saved: the last saved price goes back into its box (DAN-211, text 25)", () => {
    const [curry, rice] = draft().items as [ImportRow, ImportRow];
    const saved = editOf(rice);
    expect(pricesBack(rice, { ...saved, price: " ", nameEn: "Rice" })).toEqual({ ...saved, nameEn: "Rice" });
    expect(pricesBack(rice, { ...saved, price: "7.80" }).price).toBe("7.80");
    // A size that had a price gets it back; one that never had one stays empty.
    expect(pricesBack(curry, { ...editOf(curry), sizes: ["", ""] }).sizes).toEqual(["4.50", ""]);
    expect(patchOf(rice, pricesBack(rice, { ...saved, price: "" }))).toBeNull();
  });

  it("sends only what changed, and size prices as the whole list", () => {
    const [curry, rice] = draft().items as [ImportRow, ImportRow];
    const edit = editOf(curry);
    expect(edit.sizes).toEqual(["4.50", ""]);
    expect(blankPrice(curry, edit)).toBe(true);
    expect(rowNeedsPrice(curry)).toBe(true);
    const filled = { ...edit, sizes: ["4.50", "6.50"], number: "502" };
    expect(blankPrice(curry, filled)).toBe(false);
    expect(patchOf(curry, filled)).toEqual({
      number: 502,
      sizes: [
        { nameEn: "Small", nameZh: "", pricePence: 450 },
        { nameEn: "Large", nameZh: "", pricePence: 650 },
      ],
    });
    expect(patchOf(rice, editOf(rice))).toBeNull();
    expect(patchOf(rice, { ...editOf(rice), price: "4.30", nameZh: " " })).toEqual({ pricePence: 430 });
    // A number out of range is not sent: the check before publishing says so.
    expect(patchOf(rice, { ...editOf(rice), number: "1000" })).toBeNull();
  });
});

describe("a draft checked before it is sent (DAN-211, text 40)", () => {
  const rows = () => draft().items as [ImportRow, ImportRow, ImportRow];
  const filled = (row: ImportRow) => ({ ...editOf(row), sizes: row.sizes.map(() => "4.50") });

  it("counts an extra without a price, takes 0 for a free one, and names it", () => {
    const [curry] = rows();
    const egg = { ...curry, extras: [{ nameEn: "Fried egg", nameZh: "煎蛋", pricePence: null }] };
    expect(rowNeedsPrice({ ...egg, sizes: [] })).toBe(true);
    const edit = filled(egg);
    expect(edit.extras).toEqual([""]);
    expect(blankPrice(egg, edit)).toBe(true);
    expect(blankExtra(egg, edit)?.nameEn).toBe("Fried egg");
    expect(checkDraft([egg], filled)).toEqual([{ kind: "extra_price", row: "row-curry", extra: egg.extras[0] }]);
    const free = { ...edit, extras: ["0"] };
    expect(blankPrice(egg, free)).toBe(false);
    expect(patchOf(egg, free)?.extras).toEqual([{ nameEn: "Fried egg", nameZh: "煎蛋", pricePence: 0 }]);
  });

  it("reads full-width digits as digits", () => {
    const [, rice] = rows();
    expect(plainDigits("６．80")).toBe("6.80");
    expect(blankPrice(rice, { ...editOf(rice), price: "６.80" })).toBe(false);
    expect(patchOf(rice, { ...editOf(rice), price: "６.80", number: "８２" })).toEqual({ pricePence: 680, number: 82 });
  });

  it("leaves a line out: no price needed, nothing checked, and it can be put back", () => {
    const [curry, rice] = rows();
    const out = { ...editOf(curry), leaveOut: true, number: "1200", nameEn: "", nameZh: "" };
    expect(blankPrice(curry, out)).toBe(false);
    expect(patchOf(curry, out)).toEqual({ leaveOut: true });
    expect(checkDraft([curry, rice], (row) => (row.id === curry.id ? out : editOf(row)))).toEqual([]);
    expect(patchOf({ ...curry, leaveOut: true }, { ...filled(curry), leaveOut: false })?.leaveOut).toBe(false);
    expect(importCounts(draft(), (row) => row.id === curry.id).out).toBe(1);
    expect(importCounts(draft(), (row) => row.id === curry.id).added).toBe(0);
  });

  it("names each wrong line: a number twice, out of range, no name, a name too long, no price", () => {
    const [curry, rice, set] = rows();
    const edits: Record<string, ReturnType<typeof editOf>> = {
      [curry.id]: { ...filled(curry), number: "81", nameZh: "字".repeat(61) },
      [rice.id]: { ...editOf(rice), nameEn: "a".repeat(121), price: "" },
      [set.id]: { ...editOf(set), number: "1200", nameEn: " ", nameZh: "" },
    };
    expect(checkDraft([curry, rice, set], (row) => edits[row.id])).toEqual([
      { kind: "name_zh_long", row: "row-curry" },
      { kind: "number_twice", row: "row-rice", other: "row-curry", number: 81 },
      { kind: "name_en_long", row: "row-rice" },
      { kind: "price", row: "row-rice" },
      { kind: "no_name", row: "row-set", number: "1200" },
      { kind: "number_range", row: "row-set" },
    ]);
    expect(checkDraft([rice, set], editOf)).toEqual([]);
  });

  it("says Replace once, again when the number changes, and takes it back", () => {
    const [, rice] = rows();
    const taken = { ...rice, numberTaken: { itemId: "item-20", number: 81, nameEn: "Chicken", nameZh: "雞", sets: [] } };
    expect(patchOf(taken, { ...editOf(taken), replace: true })).toEqual({ replace: true });
    expect(patchOf({ ...taken, replace: true }, { ...editOf(taken), replace: true })).toBeNull();
    expect(patchOf({ ...taken, replace: true }, { ...editOf(taken), replace: true, number: "20" })).toEqual({ number: 20, replace: true });
    expect(patchOf({ ...taken, replace: true }, { ...editOf(taken), replace: false })).toEqual({ replace: false });
  });

  it("reads what the cloud says of a line: left out, a number taken with its sets, replaced", () => {
    const read = draft({ items: [{ ...RICE, leaveOut: true, replace: true, numberTaken: { itemId: "i", number: 81, nameEn: "Chicken", nameZh: "雞", sets: [{ number: 90, nameEn: "Lunch", nameZh: "午餐" }, {}] } }, CURRY] });
    expect(read.items[0]).toMatchObject({ leaveOut: true, replace: true, numberTaken: { number: 81, nameEn: "Chicken", sets: [{ number: 90, nameEn: "Lunch", nameZh: "午餐" }] } });
    expect(read.items[1]).toMatchObject({ leaveOut: false, replace: false, numberTaken: null });
  });
});

describe("a file on its way (DAN-211, text 40)", () => {
  const door = (status: number, body: unknown) => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
    });
    return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
  };

  it("sends the bytes by the route for files, once, and the id to the import", async () => {
    const file = new Blob(["number,name_en"], { type: "application/vnd.ms-excel" });
    const cloud = door(200, { id: "file-1" });
    expect(await sendMenuFile("https://cloud.test/", "token", file, "text/csv", cloud.fetchImpl)).toBe("file-1");
    expect(await sendMenuFile("https://cloud.test/", "token", file, "text/csv", cloud.fetchImpl)).toBe("file-1");
    expect(cloud.calls).toHaveLength(1);
    expect(cloud.calls[0].url).toBe("https://cloud.test/menu-files");
    expect(cloud.calls[0].init?.body).toBe(file);
    expect(cloud.calls[0].init?.headers).toMatchObject({ "content-type": "text/csv", authorization: "Bearer token" });
    // The cloud let it go with the refusal: it is sent anew.
    forgetSent([file], new DanError("bad_csv", "no"));
    await sendMenuFile("https://cloud.test/", "token", file, "text/csv", cloud.fetchImpl);
    expect(cloud.calls).toHaveLength(2);
    const api = cloudAnswering({ importMenuCsv: { id: "import-9", items: [] } });
    await importCsvFile("https://cloud.test", "token", "file-1", "menu.csv", api.fetchImpl);
    expect(api.sent[0].variables).toEqual({ fileId: "file-1", sourceName: "menu.csv" });
  });

  it("reads a refusal in either shape, and a bare 413 as a file that is too large", async () => {
    const file = () => new Blob(["x"]);
    await expect(sendMenuFile("https://cloud.test", "t", file(), "image/jpeg", door(415, { code: "heic_photo", message: "no" }).fetchImpl)).rejects.toMatchObject({ code: "heic_photo" });
    await expect(sendMenuFile("https://cloud.test", "t", file(), "image/jpeg", door(401, { error: { code: "unauthorized", message: "no" } }).fetchImpl)).rejects.toMatchObject({ code: "unauthorized" });
    await expect(sendMenuFile("https://cloud.test", "t", file(), "image/jpeg", door(413, "Payload Too Large").fetchImpl)).rejects.toMatchObject({ code: "file_too_large" });
    const down = vi.fn(async () => {
      throw new TypeError("failed");
    }) as unknown as typeof fetch;
    await expect(sendMenuFile("https://cloud.test", "t", file(), "image/jpeg", down)).rejects.toMatchObject({ code: "unreachable" });
  });
});

describe("a menu imported in parts (DAN-211, text 85)", () => {
  afterEach(() => clearImportListeners());
  const input = { source: "text", link: "", text: "12 Wings 7.80", files: [], csv: null };

  it("shows the newest draft and counts the ones that wait behind it", () => {
    const page = (id: string, status: string) => draft({ id, status });
    expect(importsNow([page("p2", "draft"), page("p1", "draft")])).toMatchObject({ draft: { id: "p2" }, waiting: 1 });
    // The newer one is discarded, or published: the older one shows.
    expect(importsNow([page("p2", "discarded"), page("p1", "draft")])).toMatchObject({ draft: { id: "p1" }, waiting: 0 });
    expect(importsNow([page("p2", "published"), page("p1", "draft")])).toMatchObject({ draft: { id: "p1" }, waiting: 0 });
    expect(importsNow([])).toEqual({ draft: null, undoable: null, waiting: 0 });
  });

  it("keeps a reading and what was put in while the window is away, and tells the drafts when it ends well", async () => {
    const seen: string[] = [];
    subscribeReading(() => seen.push(readingNow().state));
    const drafts = vi.fn();
    subscribeImports(drafts);
    let done: () => void = () => {};
    const run = startReading(input, () => new Promise<void>((resolve) => (done = resolve)));
    expect(readingNow()).toEqual({ state: "reading", input });
    // A second press while Dan reads starts nothing.
    expect(await startReading(input, async () => {})).toBe(false);
    done();
    expect(await run).toBe(true);
    expect(readingNow().state).toBe("idle");
    expect(drafts).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(["reading", "idle"]);
  });

  it("keeps why a reading failed, with what was put in, until it is read", async () => {
    const error = new Error("down");
    expect(await startReading(input, async () => Promise.reject(error))).toBe(false);
    expect(readingNow()).toEqual({ state: "failed", error, input });
    clearReading();
    expect(readingNow().state).toBe("idle");
  });

  it("names every file of a draft, in the cloud's 120 characters", () => {
    expect(sourceNames([{ name: "page-1.png" }, { name: "page-2.png" }])).toBe("page-1.png, page-2.png");
    expect(sourceNames([{ name: "a".repeat(200) }])).toHaveLength(120);
  });
});

describe("the cloud calls", () => {
  it("reads a menu with AI from a link, and a CSV without AI", async () => {
    const cloud = cloudAnswering({ importMenu: { id: "import-9", items: [] }, importMenuCsv: { id: "import-10", items: [] } });
    const read = await importWithAi("https://cloud.test", "token", { link: "https://shop.example/menu" }, cloud.fetchImpl);
    expect(read.id).toBe("import-9");
    expect(cloud.sent[0]?.query).toContain("importMenu(input: $input)");
    expect(cloud.sent[0]?.query).toContain("notInImport { itemId number nameEn nameZh hide }");
    expect(cloud.sent[0]?.variables).toEqual({ input: { attachments: [], link: "https://shop.example/menu" } });
    const csv = await importCsv("https://cloud.test", "token", "number,name_en\n1,Soup", "menu.csv", cloud.fetchImpl);
    expect(csv.id).toBe("import-10");
    expect(cloud.sent[1]?.variables).toEqual({ csv: "number,name_en\n1,Soup", sourceName: "menu.csv" });
  });

  it("sends the whole list of dishes to hide, and Undo by id", async () => {
    const cloud = cloudAnswering({ setMenuImportHidden: { id: "import-1", items: [] }, undoMenuImport: { id: "import-1", status: "undone", items: [] } });
    await setImportHidden("https://cloud.test", "token", "import-1", ["item-5", "item-6"], cloud.fetchImpl);
    expect(cloud.sent[0]?.variables).toEqual({ id: "import-1", itemIds: ["item-5", "item-6"] });
    const undone = await undoImport("https://cloud.test", "token", "import-1", cloud.fetchImpl);
    expect(undone.status).toBe("undone");
    expect(cloud.sent[1]?.query).toContain("undoMenuImport(id: $id)");
  });

  it("says when the cloud sent an import it cannot read", async () => {
    const cloud = cloudAnswering({ importMenuCsv: null });
    await expect(importCsv("https://cloud.test", "token", "x", "x.csv", cloud.fetchImpl)).rejects.toMatchObject({ code: "bad_response" });
  });
});
