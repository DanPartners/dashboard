import { describe, expect, it } from "vitest";
import { ALLERGENS_GROUP, allergensGroup, allergensOf, carried, checkGroups, draftOf, groupsInput, isFixed, isOwn, known, labels, newDraft, normalizeGroups, problemOf, type ConstraintGroup, type GroupDraft } from "./constraints";
import { MockDanServer } from "./testing/mock-server";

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
  askFixed: false,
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
    const made = normalizeGroups(undefined);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ id: ALLERGENS_GROUP, locked: true, on: true, ask: "every_order" });
    expect(made[0].entries).toHaveLength(14);
    // What the server sends is used as it is.
    expect(normalizeGroups([{ ...allergensGroup(false, "when_tagged") }, legal]).map((group) => [group.id, group.on, group.ask])).toEqual([
      ["allergens", false, "when_tagged"],
      ["g-legal", true, "when_tagged"],
    ]);
  });

  it("name the fourteen as the law does (DAN-309)", () => {
    const named = Object.fromEntries(allergensGroup(true).entries.map((entry) => [entry.id, [entry.nameEn, entry.nameZh]]));
    expect(named.gluten).toEqual(["Cereals containing gluten", "含麩質穀物"]);
    expect(named.nuts).toEqual(["Nuts", "堅果"]);
    expect(named.sulphites).toEqual(["Sulphur dioxide and sulphites", "二氧化硫及亞硫酸鹽"]);
    expect(named.celery).toEqual(["Celery", "芹菜"]);
  });

  it("say whether the owner has a choice about asking: only the cloud says that there is none (DAN-309)", () => {
    expect(normalizeGroups([{ ...allergensGroup(true), askFixed: true }])[0].askFixed).toBe(true);
    const older: Partial<ConstraintGroup> = allergensGroup(true);
    delete older.askFixed;
    expect(normalizeGroups([older])[0].askFixed).toBe(false);
  });

  it("with no choice about the allergens send nothing of them, so a save of the shop's own groups is not refused for it (DAN-309)", () => {
    const always = { ...allergensGroup(true), askFixed: true };
    const drafts = normalizeGroups([always, legal]).map(draftOf);
    expect(drafts.map((draft) => [isFixed(draft), isOwn(draft)])).toEqual([
      [true, false],
      [false, true],
    ]);
    expect(groupsInput(drafts).map((group) => group.id)).toEqual(["g-legal"]);
    expect(checkGroups(drafts, [always, legal]).allergens).toBeNull();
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

  it("have a fixed one besides the allergens as it came: not the shop's own, and not sent back", () => {
    const fixed: ConstraintGroup = { ...legal, id: "set-by-dan", nameEn: "Set by Dan", nameZh: "Set by Dan", locked: true };
    const [first, second, third] = normalizeGroups([allergensGroup(true), fixed, legal]).map(draftOf);
    // Its Chinese is shown as it came, also where it is the same as the English.
    expect(second).toEqual(fixed);
    expect([first, second, third].map((draft) => [isFixed(draft), isOwn(draft)])).toEqual([
      [false, false],
      [true, false],
      [false, true],
    ]);
    expect(isOwn(newDraft())).toBe(true);
    expect(groupsInput([first, second, third]).map((group) => group.id)).toEqual(["allergens", "g-legal"]);
    expect(checkGroups([first, second, third], [allergensGroup(true), fixed, legal]).own.map((group) => group.id)).toEqual(["g-legal"]);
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
  it("makes a group, tags an item with it beside its allergens, and takes a removed entry off the item", async () => {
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

    // The entry removed, the item stops carrying it; allergens switched off stay off.
    await server.saveConstraintGroups([{ ...draftOf(allergensGroup(true)), on: false }, { ...draftOf(made), entries: [made.entries[0]] }]);
    const after = (await server.getMenu()).items[0];
    expect(after.constraints).toEqual(["allergens/soya", adult]);
    expect((await server.getConstraintGroups())[0].on).toBe(false);
    // The group removed, only its allergens are left.
    await server.saveConstraintGroups([]);
    expect((await server.getMenu()).items[0].constraints).toEqual(["allergens/soya"]);
  });
});

describe("allergens filled in, or not (DAN-211, text 55)", () => {
  const rice = { number: 80, allergens: [], noAllergens: true };
  const curry = { number: 30, allergens: [] };
  const toast = { number: 8, constraints: ["allergens/sesame"] };

  it("tells none of the 14 from nothing filled in, and nothing turns into none by itself", async () => {
    const { allergensFilled, blankAllergens, withoutAllergens } = await import("./constraints");
    expect([rice, curry, toast].map(allergensFilled)).toEqual([true, false, true]);
    expect(allergensFilled({ constraints: ["age/over_18"] })).toBe(false);
    expect(blankAllergens([rice, curry, toast]).map((item) => item.number)).toEqual([30]);
    expect(withoutAllergens(["allergens/eggs", "age/over_18"])).toEqual(["age/over_18"]);
  });

  it("a set meal takes over what its parts say, and is blank while a part is", async () => {
    const { blankAllergens } = await import("./constraints");
    const set = (includes: number[]) => ({ number: 200, kind: "set" as const, allergens: [], includes: includes.map((number) => ({ number })) });
    expect(blankAllergens([rice, toast, set([80, 8])])).toEqual([]);
    expect(blankAllergens([rice, curry, set([80, 30])]).map((item) => item.number)).toEqual([30, 200]);
    expect(blankAllergens([rice, set([80, 999])]).map((item) => item.number)).toEqual([200]);
  });
});

describe("the label of an item that comes ready packed (DAN-311)", () => {
  it("is still to fill in only where the owner said it comes so and typed nothing", async () => {
    const { blankLabels } = await import("./constraints");
    const cola = { number: 1, readyPacked: true, labelText: "Carbonated water, sugar." };
    const crisps = { number: 2, readyPacked: true, labelText: "" };
    const spaces = { number: 3, readyPacked: true, labelText: " \n " };
    // Switched off again, the words are kept and nothing is asked. A cloud from before says nothing of it.
    const rice = { number: 4, readyPacked: false, labelText: "Rice, egg." };
    const items: { number: number; readyPacked?: boolean; labelText?: string }[] = [cola, crisps, spaces, rice, { number: 5 }];
    expect(blankLabels(items).map((item) => item.number)).toEqual([2, 3]);
  });
});

