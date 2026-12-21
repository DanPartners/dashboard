import { describe, expect, it } from "vitest";
import { ALL_CATEGORIES, activeTab, menuSections } from "./menu-tabs";

const categories = [
  { id: "c-rice", nameEn: "Rice", nameZh: "飯" },
  { id: "c-soup", nameEn: "Soup", nameZh: "湯" },
  { id: "c-new", nameEn: "Specials", nameZh: "精選" },
];
const items = [
  { id: "i3", number: 81, categoryId: "c-rice" },
  { id: "i1", number: 80, categoryId: "c-rice" },
  { id: "i2", number: 10, categoryId: "c-soup" },
];

describe("the Menu page's tabs (RK, 21 Dec 2026, DAN-185)", () => {
  it("opens on All, and goes back to All when the chosen category has gone", () => {
    expect(activeTab(categories, ALL_CATEGORIES)).toBe(ALL_CATEGORIES);
    expect(activeTab(categories, "c-soup")).toBe("c-soup");
    expect(activeTab(categories, "c-removed")).toBe(ALL_CATEGORIES);
  });

  it("All lists every category that has items, in the menu's order, each by item number", () => {
    const sections = menuSections(categories, items, ALL_CATEGORIES);
    expect(sections.map((section) => section.category.id)).toEqual(["c-rice", "c-soup"]);
    expect(sections[0].items.map((item) => item.number)).toEqual([80, 81]);
    expect(sections[1].items.map((item) => item.number)).toEqual([10]);
  });

  it("a category's tab lists that category alone, even with nothing in it yet", () => {
    expect(menuSections(categories, items, "c-soup").map((section) => [section.category.id, section.items.length])).toEqual([["c-soup", 1]]);
    expect(menuSections(categories, items, "c-new").map((section) => [section.category.id, section.items.length])).toEqual([["c-new", 0]]);
  });

  it("has nothing to list for a menu with no items", () => {
    expect(menuSections(categories, [], ALL_CATEGORIES)).toEqual([]);
    expect(menuSections([], [], ALL_CATEGORIES)).toEqual([]);
  });
});
