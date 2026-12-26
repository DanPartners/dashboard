import { graphql } from "./graphql-client";
import type { CopyKey } from "./i18n";

/**
 * Menu names in more languages (RK, 9 Dec 2026, DAN-137), on Dan Pro. The
 * owner switches on any of Dan's ten languages, checks the names, changes
 * any of them, and publishes. Only names: sections, items, options, choices
 * and add-ons. Guests pick the language on the ordering site; its own words
 * stay English.
 *
 * Who translates (RK, 10 Dec 2026): Dan, when the shop gives Dan its menu,
 * with Dan's own tools. Dan's translations arrive as drafts ("From Dan") for
 * the owner to publish; nothing is paid per shop. Simplified Chinese can also
 * be filled here from the shop's Chinese names, in the cloud. The owner can
 * type any name.
 *
 * A translation is kept for a name, not a place: "Large" is translated once
 * wherever it is. A name the owner typed is theirs: Dan leaves it unless the
 * owner asks. A name changed later on the menu is a new name, shown to
 * guests in English until one is published.
 *
 * Not part of DanClient: the names are the cloud's, like the kitchen.
 */

export const MENU_LANGUAGES = ["zh_hans", "ja", "ko", "es", "fr", "de", "it", "pt", "pl", "ro"] as const;
export type MenuLanguage = (typeof MENU_LANGUAGES)[number];

/** Each language's name in itself, as guests see it on the ordering site. */
export const OWN_NAME: Record<MenuLanguage, string> = {
  zh_hans: "简体中文",
  ja: "日本語",
  ko: "한국어",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  it: "Italiano",
  pt: "Português",
  pl: "Polski",
  ro: "Română",
};

/** Each language's name in the dashboard's language. */
export const LANGUAGE_NAME: Record<MenuLanguage, CopyKey> = {
  zh_hans: "langZhHans",
  ja: "langJa",
  ko: "langKo",
  es: "langEs",
  fr: "langFr",
  de: "langDe",
  it: "langIt",
  pt: "langPt",
  pl: "langPl",
  ro: "langRo",
};

/** The longest name the owner may type, as the cloud allows. */
export const MAX_MENU_NAME = 80;

export type MenuNameKind = "category" | "item" | "option_group" | "choice" | "addon";
/** Who wrote a name: filled from the Chinese name, the owner, or Dan. */
export type MenuNameBy = "auto" | "owner" | "dan";
export type MenuNameStatus = "missing" | "draft" | "published";

export type MenuNamePlace = { kind: MenuNameKind; itemNumber: number | null };

export type MenuName = {
  /** Which name: given back to change it. */
  key: string;
  /** The shop's name it is translated from. */
  text: string;
  /** `text` is the shop's Chinese name, not its English one. */
  fromChinese: boolean;
  /** Where it is on the menu: at most three of them. */
  places: MenuNamePlace[];
  /** How many places have it. */
  uses: number;
  /** What guests see. */
  live: string | null;
  /** A change not yet published: "" when the published one goes. */
  draft: string | null;
  by: MenuNameBy | null;
  status: MenuNameStatus;
};

export type MenuNames = { language: MenuLanguage; names: MenuName[]; drafts: number };

export type MenuLanguageProgress = { language: MenuLanguage; names: number; published: number; drafts: number; missing: number };

export type MenuLanguageSettings = {
  /** Switched on, in Dan's order. */
  languages: MenuLanguage[];
  /** What guests can choose now: switched on, with a published name. */
  offered: MenuLanguage[];
  progress: MenuLanguageProgress[];
};

/** What filling Simplified Chinese did: `untranslated` have no Chinese name to fill from. */
export type MenuTranslation = { translated: number; untranslated: number; names: MenuNames };

type Cloud = { url: string; token: string };

const SETTINGS = "languages offered progress { language names published drafts missing }";
const NAME = "key text fromChinese places { kind itemNumber } uses live draft by status";
const NAMES = `language drafts names { ${NAME} }`;

export async function getMenuLanguages(cloud: Cloud): Promise<MenuLanguageSettings> {
  return (await graphql<{ menuLanguages: MenuLanguageSettings }>(cloud.url, `query { menuLanguages { ${SETTINGS} } }`, {}, { token: cloud.token })).menuLanguages;
}

/** Owner only. Dan Pro. */
export async function setMenuLanguages(cloud: Cloud, languages: MenuLanguage[]): Promise<MenuLanguageSettings> {
  const data = await graphql<{ setMenuLanguages: MenuLanguageSettings }>(cloud.url, `mutation($l: [MenuLanguage!]!) { setMenuLanguages(languages: $l) { ${SETTINGS} } }`, { l: languages }, { token: cloud.token });
  return data.setMenuLanguages;
}

export async function getMenuNames(cloud: Cloud, language: MenuLanguage): Promise<MenuNames> {
  return (await graphql<{ menuNames: MenuNames }>(cloud.url, `query($l: MenuLanguage!) { menuNames(language: $l) { ${NAMES} } }`, { l: language }, { token: cloud.token })).menuNames;
}

/**
 * Owner only. Dan Pro. Writes each Chinese name with no Simplified Chinese
 * yet in Simplified characters, as drafts, in the cloud. Free, and nothing
 * leaves the cloud.
 */
export async function fillSimplifiedChinese(cloud: Cloud): Promise<MenuTranslation> {
  const data = await graphql<{ fillSimplifiedChinese: MenuTranslation }>(cloud.url, `mutation { fillSimplifiedChinese { translated untranslated names { ${NAMES} } } }`, {}, { token: cloud.token });
  return data.fillSimplifiedChinese;
}

