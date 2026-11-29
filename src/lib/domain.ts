import { graphql } from "./graphql-client";
import type { Persisted } from "./storage";

/**
 * The shop's web addresses, through the Dan cloud. Owner only, signed in to
 * the cloud. Not part of DanClient: only the cloud answers these fields; a
 * shop's own machine says `cloud_only`, so the dashboard always asks the cloud.
 */
export type ShopAddresses = {
  /** https://order.dan.partners/<shop>. Always works. */
  pathAddress: string;
  /** https://<shop>.dan.partners. Works only while `subdomain` is true. */
  subdomainAddress: string;
  subdomain: boolean;
  /** The shop's own live domains, as https:// addresses. */
  domains: string[];
  /** "order", "subdomain", or one of the domains, bare (order.goldendragon.co.uk). */
  main: string;
  /** The main address in full. */
  mainAddress: string;
};

const ADDRESSES = "pathAddress subdomainAddress subdomain domains main mainAddress";

export async function getAddresses(cloudUrl: string, token: string): Promise<ShopAddresses> {
  return (await graphql<{ addresses: ShopAddresses }>(cloudUrl, `query { addresses { ${ADDRESSES} } }`, {}, { token })).addresses;
}

export async function saveAddresses(cloudUrl: string, token: string, subdomain: boolean, main: string): Promise<ShopAddresses> {
  const data = await graphql<{ setAddresses: ShopAddresses }>(
    cloudUrl,
    `mutation($s: Boolean!, $m: String!) { setAddresses(subdomain: $s, main: $m) { ${ADDRESSES} } }`,
    { s: subdomain, m: main },
    { token },
  );
  return data.setAddresses;
}

/** One address the owner can pick as the main one. `value` is what the cloud takes as `main`. */
export type MainChoice = { value: string; address: string; kind: "order" | "subdomain" | "domain" };

/** A domain without its scheme or trailing slash, as the cloud names it in `main`. */
export function bareDomain(domain: string): string {
  return domain.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

/** The addresses that are switched on, in the order they are shown: path, subdomain (if on), then each domain. */
export function mainChoices(addresses: Pick<ShopAddresses, "pathAddress" | "subdomainAddress" | "domains">, subdomain: boolean): MainChoice[] {
  const choices: MainChoice[] = [{ value: "order", address: addresses.pathAddress, kind: "order" }];
  if (subdomain) choices.push({ value: "subdomain", address: addresses.subdomainAddress, kind: "subdomain" });
  for (const domain of addresses.domains) choices.push({ value: bareDomain(domain), address: domain, kind: "domain" });
  return choices;
}

/** Whether `main` is one of the choices (domains compare without capitals). */
export function isValidMain(main: string, choices: MainChoice[]): boolean {
  return choices.some((choice) => choice.value.toLowerCase() === main.toLowerCase());
}

/**
 * The main choice after the subdomain is switched on or off. Switching it
 * off while it is the main one moves the main to the path address, so the
 * request is valid. Anything else that is no longer on does the same.
 */
export function mainAfterSubdomain(main: string, subdomain: boolean, choices: MainChoice[]): string {
  if (!subdomain && main === "subdomain") return "order";
  return isValidMain(main, choices) ? main : "order";
}

/** An address for comparing: no trailing slash, no capitals. */
export function sameAddress(a: string | null | undefined, b: string | null | undefined): boolean {
  const clean = (value: string | null | undefined) => (value ?? "").trim().replace(/\/+$/, "").toLowerCase();
  return clean(a) === clean(b);
}

/**
 * What to save so the whole dashboard follows the shop's main address: the
 * session's `shopAddress` (where table QR codes start) and, when the Tables
 * page last used an address that was one of the shop's own (not one the owner
 * typed), that too. Null when there is nothing to change (no session, the
 * demo, or already the main address).
 */
export function followMainAddress(
  persisted: Pick<Persisted, "session" | "orderingAddress">,
  addresses: Pick<ShopAddresses, "pathAddress" | "subdomainAddress" | "mainAddress">,
): Partial<Persisted> | null {
  const session = persisted.session;
  const main = addresses.mainAddress.trim();
  if (!session || session.mode === "demo" || !main) return null;
  if (sameAddress(session.shopAddress, main)) return null;
  const patch: Partial<Persisted> = { session: { ...session, shopAddress: main } };
  const stored = persisted.orderingAddress;
  const own = [session.shopAddress, addresses.pathAddress, addresses.subdomainAddress];
  if (stored && own.some((address) => address && sameAddress(stored, address))) patch.orderingAddress = main;
  return patch;
}
