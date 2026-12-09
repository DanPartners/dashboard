import { graphql } from "./graphql-client";
import type { CopyKey } from "./i18n";

/**
 * Menu names in more languages (RK, 9 Dec 2026, DAN-137), on Dan Pro. The
 * owner switches on any of Dan's ten languages, has the names translated
 * with DeepL (Dan's account, at Dan's cost), changes any of them, and
 * publishes. Only names: sections, items, options, choices and add-ons.
 * Guests pick the language on the ordering site; its own words stay English.
 *
 * A translation is kept for a name, not a place: "Large" is translated once
 * wherever it is. A name the owner typed is theirs, and translating again
 * leaves it unless they tick Replace my edits. A name changed later on the
 * menu is a new name, shown to guests in English until one is published.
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
export type MenuNameBy = "auto" | "owner";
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
  /** DeepL is set up for this shop. */
  canTranslate: boolean;
  usedThisMonth: number;
  monthlyLimit: number;
};

export type MenuTranslation = { translated: number; keptEdits: number; untranslated: number; characters: number; names: MenuNames };

type Cloud = { url: string; token: string };

const SETTINGS = "languages offered canTranslate usedThisMonth monthlyLimit progress { language names published drafts missing }";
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

/** Owner only. Dan Pro. `keys` null: every name with no translation yet. */
export async function translateMenuNames(cloud: Cloud, language: MenuLanguage, keys: string[] | null, replaceEdits: boolean): Promise<MenuTranslation> {
  const data = await graphql<{ translateMenuNames: MenuTranslation }>(
    cloud.url,
    `mutation($l: MenuLanguage!, $k: [String!], $r: Boolean!) { translateMenuNames(language: $l, keys: $k, replaceEdits: $r) { translated keptEdits untranslated characters names { ${NAMES} } } }`,
    { l: language, k: keys, r: replaceEdits },
    { token: cloud.token },
  );
  return data.translateMenuNames;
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

/** A language code from the activity log ("ja"), named in the dashboard's language. */
export function languageWords(code: string, t: (key: CopyKey) => string): string {
  return (MENU_LANGUAGES as readonly string[]).includes(code) ? t(LANGUAGE_NAME[code as MenuLanguage]) : code;
}

/** Characters, with thousands marked: 12,345. */
export function characters(count: number): string {
  return count.toLocaleString("en-GB");
}
