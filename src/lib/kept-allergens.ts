import { nameOf } from "./constraints";
import { copyFor, type CopyKey } from "./i18n";
import type { KeptAllergens, OrderLine } from "./types";

/**
 * What a line of an order says of its allergens (DAN-308), as the order kept
 * them when the line was put on: on the shop's own screens, for whoever hands
 * the food over, and on the ticket this device prints, which goes with the
 * food. A line that kept nothing says nothing: an order from before the cloud
 * kept them, or a shop that sells no food.
 */
type Line = Pick<OrderLine, "nameEn" | "nameZh" | "allergens">;
type Named = { nameEn: string; nameZh: string };
type PaperLocale = "en" | "zh-Hant";

const isChinese = (locale: string) => locale === "zh-Hant";
const listOf = (named: Named[], locale: string) => named.map((one) => nameOf(one, locale)).join(isChinese(locale) ? "、" : ", ");
const fill = (words: string, names: string) => words.replace("{names}", () => names);

/** Nothing is listed, and what has nothing filled in is the item itself, whose name stands above the words already. */
const wholeLine = (line: Line, kept: KeptAllergens) =>
  kept.listed.length === 0 && kept.notGivenFor.length === 1 && kept.notGivenFor[0].nameEn === line.nameEn && kept.notGivenFor[0].nameZh === line.nameZh;

/** The words under a line on a screen, in the reader's language. `blank`: something on the line has nothing filled in. */
export function allergenNote(line: Line, t: (key: CopyKey) => string, locale: string): { text: string; blank: boolean } | null {
  const kept = line.allergens;
  if (!kept) return null;
  const listed = kept.listed.length > 0 ? fill(t("keptListed"), listOf(kept.listed, locale)) : null;
  if (kept.notGivenFor.length === 0) return { text: listed ?? t("keptNone"), blank: false };
  if (wholeLine(line, kept)) return { text: t("keptBlank"), blank: true };
  const blank = listOf(kept.notGivenFor, locale);
  return { text: listed ? `${listed}${isChinese(locale) ? "。" : ". "}${fill(t("keptBlankToo"), blank)}` : fill(t("keptBlankFor"), blank), blank: true };
}

/** One language of a line on paper, in the words of the cloud's own tickets. */
function paperWords(line: Line, kept: KeptAllergens, locale: PaperLocale): string {
  const said: string[] = [];
  if (kept.listed.length > 0) said.push(listOf(kept.listed, locale));
  if (wholeLine(line, kept)) said.push(copyFor(locale, "paperNotGiven"));
  else if (kept.notGivenFor.length > 0) said.push(fill(copyFor(locale, "paperNotGivenFor"), kept.notGivenFor.map((one) => nameOf(one, locale)).join(isChinese(locale) ? "」、「" : ", ")));
  if (said.length === 0) said.push(copyFor(locale, "paperNone"));
  return fill(copyFor(locale, "keptListed"), said.join(isChinese(locale) ? "。" : ". "));
}

/** The rows under a line on paper: English on every ticket, as the law asks, and the Chinese under it on a Chinese page. */
export function allergensOnPaper(line: Line, locale: string): string[] {
  const kept = line.allergens;
  if (!kept) return [];
  return [paperWords(line, kept, "en"), ...(isChinese(locale) ? [paperWords(line, kept, "zh-Hant")] : [])];
}

/** The foot of the ticket: whom to ask, once, in the languages of the rows. Nothing where every line lists its allergens. */
export function askOnPaper(lines: Line[], where: { table: boolean; phone: string }, locale: string): string[] {
  const kept = lines.flatMap((line) => (line.allergens ? [line.allergens] : []));
  const missing = kept.some((one) => one.notGivenFor.length > 0);
  const none = kept.some((one) => one.notGivenFor.length === 0 && one.listed.length === 0);
  if (!missing && !none) return [];
  const words = (locale: PaperLocale) => {
    const phone = where.table || !where.phone.trim() ? "" : `${isChinese(locale) ? "：" : ": "}${where.phone.trim()}`;
    const ask = copyFor(locale, missing ? (where.table ? "paperAskStaff" : "paperAskShop") : where.table ? "paperTracesStaff" : "paperTracesShop").replace("{phone}", () => phone);
    return missing && none ? `${ask}${isChinese(locale) ? "" : " "}${copyFor(locale, "paperTracesToo")}` : ask;
  };
  return [words("en"), ...(isChinese(locale) ? [words("zh-Hant")] : [])];
}
