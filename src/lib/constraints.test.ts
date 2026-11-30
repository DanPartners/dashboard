import { describe, expect, it } from "vitest";
import { ALLERGENS_GROUP, allergensGroup, allergensOf, carried, checkGroups, draftOf, groupsInput, known, labels, newDraft, normalizeGroups, problemOf, type ConstraintGroup, type GroupDraft } from "./constraints";
import { MockDanServer } from "./mock-server";

const legal: ConstraintGroup = {
  id: "g-legal",
  nameEn: "Legal",
  nameZh: "法律",
  entries: [
    { id: "e-18", nameEn: "18+", nameZh: "18+" },
    { id: "e-knife", nameEn: "Knife", nameZh: "刀" },
  ],
  confirmEn: "I am 18 or over.",
  confirmZh: "我已年滿 18 歲。",
  ask: "when_tagged",
  on: true,
  locked: false,
};
const groups = [allergensGroup(true), legal];

describe("what an item carries", () => {
  it("is its allergens for an item from before constraints, and the one field after", () => {
    expect(carried({ allergens: ["gluten", "soya"] })).toEqual(["allergens/gluten", "allergens/soya"]);
    expect(carried({ allergens: ["soya"], constraints: ["allergens/soya", "g-legal/e-18"] })).toEqual(["allergens/soya", "g-legal/e-18"]);
    expect(allergensOf(["allergens/soya", "g-legal/e-18", "allergens/chilli"])).toEqual(["soya"]);
  });

  it("is named in the groups' order, in the language shown, and what no group has is left out", () => {
    const refs = ["g-legal/e-knife", "allergens/soya", "g-gone/e-1"];
    expect(labels(refs, groups, "en")).toEqual(["Soya", "Knife"]);
    expect(labels(refs, groups, "zh-Hant")).toEqual(["大豆", "刀"]);
    expect(known(refs, groups)).toEqual(["g-legal/e-knife", "allergens/soya"]);
  });
});

describe("the shop's groups", () => {
  it("always begin with allergens, the fourteen, locked", () => {
    const made = normalizeGroups(undefined, false);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ id: ALLERGENS_GROUP, locked: true, on: false, ask: "every_order" });
    expect(made[0].entries).toHaveLength(14);
    // What the server sends is used as it is.
    expect(normalizeGroups([{ ...allergensGroup(true, "when_tagged") }, legal], false).map((group) => [group.id, group.on, group.ask])).toEqual([
      ["allergens", true, "when_tagged"],
      ["g-legal", true, "when_tagged"],
    ]);
  });

  it("say what is wrong before they are sent", () => {
    const draft: GroupDraft = { ...newDraft(), nameEn: "Legal", confirmEn: "I am 18 or over." };
    expect(problemOf({ ...draft, nameEn: " " })).toBe("name");
    expect(problemOf(draft)).toBe("entry_name");
    expect(problemOf({ ...draft, entries: [] })).toBe("entries");
    expect(problemOf({ ...draft, entries: [], ask: "every_order" })).toBeNull();
    expect(problemOf({ ...draft, entries: [{ id: null, nameEn: "18+", nameZh: "" }], confirmEn: "" })).toBe("sentence");
    expect(problemOf({ ...draft, entries: [{ id: null, nameEn: "", nameZh: "十八" }] })).toBeNull();
  });

  it("are sent whole, with only whether and when allergens are asked", () => {
    const sent = groupsInput([{ ...draftOf(groups[0]), on: false, nameEn: "Changed" }, { ...draftOf(legal), nameEn: " Legal " }]);
    expect(sent[0]).toEqual({ id: "allergens", ask: "every_order", on: false });
    expect(sent[1]).toMatchObject({ id: "g-legal", nameEn: "Legal", entries: [{ id: "e-18" }, { id: "e-knife" }] });
  });

  it("keep the ids the shop had, so items stay tagged, and give new ones to the rest", () => {
    const { own, allergens } = checkGroups([{ ...draftOf(groups[0]), on: false }, { ...draftOf(legal), entries: [{ id: "e-18", nameEn: "Over 18", nameZh: "" }, { id: null, nameEn: "Vape", nameZh: "" }] }, { ...newDraft(), nameEn: "Terms", entries: [], ask: "every_order", confirmEn: "I have read the terms." }], groups);
    expect(allergens).toEqual({ on: false, ask: "every_order" });
    expect(own[0].id).toBe("g-legal");
    expect(own[0].entries[0]).toEqual({ id: "e-18", nameEn: "Over 18", nameZh: "Over 18" });
    expect(own[0].entries[1].id).toMatch(/^e-/);
    expect(own[1].id).toMatch(/^g-/);
    expect(() => checkGroups([{ ...newDraft(), nameEn: "Legal", confirmEn: "x" }], groups)).toThrowError(/name/);
  });
});

describe("the demo shop", () => {
  it("makes a group, tags a dish with it beside its allergens, and takes a removed entry off the dish", async () => {
    const server = new MockDanServer();
    expect((await server.getConstraintGroups()).map((group) => group.id)).toEqual(["allergens"]);
    const saved = await server.saveConstraintGroups([{ ...newDraft(), nameEn: "Legal", confirmEn: "I am 18 or over.", entries: [{ id: null, nameEn: "18+", nameZh: "" }, { id: null, nameEn: "Knife", nameZh: "" }] }]);
    const made = saved[1];
    const [adult, knife] = made.entries.map((entry) => `${made.id}/${entry.id}`);

    const dish = (await server.getMenu()).items[0];
    const tagged = await server.updateMenuItem(dish.id, { constraints: ["allergens/eggs", adult, knife] });
    expect(tagged.allergens).toEqual(["eggs"]);
    expect(tagged.constraints).toEqual(["allergens/eggs", adult, knife]);
    await expect(server.updateMenuItem(dish.id, { constraints: [`${made.id}/e-none`] })).rejects.toMatchObject({ code: "unknown_constraint" });
    // An app from before sets the allergens alone: what it carries from Legal stays.
    const older = await server.updateMenuItem(dish.id, { allergens: ["soya"] });
    expect(older.constraints).toEqual(["allergens/soya", adult, knife]);

    // The entry removed, the dish stops carrying it; allergens switched off is the shop's allergen check off.
    await server.saveConstraintGroups([{ ...draftOf(allergensGroup(true)), on: false }, { ...draftOf(made), entries: [made.entries[0]] }]);
    const after = (await server.getMenu()).items[0];
    expect(after.constraints).toEqual(["allergens/soya", adult]);
    expect((await server.getWords()).allergenCheck).toBe(false);
    expect((await server.getConstraintGroups())[0].on).toBe(false);
    // The group removed, only its allergens are left.
    await server.saveConstraintGroups([]);
    expect((await server.getMenu()).items[0].constraints).toEqual(["allergens/soya"]);
  });
});
