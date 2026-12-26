import { describe, expect, it } from "vitest";
import { countDrafts, publishPatch, sellable, withCount } from "./drafts";

const dishes = [
  { number: 1, draft: false },
  { number: 2, draft: true },
  { number: 3, draft: true },
  { number: 4, draft: false },
];

describe("draft dishes", () => {
  it("counts the drafts", () => {
    expect(countDrafts(dishes)).toBe(2);
    expect(countDrafts([])).toBe(0);
    expect(countDrafts([{ draft: false }])).toBe(0);
  });

  it("leaves drafts out of what can be sold, keeping the order", () => {
    expect(sellable(dishes).map((dish) => dish.number)).toEqual([1, 4]);
    expect(sellable([{ draft: true }])).toEqual([]);
  });

  it("builds the publish and unpublish patch", () => {
    expect(publishPatch({ draft: true })).toEqual({ draft: false });
    expect(publishPatch({ draft: false })).toEqual({ draft: true });
  });

  it("puts the count into the copy", () => {
    expect(withCount("{count} dishes are drafts.", 10)).toBe("10 dishes are drafts.");
  });
});

describe("what the form says before an item is sent (DAN-211, text 36)", () => {
  it("lets one name alone be as long as an English one, and holds a Chinese name of its own to 60", async () => {
    const { nameTooLong } = await import("./drafts");
    const long = "Stir-fried rice noodles with king prawns, roast pork, egg and beansprouts";
    expect(nameTooLong(long, "")).toBeNull();
    expect(nameTooLong("", "炒".repeat(120))).toBeNull();
    expect(nameTooLong("a".repeat(121), "")).toBe("en");
    expect(nameTooLong("Rice", "飯".repeat(61))).toBe("zh");
    expect(nameTooLong("Rice", "飯".repeat(60))).toBeNull();
    expect(nameTooLong(long, long)).toBeNull();
  });

  it("takes item numbers from 1 to 999 only", async () => {
    const { itemNumber, descriptionTooLong } = await import("./drafts");
    expect(["1", "999", " 42 ", "４２"].map(itemNumber)).toEqual([1, 999, 42, 42]);
    for (const typed of ["", "0", "1000", "1.5", "-3", "abc"]) expect(itemNumber(typed), typed).toBeNull();
    expect([descriptionTooLong("a".repeat(400)), descriptionTooLong("a".repeat(401))]).toEqual([false, true]);
  });

  it("takes up to 2,000 letters from the label of a ready-packed item, the space around them aside", async () => {
    const { labelTooLong } = await import("./drafts");
    expect([labelTooLong("a".repeat(2000)), labelTooLong(` \n${"a".repeat(2000)} `), labelTooLong("糖".repeat(2000))]).toEqual([false, false, false]);
    expect([labelTooLong("a".repeat(2001)), labelTooLong("糖".repeat(2001))]).toEqual([true, true]);
  });
});
