"use client";

import { useSyncExternalStore } from "react";
import type { ShopTemplate } from "./cloud";
import { getServerSnapshot, getSnapshot, subscribe, type Locale } from "./storage";

/**
 * The shop's own words (DAN-56). One system serves every kind of shop, so the
 * words people see (Menu or Shop, Dish or Product) follow the shop's business
 * type, and the owner can change them. The server sends them with
 * `words`; this file holds their shape, the two business types' own words, and
 * how copy with placeholders (`{item}`, `{Catalog}`, ...) is filled from them.
 */

export type Words = {
  catalogEn: string;
  catalogZh: string;
  itemEn: string;
  itemZh: string;
  itemsEn: string;
  itemsZh: string;
  preparingEn: string;
  preparingZh: string;
  /** Customers confirm the allergens before they order. */
  allergenCheck: boolean;
  /** The owner changed something from the business type's. */
  custom: boolean;
};

/** What the owner can change; a word left out is unchanged, an empty one goes back to the business type's. */
export type WordsInput = Partial<Omit<Words, "custom">>;

/** The fields of `Words` that are words (not the switch). */
export const WORD_FIELDS = [
  "catalogEn",
  "catalogZh",
  "itemEn",
  "itemZh",
  "itemsEn",
  "itemsZh",
  "preparingEn",
  "preparingZh",
] as const;
export type WordField = (typeof WORD_FIELDS)[number];

/** The longest a word may be (the server refuses a longer one: `word_too_long`). */
export const MAX_WORD = 30;

export const RESTAURANT_WORDS: Words = {
  catalogEn: "Menu",
  catalogZh: "餐牌",
  itemEn: "Dish",
  itemZh: "菜式",
  itemsEn: "Dishes",
  itemsZh: "菜式",
  preparingEn: "Being cooked",
  preparingZh: "製作中",
  allergenCheck: true,
  custom: false,
};

export const ONLINE_SHOP_WORDS: Words = {
  catalogEn: "Shop",
  catalogZh: "商店",
  itemEn: "Product",
  itemZh: "產品",
  itemsEn: "Products",
  itemsZh: "產品",
  preparingEn: "Being packed",
  preparingZh: "包裝中",
  allergenCheck: false,
  custom: false,
};

/** A business type's own words. What an older shop server, which has none, is taken to use. */
export function wordsForTemplate(template: ShopTemplate | null | undefined): Words {
  return template === "online_shop" ? ONLINE_SHOP_WORDS : RESTAURANT_WORDS;
}

/**
 * Words as sent, made safe to use: a word that is missing or blank is the
 * fallback's (the restaurant's unless said otherwise), so copy never shows a hole.
 */
export function normalizeWords(raw: Partial<Words> | null | undefined, fallback: Words = RESTAURANT_WORDS): Words {
  const out: Words = { ...fallback };
  if (!raw) return out;
  for (const field of WORD_FIELDS) {
    const value = raw[field];
    if (typeof value === "string" && value.trim()) out[field] = value.trim();
  }
  out.allergenCheck = typeof raw.allergenCheck === "boolean" ? raw.allergenCheck : fallback.allergenCheck;
  out.custom = raw.custom === true;
  return out;
}

/**
 * What the boxes in the owner's editor start with: only the words the owner
 * changed. A word that is the business type's own is left empty, and the
 * type's word shows as the placeholder.
 */
export function startingBoxes(words: Words, type: Words): Record<WordField, string> {
  const boxes = {} as Record<WordField, string>;
  for (const field of WORD_FIELDS) boxes[field] = words[field] === type[field] ? "" : words[field];
  return boxes;
}

/**
 * The change to send: only what is different from how the editor started, so
 * saving never turns the business type's own words into the owner's. A box
 * emptied is sent empty, which takes the business type's word back.
 */
