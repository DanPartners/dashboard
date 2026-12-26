import { afterEach, describe, expect, it, vi } from "vitest";
import {
  blankPrinter,
  draftOf,
  getPrinting,
  needsSomeone,
  onPrinting,
  printerAddress,
  printerDown,
  printerProblem,
  savePrinter,
  STATE_WORDS,
  tellPrinting,
  type Printer,
  type PrinterStatus,
  type Printing,
} from "./printers";

const printer: Printer = {
  id: "p1",
  name: "Kitchen",
  paper: "mm80",
  categories: ["hot"],
  language: "chinese",
  copies: 2,
  drawer: true,
  enabled: true,
  link: "shops/s1/cloudprnt/abc",
};

function status(patch: Partial<PrinterStatus>): PrinterStatus {
  return { printerId: "p1", name: "Kitchen", enabled: true, state: "online", code: "200 OK", seenAt: "2026-12-06T12:00:00Z", waiting: 0, waitingOrders: 0, ...patch };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Kitchen printers (DAN-129)", () => {
  it("starts a new printer on 80 mm, the whole order in both languages, once, no drawer, on", () => {
    expect(blankPrinter()).toEqual({ name: "", paper: "mm80", categories: [], language: "both", copies: 1, drawer: false, enabled: true });
  });

  it("puts the cloud's address before the printer's link, with one slash between", () => {
    expect(printerAddress("https://cloud.dan.partners", "shops/s1/cloudprnt/abc")).toBe("https://cloud.dan.partners/shops/s1/cloudprnt/abc");
    expect(printerAddress("https://cloud.dan.partners/", "/shops/s1/cloudprnt/abc")).toBe("https://cloud.dan.partners/shops/s1/cloudprnt/abc");
  });

  it("edits a copy of a saved printer, without its link", () => {
    const draft = draftOf(printer);
    expect(draft).toEqual({ id: "p1", name: "Kitchen", paper: "mm80", categories: ["hot"], language: "chinese", copies: 2, drawer: true, enabled: true });
    draft.categories.push("cold");
    expect(printer.categories).toEqual(["hot"]);
  });

  it("needs a name of up to 40 characters, a category when not the whole order, and one to three copies", () => {
    const ok = { ...blankPrinter(), name: "Bar" };
    expect(printerProblem(ok, true)).toBeNull();
    expect(printerProblem({ ...ok, name: "   " }, true)).toBe("printerNameNeeded");
    expect(printerProblem({ ...ok, name: "點".repeat(40) }, true)).toBeNull();
    expect(printerProblem({ ...ok, name: "點".repeat(41) }, true)).toBe("printerNameNeeded");
    expect(printerProblem(ok, false)).toBe("printerChooseCategory");
    expect(printerProblem({ ...ok, categories: ["hot"] }, false)).toBeNull();
    expect(printerProblem({ ...ok, copies: 4 }, true)).toBe("errGeneric");
  });

  it("has words for every state", () => {
    expect(Object.keys(STATE_WORDS).sort()).toEqual(["cover_open", "error", "not_connected", "offline", "online", "paper_jam", "paper_low", "paper_out"]);
  });

  it("calls a printer down when it needs someone, not when it is fine, low on paper, never connected or switched off", () => {
    for (const state of ["offline", "paper_out", "cover_open", "paper_jam", "error"] as const) {
      expect(printerDown(status({ state })), state).toBe(true);
    }
    for (const state of ["online", "paper_low", "not_connected"] as const) {
      expect(printerDown(status({ state })), state).toBe(false);
    }
    expect(printerDown(status({ state: "offline", enabled: false }))).toBe(false);
  });

  it("calls a printer down at once when an order or a bill waits for one that is not ready (DAN-211, text 38)", () => {
    expect(printerDown(status({ state: "not_connected", waiting: 1, waitingOrders: 1 }))).toBe(true);
    // A test ticket alone does not bring the strip.
    expect(printerDown(status({ state: "not_connected", waiting: 1, waitingOrders: 0 }))).toBe(false);
    // A printer that does not print orders, with a table's bill waiting.
    expect(printerDown(status({ state: "offline", enabled: false, waiting: 1, waitingOrders: 1 }))).toBe(true);
    expect(printerDown(status({ state: "online", enabled: false, waiting: 1, waitingOrders: 1 }))).toBe(false);
  });

  it("shows the strip only for printers down and tickets given up", () => {
    expect(needsSomeone(null)).toEqual({ down: [], failed: [] });
    const failed = { id: "j1", printerId: "p1", printerName: "Kitchen", orderId: "o1", orderNumber: 12, table: null, reason: "Out of paper", at: "2026-12-06T12:00:00Z" };
    const printing: Printing = { printers: [status({}), status({ printerId: "p2", state: "paper_out" })], failed: [failed] };
    const result = needsSomeone(printing);
    expect(result.down.map((entry) => entry.printerId)).toEqual(["p2"]);
    expect(result.failed).toEqual([failed]);
  });

  it("tells every listener when printing changes, until it stops listening", () => {
    const heard: string[] = [];
    const stopA = onPrinting(() => heard.push("a"));
    const stopB = onPrinting(() => heard.push("b"));
    tellPrinting();
    stopA();
    tellPrinting();
    stopB();
    tellPrinting();
    expect(heard).toEqual(["a", "b", "b"]);
  });

  it("asks the cloud with the shop's token and sends only the printer's fields", async () => {
    const calls: { url: string; body: { query: string; variables: Record<string, unknown> }; auth: string | null }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        calls.push({ url, body, auth: new Headers(init.headers).get("authorization") });
        const data = body.query.includes("savePrinter") ? { savePrinter: printer } : { printing: { printers: [], failed: [] } };
        return new Response(JSON.stringify({ data }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    expect(await getPrinting("https://cloud.test", "tok")).toEqual({ printers: [], failed: [] });
    const saved = await savePrinter("https://cloud.test", "tok", { ...draftOf(printer), name: "  Kitchen  " });
    expect(saved).toEqual(printer);
    expect(calls).toHaveLength(2);
    expect(calls[0].auth).toBe("Bearer tok");
    expect(calls[1].body.variables).toEqual({
      input: { id: "p1", name: "Kitchen", paper: "mm80", categories: ["hot"], language: "chinese", copies: 2, drawer: true, enabled: true },
    });
    // A new printer goes without an id: the cloud gives it one.
    await savePrinter("https://cloud.test", "tok", { ...blankPrinter(), name: "Bar" });
    expect(calls[2].body.variables.input).not.toHaveProperty("id");
  });
});
