import { columnName, DEFAULT_BOARD } from "./board";
import { CALL_WORDS } from "./floor";
import type { CopyKey } from "./i18n";
import { languageWords } from "./menu-languages";

/** An entry's detail in the page's language, where it is a word the cloud keeps rather than a name. */
const DETAILS: Record<string, Record<string, CopyKey>> = {
  table_opening: { staff: "tableOpeningStaff", guest: "actOpeningGuest" },
  // When a table that pays at the counter pays (DAN-239).
  table_pays: { "at the end": "actPaysAtEnd", before: "actPaysBefore" },
  // How an order was paid before it reached the board (DAN-244).
  order_placed_online: { card: "paymentPaidCard", "bank app": "paymentPaidBankApp", online: "paymentPaidOnline", "bank transfer": "paymentPaidBank" },
  // Why Dan closed a new shop that sells food at the end of its set-up (DAN-273).
  shop_closed: { "no phone number": "actNoPhone" },
  table_calls: { off: "actCallsOff", none: "actCallsNone", ...CALL_WORDS },
};

/** A detail the cloud keeps as words, one or a list ("water,bill"), in the page's language. */
export function detailWords(action: string, detail: string, t: (key: CopyKey) => string, locale = "en"): string {
  // From which plan to which, as the cloud writes it: "Dan Pro to Dan Basic" (DAN-211, text 47).
  if (action === "plan_changed") return locale === "zh-Hant" ? detail.replace(" to ", " 至 ") : detail;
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
  // Table bookings (DAN-157).
  if (action === "booking_settings") return detail === "online on" ? t("bookingsWordOnlineOn") : detail === "online off" ? t("bookingsWordOnlineOff") : detail;
  if (action === "seats_changed") {
    const found = /^([\s\S]*): (\S+) to (\S+)$/.exec(detail);
    const seats = (value: string) => (value === "none" ? t("bookingsWordSeatsNone") : value);
    return found ? t("bookingsWordSeatsChange").replace("{table}", found[1]).replace("{was}", seats(found[2])).replace("{now}", seats(found[3])) : detail;
  }
  if (action.startsWith("booking_")) return bookingWords(action, detail, t);
  if (action === "bank_changed") return bankWords(detail, t);
  // The difference on a changed, paid order (DAN-273): "£3.90 given back", "£3.90 collected".
  if (action === "difference_settled") {
    const found = /^(\S+) (given back|collected)$/.exec(detail);
    return found ? settledWords(found[1], found[2] === "collected", t) : detail;
  }
  const words = DETAILS[action];
  if (!words) return detail;
  if (words[detail]) return t(words[detail]);
  const parts = detail.split(",");
  return parts.every((part) => words[part]) ? parts.map((part) => t(words[part])).join(", ") : detail;
}

/** The account customers pay into by bank transfer (DAN-294), by how its number ends: "none to 1234", "5678 to 1234", "1234 to none". The same twice: only its name or sort code changed. */
function bankWords(detail: string, t: (key: CopyKey) => string): string {
  const found = /^(\d{4}|none) to (\d{4}|none)$/.exec(detail);
  if (!found) return detail;
  const [, was, now] = found;
  const words: CopyKey = was === "none" ? "bankWordAdded" : now === "none" ? "bankWordRemoved" : was === now ? "bankWordSame" : "bankWordChanged";
  return t(words).replace("{was}", was).replace("{now}", now);
}

/** A settled sum, as the record of changes and Activity say it: "£3.90 given back". */
export const settledWords = (sum: string, collected: boolean, t: (key: CopyKey) => string) => t(collected ? "settledCollected" : "settledGivenBack").replace("{sum}", sum);

const BOOKING_WORDS: Record<string, CopyKey> = { phone: "bookingsWordPhone", online: "bookingsWordOnline", walk_in: "bookingsWordWalkIn", "no table": "bookingsWordNoTable" };

/** A booking line: its number, then what happened; names, times and reasons stay as written. */
function bookingWords(action: string, detail: string, t: (key: CopyKey) => string): string {
  const found = /^(\d{4}): ([\s\S]*)$/.exec(detail);
  if (!found) return detail;
  const [, number, rest] = found;
  const table = (name: string) => (name === "no table" ? t("bookingsWordNoTable") : name);
  if (action === "booking_cancelled") {
    const who = /^(staff|guest)(: [\s\S]*)?$/.exec(rest);
    return who ? `${number}: ${t(who[1] === "staff" ? "bookingsWordStaff" : "bookingsWordGuest")}${who[2] ?? ""}` : detail;
  }
  if (action === "booking_moved") {
    const move = /^([\s\S]*) to ([\s\S]*)$/.exec(rest);
    return move ? `${number}: ${t("bookingsWordMove").replace("{from}", table(move[1])).replace("{to}", table(move[2]))}` : detail;
  }
  const parts = rest.split(", ").map((part) => {
    if (BOOKING_WORDS[part]) return t(BOOKING_WORDS[part]);
    const party = /^party (\d+)$/.exec(part);
    if (party) return t("bookingsWordParty").replace("{n}", party[1]);
    const minutes = /^(\d+) min$/.exec(part);
    return minutes ? t("bookingsWordMinutes").replace("{n}", minutes[1]) : part;
  });
  return `${number}: ${parts.join(", ")}`;
}
