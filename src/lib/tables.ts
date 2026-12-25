import { DanError } from "./errors";
import type { Session } from "./types";

/** A sheet is for a shop's tables, not a stadium. */
export const MAX_TABLES = 200;
/** What a table may be called (letters and digits; a hyphen means a range). */
const LABEL = /^[A-Za-z0-9]{1,8}$/;

/** More tables than a plan holds. The words are the page's, in the owner's language, by the code (DAN-300). */
export const tooManyTables = () => new DanError("too_many_tables", `Up to ${MAX_TABLES} tables.`);

/**
 * Reads tables the way an owner writes them: "1-12, 20, A1". Ranges are
 * numbers only. Order is kept, repeats are dropped.
 */
export function parseTables(input: string): string[] {
  const out: string[] = [];
  const add = (label: string) => {
    if (!out.includes(label)) out.push(label);
    if (out.length > MAX_TABLES) throw tooManyTables();
  };
  for (const part of input.split(/[,\s]+/).filter(Boolean)) {
    const range = /^(\d{1,4})-(\d{1,4})$/.exec(part);
    if (range) {
      const [from, to] = [Number(range[1]), Number(range[2])];
      if (to < from) throw new DanError("table_range", `"${part}" runs backwards.`);
      if (to - from >= MAX_TABLES) throw tooManyTables();
      for (let n = from; n <= to; n++) add(String(n));
    } else if (LABEL.test(part)) {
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
