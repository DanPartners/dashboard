import { allergensFilled, allergensOf, carried } from "./constraints";
import { DanError } from "./errors";
import { formatPence, parsePoundsToPence } from "./format";
import { ALLERGENS, type Addon, type AddonLevel, type AppliedAddon, type Category, type MenuItem, type OptionGroup } from "./types";

/**
 * The shop's add-ons and an item's options: the server's checks, with its
 * codes, for the demo and for telling the owner what is wrong before a save.
 * How they turn into money is in ./pricing.ts.
 */

/** Extras on single items count too, so there is room for many. */
export const MAX_ADDONS = 100;
/** The most items or categories one add-on may name. */
export const MAX_ADDON_TARGETS = 100;
export const MAX_ADDON_NAME = 40;
/** The largest fixed amount, either way: £1,000. */
export const MAX_FIXED_PENCE = 100_000;
/** The largest percentage, either way: 100%, in hundredths of a percent. */
export const MAX_PERCENT = 10_000;
export const MAX_OPTION_GROUPS = 8;
export const MAX_OPTION_CHOICES = 20;
export const MAX_OPTION_NAME = 40;

const ID = /^[a-z0-9_-]{1,32}$/;

/** Two names tidied: one given alone is used for both. Null when there is none, or one is too long. */
function names(en: string, zh: string, limit: number): [string, string] | null {
  const a = en.trim();
  const b = zh.trim();
  if (!a && !b) return null;
  const pair: [string, string] = [a || b, b || a];
  return [...pair[0]].length > limit || [...pair[1]].length > limit ? null : pair;
}

/** The owner's add-ons checked and tidied. */
export function checkAddons(list: Addon[]): Addon[] {
  if (list.length > MAX_ADDONS) throw new DanError("addons_size", `Up to ${MAX_ADDONS} add-ons.`);
  const seen = new Set<string>();
  return list.map((addon) => {
    const id = addon.id.trim();
    if (!ID.test(id) || seen.has(id)) throw new DanError("addons_ids", "Each add-on needs its own id.");
    seen.add(id);
    const named = names(addon.nameEn, addon.nameZh, MAX_ADDON_NAME);
    if (!named) throw new DanError("addons_name", `Each add-on needs a name of up to ${MAX_ADDON_NAME} characters.`);
    // "dish" is what a demo saved in this browser before the rename called it.
    const scope = (addon.scope as string) === "item" || (addon.scope as string) === "dish" ? "item" : "bill";
    // Saved before levels, or by a server older than them: `item` meant every item.
    const level: AddonLevel = addon.level === "item" || addon.level === "category" ? addon.level : scope === "item" ? "category" : "bill";
    const targets = level === "bill" ? [] : [...new Set((addon.targets ?? []).map((target) => target.trim()).filter(Boolean))];
    if (targets.length > MAX_ADDON_TARGETS || (level === "item" && targets.length === 0)) {
      throw new DanError("addons_targets", `An extra on items needs its item, and up to ${MAX_ADDON_TARGETS} of them.`);
    }
    const kind = addon.kind === "percent" ? "percent" : "fixed";
    const limit = kind === "fixed" ? MAX_FIXED_PENCE : MAX_PERCENT;
    if (!Number.isInteger(addon.value) || addon.value === 0 || Math.abs(addon.value) > limit) {
      throw new DanError("addons_amount", "An add-on needs an amount: up to £1,000, or up to 100%, and not nothing.");
    }
    const required = Boolean(addon.required);
    const channels = addon.channels === "online" || addon.channels === "local" ? addon.channels : "both";
    // A cloud from before an extra's allergens says nothing of them, and neither does this (DAN-310).
    const says = addon.constraints !== undefined || addon.allergens !== undefined || addon.noAllergens !== undefined;
    const brings = says && bringsSomething({ level, value: addon.value }) ? carried(addon) : [];
    const allergens = allergensOf(brings);
    return {
      id,
      nameEn: named[0],
      nameZh: named[1],
      scope: level === "bill" ? "bill" : "item",
      level,
      targets,
      kind,
      value: addon.value,
      auto: startsTicked({ value: addon.value, auto: Boolean(addon.auto), required }),
      required,
      channels,
      ...(says ? { constraints: brings, allergens, noAllergens: addon.noAllergens === true && allergens.length === 0 && bringsSomething({ level, value: addon.value }) } : {}),
    } satisfies Addon;
  });
}

/**
 * Whether an add-on puts something on an item (DAN-310): an extra that costs
 * money does. Money off ("no egg") and a charge on the bill bring nothing, so
 * they have no allergens to fill in.
 */
export function bringsSomething(addon: Pick<Addon, "level" | "value">): boolean {
  return addon.level !== "bill" && addon.value > 0;
}

/**
 * The extras customers can add whose allergens are not filled in (DAN-310):
 * the ordering site names each one at the check, and on the order.
 */
export function blankExtras(all: Addon[]): Addon[] {
  return all.filter((addon) => addon.channels !== "local" && bringsSomething(addon) && !allergensFilled(addon));
}

