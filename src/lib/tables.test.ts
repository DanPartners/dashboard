import { describe, expect, it } from "vitest";
import { DanError } from "./errors";
import { copyFor, messageForError, type CopyKey } from "./i18n";
import { MAX_TABLES, normalizeOrderingAddress, orderingSiteLabel, orderingSiteLink, parseTables, tableCardLink } from "./tables";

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

  it("takes every name that the plan takes, as a Chinese keyboard writes them (DAN-211, text 51)", () => {
    expect(parseTables("大枱")).toEqual(["大枱"]);
    expect(parseTables("靠窗 1, Patio 2")).toEqual(["靠窗 1", "Patio 2"]);
    expect(parseTables("1，2、3\n4")).toEqual(["1", "2", "3", "4"]);
    expect(parseTables("1至4")).toEqual(["1", "2", "3", "4"]);
    expect(parseTables("1\uff0d3, 5\u20146")).toEqual(["1", "2", "3", "5", "6"]);
    expect(parseTables("２１")).toEqual(["21"]);
    // Spaces part names only when every part has a digit.
    expect(parseTables("1 2 3")).toEqual(["1", "2", "3"]);
    expect(parseTables("A1 A2")).toEqual(["A1", "A2"]);
    expect(parseTables("1-12")).toHaveLength(12);
    expect(parseTables("Big   table")).toEqual(["Big table"]);
    // A hyphen that is no range.
    expect(parseTables("A-1")).toEqual(["A-1"]);
  });

  it("refuses a range after a word, and a name of more than 10 letters (DAN-211, text 51)", () => {
    const code = (typed: string) => {
      try {
        parseTables(typed);
      } catch (error) {
        return (error as DanError).code;
      }
    };
    expect(code("A1-A9")).toBe("table_name");
    expect(code("Patio 1-4")).toBe("table_name");
    expect(code("Conservatory")).toBe("table_name");
    expect(code("table#1")).toBe("table_name");
    expect(code("4至1")).toBe("table_range");
    expect(parseTables("Number ten")).toEqual(["Number ten"]);
  });

  it("says what is wrong with them, and how to put it right, in the owner's language (DAN-300)", () => {
    const said = (typed: string, locale: "en" | "zh-Hant") => {
      try {
        parseTables(typed);
      } catch (error) {
        const { code, message } = error as { code: string; message: string };
        return messageForError(code, (key: CopyKey) => copyFor(locale, key), message);
      }
    };
    expect(said("5-2", "en")).toBe('“5-2” runs backwards. Put the smaller number first, such as 1-12.');
    expect(said("5-2", "zh-Hant")).toBe("「5-2」是由大至小。請先寫較小的數字，例如 1-12。");
    expect(said("table#1", "en")).toBe('“table#1” cannot be a table name. Use numbers, ranges like 1-12, or names of up to 10 letters.');
    expect(said("table#1", "zh-Hant")).toBe("「table#1」不能用作枱號。請用數字、範圍（例如 1-12），或最多 10 個字的名稱。");
    expect(said(`1-${MAX_TABLES + 1}`, "en")).toBe(`Up to ${MAX_TABLES} tables. Add fewer.`);
    expect(said(`1-${MAX_TABLES + 1}`, "zh-Hant")).toBe(`最多 ${MAX_TABLES} 張枱。請加少一些。`);
  });
});

describe("the ordering address", () => {
  it("is https and the address alone", () => {
    expect(normalizeOrderingAddress("order.goldendragon.co.uk")).toBe("https://order.goldendragon.co.uk");
    expect(normalizeOrderingAddress("https://order.goldendragon.co.uk/")).toBe("https://order.goldendragon.co.uk");
    expect(normalizeOrderingAddress("http://goldendragon.localhost:3001")).toBe("http://goldendragon.localhost:3001");
    expect(() => normalizeOrderingAddress("http://order.example")).toThrow("https://");
    // Each said in the owner's language (DAN-300).
    const said = (typed: string) => {
      try {
        return normalizeOrderingAddress(typed);
      } catch (error) {
        return messageForError((error as DanError).code, (key) => copyFor("zh-Hant", key));
      }
    };
    expect(said("http://order.example")).toBe("點餐網址以 https:// 開頭。");
    expect(said("https://me:secret@order.example")).toBe("網址內請不要有用戶名稱和密碼。");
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

describe("the ordering site's address as the side menu writes it (DAN-172)", () => {
  it("is the address without its https://", () => {
    expect(orderingSiteLabel("https://order.dan.partners/lotus")).toBe("order.dan.partners/lotus");
    expect(orderingSiteLabel("https://order.lotus.example")).toBe("order.lotus.example");
  });

  it("keeps the port of this machine's test site", () => {
    expect(orderingSiteLabel("http://localhost:3001/lotus")).toBe("localhost:3001/lotus");
  });

  it("is empty when there is no address", () => {
    expect(orderingSiteLabel("")).toBe("");
  });
});
