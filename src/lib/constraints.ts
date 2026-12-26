import { DanError } from "./errors";
import { ALLERGENS, type Allergen } from "./types";

/**
 * Constraints (DAN-69): what a customer reads and confirms before ordering.
 *
 * A shop has groups of them. A group has a name, entries, the sentence the
 * customer agrees to, and when it is asked: on every order, or only when
 * something ordered carries one of its entries. An item and an option choice
 * carry entries from any group, as `group/entry`.
 *
 * Allergens are one group, with the fourteen entries UK law names. That list
 * is fixed (`locked`), and in a shop that sells food or drink so is that every
 * order is asked (`askFixed`, DAN-309): there the group is only shown. In a
 * shop of goods the owner switches it on or off and says when it is asked,
 * nothing more. Any other group the cloud marks as fixed is only shown too,
 * and never sent back (DAN-288). The rest are the owner's own.
 */
export type AskWhen = "every_order" | "when_tagged";
export type ConstraintEntry = { id: string; nameEn: string; nameZh: string };
export type ConstraintGroup = {
  id: string;
  nameEn: string;
  nameZh: string;
  entries: ConstraintEntry[];
  /** What the customer agrees to by ticking. */
  confirmEn: string;
  confirmZh: string;
  ask: AskWhen;
  /** Off: customers are not asked to confirm it. What items carry still shows on them. */
  on: boolean;
  locked: boolean;
  /** Whether and when it is asked is not the owner's to choose (DAN-309). The cloud decides that. */
  askFixed: boolean;
};

/** A group as the form holds it: one not yet saved has no id, and neither has a new entry. */
export type GroupDraft = Omit<ConstraintGroup, "id" | "entries"> & { id: string | null; entries: (Omit<ConstraintEntry, "id"> & { id: string | null })[] };

export const ALLERGENS_GROUP = "allergens";
/** Dan's own group for what is sold only to people aged 18 or over (DAN-296). */
export const AGE_GROUP = "age";
export const MAX_GROUPS = 10;
export const MAX_ENTRIES = 30;
export const MAX_NAME = 40;
export const MAX_SENTENCE = 200;

/** The fourteen by the names UK law gives them, English then Chinese, as the cloud sends them (DAN-309). */
const ALLERGEN_NAMES: Record<Allergen, readonly [string, string]> = {
  celery: ["Celery", "芹菜"],
  gluten: ["Cereals containing gluten", "含麩質穀物"],
  crustaceans: ["Crustaceans", "甲殼類"],
  eggs: ["Eggs", "蛋"],
  fish: ["Fish", "魚"],
  lupin: ["Lupin", "羽扇豆"],
  milk: ["Milk", "奶"],
  molluscs: ["Molluscs", "軟體動物"],
  mustard: ["Mustard", "芥末"],
  nuts: ["Nuts", "堅果"],
  peanuts: ["Peanuts", "花生"],
  sesame: ["Sesame", "芝麻"],
  soya: ["Soya", "大豆"],
  sulphites: ["Sulphur dioxide and sulphites", "二氧化硫及亞硫酸鹽"],
};

/** The allergens group, as every shop has it. Used where the server does not send it (the demo, a server from before). */
export function allergensGroup(on: boolean, ask: AskWhen = "every_order"): ConstraintGroup {
  return {
    id: ALLERGENS_GROUP,
    nameEn: "Allergens",
    nameZh: "致敏原",
    entries: ALLERGENS.map((allergen) => ({ id: allergen, nameEn: ALLERGEN_NAMES[allergen][0], nameZh: ALLERGEN_NAMES[allergen][1] })),
    confirmEn: "I have checked the allergens. If I have an allergy, I will call the shop before ordering.",
    confirmZh: "我已查看致敏原。如有過敏，我會在點餐前致電店舖。",
    ask,
    on,
    locked: true,
    askFixed: false,
  };
}

export const refOf = (group: string, entry: string) => `${group}/${entry}`;
const groupOf = (ref: string) => ref.slice(0, Math.max(0, ref.indexOf("/")));

/** Everything an item or a choice carries. One from before constraints has its allergens only. */
export function carried(thing: { constraints?: string[] | null; allergens?: Allergen[] | null }): string[] {
  const all = [...(thing.allergens ?? []).map((allergen) => refOf(ALLERGENS_GROUP, allergen)), ...(thing.constraints ?? [])];
  return [...new Set(all)];
}

/**
 * Whether an item's or a choice's allergens are filled in (DAN-211, text 55):
 * it lists one, or the owner said that it has none of the 14. Nothing turns
 * into "none" by itself.
 */
export function allergensFilled(thing: { constraints?: string[] | null; allergens?: Allergen[] | null; noAllergens?: boolean | null }): boolean {
  return thing.noAllergens === true || allergensOf(carried(thing)).length > 0;
}

