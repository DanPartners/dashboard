import { describe, expect, it } from "vitest";
import { termsCopy } from "./terms-copy";

describe("a copy of Dan's terms to keep (DAN-288)", () => {
  it("holds the whole text, with its version", () => {
    const text = "1. The shop sells.\n\n2. Dan takes the order.";
    const copy = termsCopy({ version: "2026-12-24", text });
    expect(copy.name).toBe("dan-terms-2026-12-24.txt");
    expect(copy.text).toBe(`Dan's terms for shops\nVersion 2026-12-24\n\n${text}\n`);
  });

  it("has a name that every computer takes, whatever the version is called", () => {
    expect(termsCopy({ version: "2027/01 (pilot)", text: "" }).name).toBe("dan-terms-2027-01-pilot-.txt");
  });
});