/** The choices customers see whose allergens are not filled in, each with its item: "Large" alone does not say where to look. */
export function blankChoices<T extends { options?: OptionGroup[]; draft?: boolean }>(items: T[]): { item: T; choice: OptionGroup["choices"][number] }[] {
  return items.filter((item) => !item.draft).flatMap((item) => (item.options ?? []).flatMap((group) => group.choices.filter((choice) => !allergensFilled(choice)).map((choice) => ({ item, choice }))));
}

/**
 * Whether an add-on is ticked before anyone chooses: a required one always,
 * as it is always on, and a discount the owner set so. One that adds money
 * and can be refused never is (DAN-288): the customer has to choose it.
 */
export function startsTicked(addon: Pick<Addon, "value" | "auto" | "required">): boolean {
  return addon.required || (addon.auto && addon.value < 0);
}

/** What an order asks add-ons for: the bill, or one item. */
export type AddonOn = "bill" | Pick<MenuItem, "id" | "categoryId">;

/** Whether an add-on is on the bill, or on this item. */
export function isOn(addon: Addon, on: AddonOn): boolean {
  if (on === "bill") return addon.level === "bill";
  if (addon.level === "category") return addon.targets.length === 0 || addon.targets.includes(on.categoryId);
  return addon.level === "item" && addon.targets.includes(on.id);
}

/** The extras an item has of its own. */
export function itemExtras(all: Addon[], itemId: string): Addon[] {
  return all.filter((addon) => addon.level === "item" && addon.targets.includes(itemId));
}

/** The extras a category gives every item in it: its own, then the ones on every category. */
export function categoryExtras(all: Addon[], categoryId: string): Addon[] {
  return all.filter((addon) => addon.level === "category" && (addon.targets.length === 0 || addon.targets.includes(categoryId)));
}

/** The charges and discounts on the whole bill. */
export function billCharges(all: Addon[]): Addon[] {
  return all.filter((addon) => addon.level === "bill");
}

/** Refuses an add-on that names a category or an item the shop does not have. */
export function checkTargets(list: Addon[], categories: Pick<Category, "id">[], items: Pick<MenuItem, "id">[]): void {
  for (const addon of list) {
    const known = addon.level === "category" ? categories : addon.level === "item" ? items : [];
    if (!addon.targets.every((id) => known.some((entry) => entry.id === id))) {
      throw new DanError("addons_targets", `${addon.nameEn} is for an item or a category that is not in the catalog.`);
    }
  }
}

/**
 * Without the items and categories that are gone. An add-on left with none
 * of the ones it named goes too: it must not turn into an extra on every
 * category.
 */
export function pruneAddons(list: Addon[], categories: Pick<Category, "id">[], items: Pick<MenuItem, "id">[]): Addon[] {
  return list.flatMap((addon) => {
    if (addon.targets.length === 0) return [addon];
    const known = addon.level === "category" ? categories : addon.level === "item" ? items : [];
    const targets = addon.targets.filter((id) => known.some((entry) => entry.id === id));
    return targets.length === 0 ? [] : [{ ...addon, targets }];
  });
}

/** A saved list that cannot be read is treated as not there. */
export function normalizeAddons(value: unknown): Addon[] {
  if (!Array.isArray(value)) return [];
  try {
    return checkAddons(value as Addon[]);
  } catch {
    return [];
  }
}

/** An item's options checked and tidied: no way of choosing may take the item below nothing. */
export function checkOptions(item: Pick<MenuItem, "kind" | "pricePence">, groups: OptionGroup[]): OptionGroup[] {
  const bad = (message: string) => new DanError("bad_options", message);
  if (groups.length === 0) return [];
  if (item.kind === "set") throw bad("A set meal cannot have options.");
  if (groups.length > MAX_OPTION_GROUPS) throw bad("An item has up to 8 groups of options.");
  const ids = new Set<string>();
  // The least a customer could pay for the item, choosing to pay least.
  let least = item.pricePence;
  const tidy = groups.map((group) => {
    const id = group.id.trim();
    if (!ID.test(id) || ids.has(`group:${id}`)) throw bad("Each group of options needs its own id.");
    ids.add(`group:${id}`);
    const named = names(group.nameEn, group.nameZh, MAX_OPTION_NAME);
    if (!named) throw bad("Each group of options needs a name of up to 40 characters.");
    if (group.choices.length === 0 || group.choices.length > MAX_OPTION_CHOICES) throw bad("A group of options has 1 to 20 choices.");
    const kind = group.kind === "any" ? "any" : "one";
    const choices = group.choices.map((choice) => {
      const choiceId = choice.id.trim();
      if (!ID.test(choiceId) || ids.has(choiceId)) throw bad("Each choice needs its own id within the item.");
      ids.add(choiceId);
      const choiceNamed = names(choice.nameEn, choice.nameZh, MAX_OPTION_NAME);
      if (!choiceNamed) throw bad("Each choice needs a name of up to 40 characters.");
      if (!Number.isInteger(choice.pricePence) || Math.abs(choice.pricePence) > 100_000) throw bad("Check the price of each choice.");
      // What it carries from the shop's groups of constraints (DAN-69) says its allergens too.
      const constraints = choice.constraints ? [...new Set(choice.constraints)] : null;
      const allergens = constraints ? allergensOf(constraints) : [...new Set(choice.allergens ?? [])];
      if (allergens.some((allergen) => !ALLERGENS.includes(allergen))) throw bad("Unknown allergen.");
      return { id: choiceId, nameEn: choiceNamed[0], nameZh: choiceNamed[1], pricePence: choice.pricePence, allergens, ...(constraints ? { constraints } : {}) };
    });
    const prices = choices.map((choice) => choice.pricePence);
    // One must be chosen: the cheapest of them. Any may be chosen: every one that takes money off.
    least += kind === "one" ? Math.min(...prices) : prices.filter((pence) => pence < 0).reduce((sum, pence) => sum + pence, 0);
    return { id, nameEn: named[0], nameZh: named[1], kind, choices } satisfies OptionGroup;
  });
  if (least < 0) throw bad("Those options could take the item below nothing. Raise the price or change the choices.");
  return tidy;
}