/** Owner only. Dan Pro. "" removes the name when published. */
export async function setMenuName(cloud: Cloud, language: MenuLanguage, key: string, name: string): Promise<MenuName> {
  const data = await graphql<{ setMenuName: MenuName }>(cloud.url, `mutation($l: MenuLanguage!, $k: String!, $n: String!) { setMenuName(language: $l, key: $k, name: $n) { ${NAME} } }`, { l: language, k: key, n: name.trim() }, { token: cloud.token });
  return data.setMenuName;
}

/** Owner only. Dan Pro. */
export async function publishMenuNames(cloud: Cloud, language: MenuLanguage): Promise<MenuNames> {
  return (await graphql<{ publishMenuNames: MenuNames }>(cloud.url, `mutation($l: MenuLanguage!) { publishMenuNames(language: $l) { ${NAMES} } }`, { l: language }, { token: cloud.token })).publishMenuNames;
}

/** Owner only. Dan Pro. */
export async function discardMenuNames(cloud: Cloud, language: MenuLanguage): Promise<MenuNames> {
  return (await graphql<{ discardMenuNames: MenuNames }>(cloud.url, `mutation($l: MenuLanguage!) { discardMenuNames(language: $l) { ${NAMES} } }`, { l: language }, { token: cloud.token })).discardMenuNames;
}

/** What the owner sees in a name's field: the draft, or what guests see. */
export function shownName(name: MenuName): string {
  return name.draft ?? name.live ?? "";
}

export type NameFilter = "all" | "missing" | "draft" | "published";

export function filterNames(names: MenuName[], filter: NameFilter): MenuName[] {
  return filter === "all" ? names : names.filter((name) => name.status === filter);
}

/** Dan's translations waiting for the owner to check and publish. */
export function danDrafts(list: MenuNames): number {
  return list.names.filter((name) => name.status === "draft" && name.by === "dan").length;
}

/** Puts a name the owner changed back into the list, and counts the drafts again. */
export function withName(list: MenuNames, changed: MenuName): MenuNames {
  const names = list.names.map((name) => (name.key === changed.key ? { ...name, ...changed } : name));
  return { ...list, names, drafts: names.filter((name) => name.status === "draft").length };
}

/** Where a name is, in a few words: "Item 81", "Option on 81", "Section". */
export function placeWords(place: MenuNamePlace, t: (key: CopyKey) => string): string {
  const number = place.itemNumber == null ? "" : String(place.itemNumber);
  switch (place.kind) {
    case "category":
      return t("langPlaceCategory");
    case "item":
      return t("langPlaceItem").replace("{n}", number);
    case "option_group":
      return t("langPlaceOption").replace("{n}", number);
    case "choice":
      return t("langPlaceChoice").replace("{n}", number);
    case "addon":
      return t("langPlaceAddon");
  }
}

/** Every place a name is, the rest counted: "Item 81, Item 82 and 3 more". */
export function placesWords(name: MenuName, t: (key: CopyKey) => string): string {
  const shown = name.places.map((place) => placeWords(place, t)).join(", ");
  const more = name.uses - name.places.length;
  return more > 0 ? `${shown} ${t("langPlacesMore").replace("{n}", String(more))}` : shown;
}

type Named = { nameEn: string; nameZh: string };
/** An item as far as its names go: its own, its options' and their choices'. */
export type NamedItem = Named & { options?: (Named & { choices: Named[] })[] };

/** Every name on an item, as the cloud keeps it: one name alone is used for both languages. */
function itemNames(item: NamedItem): string[] {
  const one = (entry: Named) => {
    const en = entry.nameEn.trim();
    const zh = entry.nameZh.trim();
    return `${en || zh}|${zh || en}`;
  };
  return [one(item), ...(item.options ?? []).flatMap((group) => [one(group), ...group.choices.map(one)])];
}

/**
 * A save that gives the menu a name it did not have (DAN-137): a new item,
 * or a renamed item, option or choice. Dan translates once, at setup, so the
 * owner types these in each language. A price, photo or description is not a
 * name; nor is an option taken away.
 */
export function newNames(before: NamedItem | null, after: NamedItem): boolean {
  if (!before) return true;
  const had = new Set(itemNames(before));
  return itemNames(after).some((name) => !had.has(name));
}

/** The languages switched on that still have names to type, in Dan's order. */
export function languagesMissing(settings: MenuLanguageSettings): MenuLanguage[] {
  return settings.languages.filter((code) => (settings.progress.find((entry) => entry.language === code)?.missing ?? 0) > 0);
}

/** A language code from the activity log ("ja"), named in the dashboard's language. */
export function languageWords(code: string, t: (key: CopyKey) => string): string {
  return (MENU_LANGUAGES as readonly string[]).includes(code) ? t(LANGUAGE_NAME[code as MenuLanguage]) : code;
}

/**
 * Before Publish, Discard and the filling do their work (DAN-211, text 89):
 * waits until every name that is being saved has been answered, then tries
 * once more each name that did not save. Gives the key of the first name
 * that is still not saved, or null when every box on the page is saved. A
 * name is saved when its box is left, and pressing a button is what leaves
 * it: without this the two leave the page in the same moment.
 */
export async function settleNames(
  saving: () => Promise<boolean>[],
  unsaved: () => [key: string, value: string][],
  retry: (key: string, value: string) => Promise<boolean>,
): Promise<string | null> {
  await Promise.all(saving());
  const left = unsaved();
  const again = await Promise.all(left.map(([key, value]) => retry(key, value)));
  const failed = again.indexOf(false);
  return failed < 0 ? null : left[failed][0];
}
