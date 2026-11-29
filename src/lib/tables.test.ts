import { describe, expect, it } from "vitest";
import { MAX_TABLES, normalizeOrderingAddress, parseTables, tableLink } from "./tables";

describe("tables as an owner writes them", () => {
  it("reads numbers, ranges and short names, in order, without repeats", () => {
    expect(parseTables("1-3, 20 A1,2")).toEqual(["1", "2", "3", "20", "A1"]);
    expect(parseTables("  ")).toEqual([]);
  });

  it("refuses what cannot be a table", () => {
    expect(() => parseTables("5-2")).toThrow("backwards");
    expect(() => parseTables("table#1")).toThrow('"table#1" is not a table');
    expect(() => parseTables("<b>")).toThrow("is not a table");
    expect(() => parseTables("A1-A9")).toThrow("is not a table");
    expect(() => parseTables(`1-${MAX_TABLES + 1}`)).toThrow(`Up to ${MAX_TABLES}`);
  });
});

describe("the ordering address", () => {
  it("is https and the address alone", () => {
    expect(normalizeOrderingAddress("order.goldendragon.co.uk")).toBe("https://order.goldendragon.co.uk");
    expect(normalizeOrderingAddress("https://order.goldendragon.co.uk/")).toBe("https://order.goldendragon.co.uk");
    expect(normalizeOrderingAddress("http://goldendragon.localhost:3001")).toBe("http://goldendragon.localhost:3001");
    expect(() => normalizeOrderingAddress("http://order.example")).toThrow("https://");
    expect(() => normalizeOrderingAddress("javascript:alert(1)")).toThrow();
  });

  it("keeps the shop's path, and drops a query, a fragment and a trailing slash", () => {
    expect(normalizeOrderingAddress("https://order.dan.partners/goldendragon/")).toBe("https://order.dan.partners/goldendragon");
    expect(normalizeOrderingAddress("order.dan.partners/goldendragon?x=1#top")).toBe("https://order.dan.partners/goldendragon");
  });

  it("builds a table link from a path address without losing the shop", () => {
    expect(tableLink("https://order.dan.partners/goldendragon", "5")).toBe("https://order.dan.partners/goldendragon?table=5");
    expect(tableLink("https://order.dan.partners/goldendragon/", "5")).toBe("https://order.dan.partners/goldendragon?table=5");
    expect(tableLink("https://order.dan.partners/goldendragon", "A 1")).toBe("https://order.dan.partners/goldendragon?table=A%201");
  });

  it("builds a table link from a host address", () => {
    expect(tableLink("https://order.goldendragon.co.uk", "5")).toBe("https://order.goldendragon.co.uk/?table=5");
    expect(tableLink("https://order.goldendragon.co.uk/", "5")).toBe("https://order.goldendragon.co.uk/?table=5");
  });

  it("puts the table in the link, safely", () => {
    expect(tableLink("https://goldendragon.dan.partners", "12")).toBe("https://goldendragon.dan.partners/?table=12");
    expect(tableLink("https://x.dan.partners", "A 1")).toBe("https://x.dan.partners/?table=A%201");
  });
});