/** A new id from a name: lowercase letters, digits and hyphens, and not one already used. */
export function newId(name: string, taken: string[], fallback: string): string {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24)
      .replace(/-+$/g, "") || fallback;
  if (!taken.includes(base)) return base;
  for (let n = 2; n < 200; n += 1) if (!taken.includes(`${base}-${n}`)) return `${base}-${n}`;
  return `${base}-${Date.now().toString(36)}`;
}

/** An amount that may take off: "£1.20", "−£2.00", with a true minus, as wide as the plus (DAN-300). */
export function signedPence(pence: number): string {
  return pence < 0 ? `−${formatPence(-pence)}` : formatPence(pence);
}

/** A price change as a menu shows it: "+£1.50", "−£0.50", and nothing for no change. */
export function plusPence(pence: number): string {
  return pence === 0 ? "" : pence < 0 ? `−${formatPence(-pence)}` : `+${formatPence(pence)}`;
}

/** A percentage in hundredths, as people write it: 1000 is "10%", 1250 is "12.5%". */
export function percentText(value: number): string {
  return `${Number((Math.abs(value) / 100).toFixed(2))}%`;
}

/** What the Menu page's card says about a charge beside its amount (DAN-177). */
/**
 * An amount as the owner typed it (DAN-211, text 88). A sign says which kind
 * it is, whatever the box "Amount is" says: "10%" and "１０ ％" are ten per
 * cent, "£1.50" is a sum. `kind` is null when no sign was typed. `value` is in
 * the cloud's units (pence, or hundredths of a per cent), or null where it
 * cannot be read, is nothing, or is above £1,000 or 100%: "10p" and "150%".
 */
export function typedAmount(amount: string, chosen: Addon["kind"]): { kind: Addon["kind"]; signed: boolean; value: number | null } {
  const typed = amount.normalize("NFKC").replace(/\s/g, "");
  const percent = typed.endsWith("%");
  const pounds = typed.startsWith("£");
  const kind = percent && !pounds ? "percent" : pounds && !percent ? "fixed" : chosen;
  const figures = typed.replace(/^£/, "").replace(/%$/, "");
  let size: number | null = null;
  if (percent && pounds) size = null;
  else if (kind === "fixed") size = parsePoundsToPence(figures);
  else if (/^\d{1,3}([.,]\d{1,2})?$/.test(figures)) size = Math.round(Number(figures.replace(",", ".")) * 100);
  const limit = kind === "fixed" ? MAX_FIXED_PENCE : MAX_PERCENT;
  return { kind, signed: percent !== pounds, value: size === null || size <= 0 || size > limit ? null : size };
}

/**
 * Who meets a charge or a discount of the bill, for the line under its two
 * boxes (DAN-211, text 88). The words are the page's.
 */
export type AddonReach = "local" | "required" | "auto" | "choice";
export function reachOf(addon: Pick<Addon, "auto" | "required" | "channels">): AddonReach {
  if (addon.channels === "local") return "local";
  return addon.required ? "required" : addon.auto ? "auto" : "choice";
}

export type AddonNote = "required" | "auto" | "online" | "local";

/**
 * How a charge or discount is used, in a word or two each: required (which is
 * ticked by default too, so says so once) or ticked by default, then where it
 * is used when that is not everywhere.
 */
export function addonNotes(addon: Pick<Addon, "required" | "auto" | "channels">): AddonNote[] {
  const notes: AddonNote[] = [];
  if (addon.required) notes.push("required");
  else if (addon.auto) notes.push("auto");
  if (addon.channels !== "both") notes.push(addon.channels);
  return notes;
}

/** An add-on's own amount, before it is applied: "+10%", "−£1.00", "+£0.10". */
export function amountLabel(addon: Pick<Addon | AppliedAddon, "kind" | "value">): string {
  const sign = addon.value < 0 ? "−" : "+";
  return addon.kind === "percent" ? `${sign}${percentText(addon.value)}` : `${sign}${formatPence(Math.abs(addon.value))}`;
}
