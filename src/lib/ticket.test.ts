import { describe, expect, it } from "vitest";
describe("the discounts a ticket names (DAN-211, text 88)", () => {
  it("names each discount with what it took off, and no charge", async () => {
    const { discountLines } = await import("./ticket");
    const lines = discountLines({
      addons: [
        { id: "service", nameEn: "Service charge", nameZh: "服務費", kind: "percent", value: 1000, amountPence: 120 },
        { id: "student", nameEn: "Student discount", nameZh: "學生折扣", kind: "percent", value: -1000, amountPence: -120 },
      ],
    });
    expect(lines.map((line) => `${line.nameEn} ${line.amount}`)).toEqual(["Student discount \u2212£1.20"]);
    expect(discountLines({})).toEqual([]);
  });
});
