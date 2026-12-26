import { DanError } from "./errors";
import type { Session } from "./types";

/** A sheet is for a shop's tables, not a stadium. */
export const MAX_TABLES = 200;
/** A table's name, in characters: the cloud's rule (table_name). */
export const MAX_TABLE_NAME = 10;
/** What a table may be called, as the plan itself and the cloud take it (DAN-211, text 51): letters and digits of any language, spaces and hyphens. */
const LABEL = /^[\p{L}\p{N}](?:[\p{L}\p{N} -]*[\p{L}\p{N}])?$/u;
/** Between two numbers: a hyphen, 至, or the wide hyphen and the dashes of a Chinese keyboard. */
const RANGE = /^(\d{1,4}) ?(?:-|\u81f3|\uff0d|\u2013|\u2014) ?(\d{1,4})$/;
const HAS_DIGIT = /\p{N}/u;

/** Digits of full width are read as digits, and spaces in a row count as one. */
const tidy = (text: string) =>
  text
    .replace(/[\uff10-\uff19]/g, (digit) => String(digit.charCodeAt(0) - 0xff10))
    .replace(/[\s\u3000]+/g, " ")
    .trim();

/** A name with a hyphen between two parts that both hold a digit ("A1-A9", "Patio 1-4"): whoever types it means several tables, so it is never one name. */
const looksLikeRange = (name: string) => {
  const at = name.indexOf("-");
  return at > 0 && HAS_DIGIT.test(name.slice(0, at)) && HAS_DIGIT.test(name.slice(at + 1));
};

/** More tables than a plan holds. The words are the page's, in the owner's language, by the code (DAN-300). */
export const tooManyTables = () => new DanError("too_many_tables", `Up to ${MAX_TABLES} tables.`);

/**
 * Reads tables the way an owner writes them: "1-12, 20, A1", and with a
 * Chinese keyboard "1至4、大枱，靠窗 1" (DAN-211, text 51). Names are parted
 * by a comma (also ， and 、) or a new line. Spaces part them only when every
 * part has a digit in it: "1 2 3" is three tables and "A1 A2" two, "Patio 2"
 * is one. Ranges are numbers only. Order is kept, repeats are dropped.
 */
export function parseTables(input: string): string[] {
  const out: string[] = [];
  const add = (label: string) => {
    if (!out.includes(label)) out.push(label);
    if (out.length > MAX_TABLES) throw tooManyTables();
  };
  const pieces = input
    .split(/[,\uff0c\u3001\n\r;\uff1b]+/)
    .map(tidy)
    .filter(Boolean)
    .flatMap((piece) => {
      if (RANGE.test(piece)) return [piece];
      const words = piece.split(" ");
      return words.length > 1 && words.every((word) => HAS_DIGIT.test(word)) ? words : [piece];
    });
  for (const part of pieces) {
    const range = RANGE.exec(part);
    if (range) {
      const [from, to] = [Number(range[1]), Number(range[2])];
      if (to < from) throw new DanError("table_range", `"${part}" runs backwards.`);
      if (to - from >= MAX_TABLES) throw tooManyTables();
      for (let n = from; n <= to; n++) add(String(n));
    } else if (LABEL.test(part) && [...part].length <= MAX_TABLE_NAME && !looksLikeRange(part)) {
      add(part);
    } else {
      throw new DanError("table_name", `"${part}" is not a table. Use numbers, ranges like 1-12, or short names like A1.`);
    }
  }
  return out;
}

/**
 * The shop's main address, for its table QR codes, as the cloud's sign-in
 * says it and the Domain settings keep it: https://order.dan.partners/<shop>,
 * https://<shop>.dan.partners or one of the shop's own domains. It may have a
 * path. Photos and Uber's notices are on the cloud's one address (photos.ts,
 * uber.ts).
 */
export function shopAddressOf(session: Pick<Session, "shopAddress"> | null | undefined): string {
  return session?.shopAddress ? session.shopAddress.replace(/\/+$/, "") : "";
}

/**
 * The shop's ordering site as a link to open from the side menu (RK, 17 Dec
 * 2026): its main address, when that is a web address a browser may open
 * (https, or this machine for testing; never one with a username or password
 * in it). Empty otherwise, and then no link is offered.
 */
export function orderingSiteLink(session: Pick<Session, "shopAddress"> | null | undefined): string {
  const address = shopAddressOf(session);
  if (!address) return "";
  try {
    return normalizeOrderingAddress(address);
  } catch {
    return "";
  }
}

/**
 * The ordering site's address as the side menu writes it (RK, 20 Dec 2026,
 * DAN-172): the link from `orderingSiteLink` without its https://, which is
 * what a customer would type.
 */
export function orderingSiteLabel(link: string): string {
  return link.replace(/^https?:\/\//, "");
}

/**
 * An ordering site address as typed: https (or this machine for testing),
 * with its path kept (https://order.dan.partners/goldendragon) and without any
 * query, fragment or trailing slash.
 */
export function normalizeOrderingAddress(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new DanError("invalid_url", "Enter the shop's ordering address.");
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    throw new DanError("invalid_url", "That does not look like a web address.");
  }
  const local = url.protocol === "http:" && /^(([a-z0-9-]+\.)*localhost|127\.0\.0\.1)$/i.test(url.hostname);
  if (url.protocol !== "https:" && !local) throw new DanError("address_https", "The ordering address starts with https://");
  if (url.username || url.password) throw new DanError("address_sign_in", "Leave any username and password out of the address.");
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/**
 * What a table's QR card opens (DAN-130): the ordering address followed by
 * `/t/<code>`, the table's own code. An address with a path keeps it, so
 * https://order.dan.partners/goldendragon gives
 * https://order.dan.partners/goldendragon/t/k7m2x9ab. The table's name is
 * never in it: a typed `?table=3` orders nothing.
 */
export function tableCardLink(address: string, code: string): string {
  return `${address.trim().replace(/\/+$/, "")}/t/${encodeURIComponent(code)}`;
}
