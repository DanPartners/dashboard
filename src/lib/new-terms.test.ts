import { describe, expect, it } from "vitest";
import { mustAccept, newTerms } from "./new-terms";

const quiet = { needed: true, loaded: true, open: false, toFinish: 0, transfers: 0 } as const;

describe("Dan's terms that are not accepted yet (DAN-270)", () => {
  it("are the whole page once the shop is closed and nothing is left to finish", () => {
    expect(newTerms(quiet)).toBe("page");
  });

  it("are a band while the shop is open, an order is not finished, or a bank transfer waits", () => {
    expect(newTerms({ ...quiet, open: true })).toBe("band");
    expect(newTerms({ ...quiet, toFinish: 1 })).toBe("band");
    expect(newTerms({ ...quiet, transfers: 1 })).toBe("band");
  });

  it("are a band while nobody can say whether something is left: the orders are never taken away on a guess", () => {
    expect(newTerms({ ...quiet, loaded: false })).toBe("band");
    expect(newTerms({ ...quiet, transfers: "unknown" })).toBe("band");
  });

  it("make a closed shop wait for the answer, and never an open one", () => {
    expect(newTerms({ ...quiet, needed: null })).toBe("checking");
    expect(newTerms({ ...quiet, transfers: "asking" })).toBe("checking");
    expect(newTerms({ ...quiet, needed: null, open: true })).toBe("none");
    expect(newTerms({ ...quiet, needed: null, toFinish: 2 })).toBe("none");
  });

  it("are nothing at all once accepted", () => {
    expect(newTerms({ ...quiet, needed: false })).toBe("none");
    expect(newTerms({ ...quiet, needed: false, open: true, toFinish: 3, transfers: "asking" })).toBe("none");
  });

  it("need a version in force: none published, or a cloud that cannot say, asks for nothing", () => {
    const terms = { version: "2026-12-25", text: "Terms." };
    expect(mustAccept({ needsAcceptance: true, terms, accepted: null })).toBe(true);
    expect(mustAccept({ needsAcceptance: false, terms, accepted: null })).toBe(false);
    expect(mustAccept({ needsAcceptance: true, terms: null, accepted: null })).toBe(false);
    expect(mustAccept(null)).toBe(false);
  });
});