type BlankCheck = { number: number; kind?: "item" | "set"; includes?: { number: number }[]; constraints?: string[] | null; allergens?: Allergen[] | null; noAllergens?: boolean | null };

/**
 * The items whose allergens are not filled in (DAN-211, text 55): none
 * listed, and the owner has not said "none of the 14". A set meal takes over
 * what its parts say, so it is blank only while it says nothing itself and a
 * part is blank (or it has no parts).
 */
export function blankAllergens<T extends BlankCheck>(items: T[]): T[] {
  const byNumber = new Map(items.map((item) => [item.number, item]));
  return items.filter((item) => {
    if (allergensFilled(item)) return false;
    if (item.kind !== "set" || !item.includes?.length) return true;
    return item.includes.some((part) => {
      const dish = byNumber.get(part.number);
      return !dish || !allergensFilled(dish);
    });
  });
}

type LabelCheck = { readyPacked?: boolean; labelText?: string };

/** The items that come ready packed and whose label has no words yet (DAN-311). */
export function blankLabels<T extends LabelCheck>(items: T[]): T[] {
  return items.filter((item) => item.readyPacked === true && !item.labelText?.trim());
}

/** What is carried without its allergens: what is left when the owner says "none of the 14". */
export function withoutAllergens(refs: string[]): string[] {
  return refs.filter((ref) => !ref.startsWith(`${ALLERGENS_GROUP}/`));
}

/** The allergens among what is carried: the older field, kept in step. */
export function allergensOf(refs: string[]): Allergen[] {
  return refs
    .filter((ref) => groupOf(ref) === ALLERGENS_GROUP)
    .map((ref) => ref.slice(ALLERGENS_GROUP.length + 1) as Allergen)
    .filter((allergen) => ALLERGENS.includes(allergen));
}

export const nameOf = (named: { nameEn: string; nameZh: string }, locale: string) => (locale === "zh-Hant" ? named.nameZh || named.nameEn : named.nameEn || named.nameZh);

/** The names of what is carried, in the groups' order. What no group has any more is left out. */
export function labels(refs: string[], groups: ConstraintGroup[], locale: string): string[] {
  const held = new Set(refs);
  return groups.flatMap((group) => group.entries.filter((entry) => held.has(refOf(group.id, entry.id))).map((entry) => nameOf(entry, locale)));
}

/** Only what one of the groups has. */
export function known(refs: string[], groups: ConstraintGroup[]): string[] {
  const all = new Set(groups.flatMap((group) => group.entries.map((entry) => refOf(group.id, entry.id))));
  return refs.filter((ref) => all.has(ref));
}

/** What the server sent, made whole: allergens first, always there (on, when the server left them out). */
export function normalizeGroups(raw: unknown): ConstraintGroup[] {
  const list = Array.isArray(raw) ? (raw as Partial<ConstraintGroup>[]) : [];
  const groups = list
    .filter((group) => typeof group?.id === "string" && group.id)
    .map(
      (group): ConstraintGroup => ({
        id: group.id as string,
        nameEn: group.nameEn ?? "",
        nameZh: group.nameZh ?? "",
        entries: (group.entries ?? []).filter((entry) => typeof entry?.id === "string").map((entry) => ({ id: entry.id, nameEn: entry.nameEn ?? "", nameZh: entry.nameZh ?? "" })),
        confirmEn: group.confirmEn ?? "",
        confirmZh: group.confirmZh ?? "",
        ask: group.ask === "when_tagged" ? "when_tagged" : "every_order",
        on: group.on !== false,
        locked: group.locked === true,
        askFixed: group.askFixed === true,
      }),
    );
  if (groups.some((group) => group.id === ALLERGENS_GROUP)) return groups;
  return [allergensGroup(true), ...groups];
}

/** A group as the form shows it. A Chinese box that only repeats the English is shown empty, as it was typed. */
export function draftOf(group: ConstraintGroup): GroupDraft {
  if (group.locked) return { ...group, entries: group.entries.map((entry) => ({ ...entry })) };
  const zh = (en: string, other: string) => (other === en ? "" : other);
  return {
    ...group,
    nameZh: zh(group.nameEn, group.nameZh),
    confirmZh: zh(group.confirmEn, group.confirmZh),
    entries: group.entries.map((entry) => ({ ...entry, nameZh: zh(entry.nameEn, entry.nameZh) })),
  };
}
export const newDraft = (): GroupDraft => ({ id: null, nameEn: "", nameZh: "", entries: [{ id: null, nameEn: "", nameZh: "" }], confirmEn: "", confirmZh: "", ask: "when_tagged", on: true, locked: false, askFixed: false });

