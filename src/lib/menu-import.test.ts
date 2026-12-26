import { afterEach, describe, expect, it, vi } from "vitest";
import {
  blankPrice,
  editOf,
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
    expect(importCounts(read)).toEqual({ added: 1, changed: 1, same: 1, hidden: 1 });
  });

  it("reads a line from an older cloud as new, with its own price deciding what is missing", () => {
    const read = readImport({ id: "old", items: [{ id: "row-1", nameEn: "Wings", pricePence: null }] });
    expect(read?.items[0]).toMatchObject({ matchState: "new", priceMissing: true, sizes: [], changes: [] });
    expect(read?.notInImport).toEqual([]);
  });

  it("offers the newest draft, and Undo only for a published import the cloud says can be undone", () => {
    const published = { ...draft({ id: "import-2", status: "published", undo: { available: true, reason: null, editedSince: ["300 Squid"] } }) };
    const older = { ...draft({ id: "import-0", status: "published", undo: { available: false, reason: "Only the latest", editedSince: [] } }) };
    expect(importsNow([published, draft(), older])).toEqual({ draft: draft(), undoable: published });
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
    // A number out of range is left as it was.
    expect(patchOf(rice, { ...editOf(rice), number: "1000" })).toBeNull();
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
