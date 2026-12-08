import { CALL_WORDS } from "./floor";
import type { CopyKey } from "./i18n";

/** An entry's detail in the page's language, where it is a word the cloud keeps rather than a name. */
const DETAILS: Record<string, Record<string, CopyKey>> = {
  table_opening: { staff: "tableOpeningStaff", guest: "actOpeningGuest" },
  table_calls: { off: "actCallsOff", none: "actCallsNone", ...CALL_WORDS },
};

/** A detail the cloud keeps as words, one or a list ("water,bill"), in the page's language. */
export function detailWords(action: string, detail: string, t: (key: CopyKey) => string): string {
  const words = DETAILS[action];
  if (!words) return detail;
  if (words[detail]) return t(words[detail]);
  const parts = detail.split(",");
  return parts.every((part) => words[part]) ? parts.map((part) => t(words[part])).join(", ") : detail;
}
