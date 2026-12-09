import { columnName, DEFAULT_BOARD } from "./board";
import { CALL_WORDS } from "./floor";
import type { CopyKey } from "./i18n";
import { languageWords } from "./menu-languages";

/** An entry's detail in the page's language, where it is a word the cloud keeps rather than a name. */
const DETAILS: Record<string, Record<string, CopyKey>> = {
  table_opening: { staff: "tableOpeningStaff", guest: "actOpeningGuest" },
  table_calls: { off: "actCallsOff", none: "actCallsNone", ...CALL_WORDS },
};

/** A detail the cloud keeps as words, one or a list ("water,bill"), in the page's language. */
export function detailWords(action: string, detail: string, t: (key: CopyKey) => string, locale = "en"): string {
  // The minutes before a kitchen ticket is late (DAN-133).
  if (action === "kitchen_delay" && /^\d+$/.test(detail)) return t("kitchenMinutesLong").replace("{n}", detail);
  // The column an order moved to, by hand or when the kitchen finished it (DAN-133), named as on the board.
  if (action === "order_moved") {
    const column = DEFAULT_BOARD.columns.find((entry) => entry.id === detail);
    return column ? columnName(column, locale) : detail;
  }
  // Menu languages (DAN-137): the languages switched on ("zh_hans,ja"), or one
  // and a count or a name ("ja: 12", "ja Egg fried rice: 卵チャーハン").
  if (action === "menu_languages") return detail === "none" ? t("langNone") : detail.split(",").map((code) => languageWords(code, t)).join(", ");
  if (action.startsWith("menu_name")) {
    const found = /^([a-z_]+)([: ])([\s\S]*)$/.exec(detail);
    return found ? `${languageWords(found[1], t)}${found[2]}${found[3]}` : detail;
  }
  const words = DETAILS[action];
  if (!words) return detail;
  if (words[detail]) return t(words[detail]);
  const parts = detail.split(",");
  return parts.every((part) => words[part]) ? parts.map((part) => t(words[part])).join(", ") : detail;
}