/** What is wrong with a group before it is sent, as the server would say it; null when nothing is. */
export type GroupProblem = "name" | "entry_name" | "sentence" | "entries" | "too_many_entries";
export function problemOf(draft: GroupDraft): GroupProblem | null {
  const blank = (en: string, zh: string) => !en.trim() && !zh.trim();
  if (blank(draft.nameEn, draft.nameZh)) return "name";
  if (draft.entries.length > MAX_ENTRIES) return "too_many_entries";
  if (draft.entries.some((entry) => blank(entry.nameEn, entry.nameZh))) return "entry_name";
  if (blank(draft.confirmEn, draft.confirmZh)) return "sentence";
  if (draft.ask === "when_tagged" && draft.entries.length === 0) return "entries";
  return null;
}

/** A group with nothing for the owner to say: fixed, and not the allergens of a shop that may choose whether they are asked. */
export const isFixed = (draft: Pick<GroupDraft, "id" | "locked" | "askFixed">) => draft.askFixed || (draft.locked && draft.id !== ALLERGENS_GROUP);
/** A group the owner made, or is making. */
export const isOwn = (draft: Pick<GroupDraft, "id" | "locked">) => !draft.locked && draft.id !== ALLERGENS_GROUP;

/** The groups as they are sent: the allergens group says only whether and when it is asked, and a fixed one is left out. */
export function groupsInput(drafts: GroupDraft[]) {
  return drafts.filter((draft) => !isFixed(draft)).map((draft) =>
    draft.id === ALLERGENS_GROUP
      ? { id: ALLERGENS_GROUP, ask: draft.ask, on: draft.on }
      : {
          id: draft.id,
          nameEn: draft.nameEn.trim(),
          nameZh: draft.nameZh.trim(),
          entries: draft.entries.map((entry) => ({ id: entry.id, nameEn: entry.nameEn.trim(), nameZh: entry.nameZh.trim() })),
          confirmEn: draft.confirmEn.trim(),
          confirmZh: draft.confirmZh.trim(),
          ask: draft.ask,
          on: draft.on,
        },
  );
}

const shortId = (prefix: string) => `${prefix}${crypto.randomUUID().replaceAll("-", "").slice(0, 8)}`;
const both = (en: string, zh: string): [string, string] => {
  const [a, b] = [en.trim().replace(/\s+/g, " "), zh.trim().replace(/\s+/g, " ")];
  return [a || b, b || a];
};

/**
 * The owner's groups as they will be kept, by the cloud's rule (the demo
 * keeps them in this browser). An id the shop had is kept, so items stay
 * tagged; anything else is new. Returns the own groups, and what was said of
 * allergens.
 */
export function checkGroups(drafts: GroupDraft[], before: ConstraintGroup[]): { own: ConstraintGroup[]; allergens: { on: boolean; ask: AskWhen } | null } {
  const own: ConstraintGroup[] = [];
  let allergens: { on: boolean; ask: AskWhen } | null = null;
  for (const draft of drafts) {
    if (isFixed(draft)) continue;
    if (draft.id === ALLERGENS_GROUP) {
      allergens = { on: draft.on, ask: draft.ask };
      continue;
    }
    if (own.length >= MAX_GROUPS) throw new DanError("too_many_constraints", `A shop has up to ${MAX_GROUPS} groups of its own.`);
    const problem = problemOf(draft);
    if (problem === "name" || problem === "entry_name") throw new DanError("constraint_name", "Give each group and each entry a name.");
    if (problem === "too_many_entries") throw new DanError("too_many_constraints", `A group has up to ${MAX_ENTRIES} entries.`);
    if (problem === "sentence") throw new DanError("constraint_sentence", "Write the sentence the customer agrees to.");
    if (problem === "entries") throw new DanError("constraint_entries", "A group asked only when it applies needs at least one entry.");
    const [nameEn, nameZh] = both(draft.nameEn, draft.nameZh);
    const [confirmEn, confirmZh] = both(draft.confirmEn, draft.confirmZh);
    if ([nameEn, nameZh].some((name) => name.length > MAX_NAME)) throw new DanError("constraint_name", `A name is at most ${MAX_NAME} characters.`);
    if ([confirmEn, confirmZh].some((sentence) => sentence.length > MAX_SENTENCE)) throw new DanError("constraint_sentence", `The sentence is at most ${MAX_SENTENCE} characters.`);
    const was = before.find((group) => group.id === draft.id && !group.locked);
    own.push({
      id: was?.id ?? shortId("g-"),
      nameEn,
      nameZh,
      entries: draft.entries.map((entry) => {
        const [entryEn, entryZh] = both(entry.nameEn, entry.nameZh);
        if ([entryEn, entryZh].some((name) => name.length > MAX_NAME)) throw new DanError("constraint_name", `A name is at most ${MAX_NAME} characters.`);
        return { id: was?.entries.find((kept) => kept.id === entry.id)?.id ?? shortId("e-"), nameEn: entryEn, nameZh: entryZh };
      }),
      confirmEn,
      confirmZh,
      ask: draft.ask,
      on: draft.on,
      locked: false,
      askFixed: false,
    });
  }
  return { own, allergens };
}
