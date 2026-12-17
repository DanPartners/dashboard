import { describe, expect, it } from "vitest";
import { MAX_TABLES, normalizeOrderingAddress, orderingSiteLink, parseTables, tableCardLink } from "./tables";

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

  it("builds a table's card address from a path address without losing the shop", () => {
    expect(tableCardLink("https://order.dan.partners/goldendragon", "k7m2x9ab")).toBe("https://order.dan.partners/goldendragon/t/k7m2x9ab");
    expect(tableCardLink("https://order.dan.partners/goldendragon/", "k7m2x9ab")).toBe("https://order.dan.partners/goldendragon/t/k7m2x9ab");
  });

  it("builds a table's card address from a host address", () => {
    expect(tableCardLink("https://order.goldendragon.co.uk", "k7m2x9ab")).toBe("https://order.goldendragon.co.uk/t/k7m2x9ab");
    expect(tableCardLink("https://goldendragon.dan.partners/", "23456789")).toBe("https://goldendragon.dan.partners/t/23456789");
  });

  it("puts the code in the address safely, and never the table's name", () => {
    expect(tableCardLink("https://x.dan.partners", "a b/c")).toBe("https://x.dan.partners/t/a%20b%2Fc");
    expect(tableCardLink("https://x.dan.partners", "k7m2x9ab")).not.toContain("table=");
  });
});

describe("the link to the shop's ordering site (RK, 17 Dec 2026)", () => {
  it("is the shop's main address: Dan's, its dan.partners address or its own domain", () => {
    expect(orderingSiteLink({ shopAddress: "https://order.dan.partners/lotus" })).toBe("https://order.dan.partners/lotus");
    expect(orderingSiteLink({ shopAddress: "https://lotus.dan.partners/" })).toBe("https://lotus.dan.partners");
    expect(orderingSiteLink({ shopAddress: "https://order.lotus.example" })).toBe("https://order.lotus.example");
    expect(orderingSiteLink({ shopAddress: "http://localhost:3001/lotus" })).toBe("http://localhost:3001/lotus");
  });

  it("is not offered with no address, or one a browser should not open", () => {
    expect(orderingSiteLink(null)).toBe("");
    expect(orderingSiteLink({ shopAddress: null })).toBe("");
    expect(orderingSiteLink({ shopAddress: "" })).toBe("");
    for (const bad of ["javascript:alert(1)", "data:text/html,hello", "http://order.lotus.example", "https://someone:secret@order.lotus.example", "ftp://order.lotus.example"]) {
      expect(orderingSiteLink({ shopAddress: bad })).toBe("");
    }
  });
});