export function wordsChange(start: Record<WordField, string>, boxes: Record<WordField, string>, allergenStart: boolean, allergen: boolean): WordsInput {
  const change: WordsInput = {};
  for (const field of WORD_FIELDS) {
    const next = boxes[field].trim();
    if (next !== start[field].trim()) change[field] = next;
  }
  if (allergen !== allergenStart) change.allergenCheck = allergen;
  return change;
}

const PLACEHOLDER = /\{(catalog|item|items|preparing|Catalog|Item|Items|Preparing)(?::(en|zh))?\}/g;

/**
 * Fills the placeholders in a piece of copy from the shop's words.
 *
 * - `{item}`, `{items}`, `{catalog}`, `{preparing}`: the word in the current language.
 *   In English it is lower-cased, for the middle of a sentence ("Add dish").
 * - `{Item}`, `{Items}`, `{Catalog}`, `{Preparing}`: for the start of a sentence or a title.
 *   In English the first letter is a capital; the rest is as the owner typed it.
 * - `{item:zh}`, `{Catalog:en}`: the word in that language instead, for the small gloss
 *   that shows the other language beside a title.
 *
 * Chinese has no case, so it is left exactly as typed. A word that is missing
 * falls back to the restaurant's. Text without placeholders comes back unchanged.
 */
export function fillWords(copy: string, words: Partial<Words> | null | undefined, locale: Locale): string {
  if (!copy.includes("{")) return copy;
  const shown = normalizeWords(words);
  return copy.replace(PLACEHOLDER, (_match, name: string, language: "en" | "zh" | undefined) => {
    const base = name.toLowerCase();
    const wanted = language ?? (locale === "zh-Hant" ? "zh" : "en");
    const word = shown[`${base}${wanted === "zh" ? "Zh" : "En"}` as WordField];
    if (wanted === "zh") return word;
    return name === base ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1);
  });
}

// ------------------------------------------------------------------ the words in use

/*
 * The words of the shop the dashboard is showing, read outside the shop's own
 * context so `t` can fill copy anywhere (the sign-in screen included, where
 * there is no shop and the restaurant's words are used). The shop context
 * puts them here as it loads and as they change.
 */
let current: Words = RESTAURANT_WORDS;
const listeners = new Set<() => void>();

export function getWords(): Words {
  return current;
}

/** Sets the words in use; `null` (no shop) is the restaurant's. */
export function setWordsInUse(next: Words | null) {
  const words = next ?? RESTAURANT_WORDS;
  if (JSON.stringify(words) === JSON.stringify(current)) return;
  current = words;
  for (const listener of listeners) listener();
}

export function subscribeWords(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const serverWords = () => RESTAURANT_WORDS;

/** The words in use, as they come from the server. Changes re-render the caller. */
export function useShopWords(): Words {
  return useSyncExternalStore(subscribeWords, getWords, serverWords);
}

/** The shop's words in the current language, ready to put in copy and labels. */
export type LocaleWords = {
  /** What the shop calls everything it sells: "Menu", "Shop". */
  catalog: string;
  /** One thing it sells: "Dish", "Product". */
  item: string;
  /** More than one: "Dishes", "Products". */
  items: string;
  /** What an order is going through before it is ready: "Being cooked". */
  preparing: string;
  allergenCheck: boolean;
  /** Every word in both languages, as the server has them. */
  all: Words;
};

export function wordsIn(words: Words, locale: Locale): LocaleWords {
  const suffix = locale === "zh-Hant" ? "Zh" : "En";
  return {
    catalog: words[`catalog${suffix}`],
    item: words[`item${suffix}`],
    items: words[`items${suffix}`],
    preparing: words[`preparing${suffix}`],
    allergenCheck: words.allergenCheck,
    all: words,
  };
}

/** The shop's words in the language being shown. */
export function useWords(): LocaleWords {
  const words = useShopWords();
  const locale = useSyncExternalStore(subscribe, () => getSnapshot().locale, () => getServerSnapshot().locale);
  return wordsIn(words, locale);
}
