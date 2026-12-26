import { graphql } from "./graphql-client";
import type { CopyKey } from "./i18n";
import type { Persisted } from "./storage";

/**
 * The shop's web addresses, through the Dan cloud. Owner only. Not part of
 * DanClient: they are the cloud's own fields, not the shop's rules.
 */
export type ShopAddresses = {
  /** https://order.dan.partners/<shop>. Always works. */
  pathAddress: string;
  /** https://<shop>.dan.partners. Works only while `subdomain` and `unlocked` are true. */
  subdomainAddress: string;
  /** The owner switched it on. Kept on Dan Basic, so it comes back with Pro. */
  subdomain: boolean;
  /**
   * The shop's own addresses work (RK, 3 Dec 2026, DAN-121): its plan is Dan
   * Pro, or it is a demo. When false, only `pathAddress` works and nothing
   * else can be switched on. Missing from a cloud from before: as true.
   */
  unlocked?: boolean;
  /** The shop's own domains that are connected, as https:// addresses. They work while `unlocked`. */
  domains: string[];
  /** The owner's own domains being connected (DAN-52 part B, DAN-123): waiting for the DNS record, ready for Dan, or refused. */
  requests: DomainRequest[];
  /** How many own domains a shop can have, connected and being connected together (3). */
  maxDomains: number;
  /** "order", "subdomain", or one of the domains, bare (order.goldendragon.co.uk). */
  main: string;
  /** The main address in full. */
  mainAddress: string;
  /**
   * The address the owner chose as the main one, in full, while it does not
   * open (DAN-258). `main` and `mainAddress` then say the address that always
   * works, and the choice is kept. Null as a rule, and on Dan Basic.
   */
  mainStopped?: string | null;
};

/**
 * One of the owner's own domains being connected (DAN-123). The owner adds
 * one record at the company that runs the domain's DNS; the cloud checks it
 * every five minutes, then Dan connects it.
 */
export type DomainRequest = {
  /** Bare: order.goldendragon.co.uk. */
  domain: string;
  /** waiting: for the record. ready: the record is right; Dan is connecting it. refused: Dan's `reason` says why. */
  status: "waiting" | "ready" | "refused" | string;
  /** CNAME for a subdomain, A for the domain itself. */
  recordType: string;
  /** As DNS companies ask for it: "order", or "@" for the domain itself. */
  recordName: string;
  recordValue: string;
  /** The DNS company, named from the domain's nameservers, when the cloud knows it. */
  provider: string | null;
  /** The domain's first nameserver, for a company the cloud does not know. */
  nameserver: string | null;
  /** What the last check found when not right: not_registered, no_record, elsewhere (see foundValue) or unreachable. */
  found: string | null;
  foundValue: string | null;
  checkedAt: string | null;
  requestedAt: string;
  reason: string | null;
};

const REQUEST = "domain status recordType recordName recordValue provider nameserver found foundValue checkedAt requestedAt reason";
const ADDRESSES = `pathAddress subdomainAddress subdomain unlocked domains main mainAddress mainStopped requests { ${REQUEST} } maxDomains`;

/** Whether the shop's own addresses work: Dan Pro, or a demo (DAN-121). A cloud from before plans said nothing, and allowed them. */
export function ownAddressUnlocked(addresses: Pick<ShopAddresses, "unlocked">): boolean {
  return addresses.unlocked !== false;
}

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

/** Asks for one of the owner's own domains to be connected (DAN-123). Dan Pro only; the cloud checks the domain and says what it refuses. */
export async function addOwnDomain(cloudUrl: string, token: string, domain: string): Promise<ShopAddresses> {
  const data = await graphql<{ addOwnDomain: ShopAddresses }>(cloudUrl, `mutation($d: String!) { addOwnDomain(domain: $d) { ${ADDRESSES} } }`, { d: domain }, { token });
  return data.addOwnDomain;
}

/** Asks the cloud to look at a domain's DNS now, not at its next check. At most every 20 seconds; sooner, it answers what it knows. */
export async function checkOwnDomain(cloudUrl: string, token: string, domain: string): Promise<ShopAddresses> {
  const data = await graphql<{ checkOwnDomain: ShopAddresses }>(cloudUrl, `mutation($d: String!) { checkOwnDomain(domain: $d) { ${ADDRESSES} } }`, { d: domain }, { token });
  return data.checkOwnDomain;
}

/** Removes one of the owner's own domains, connected or not. A connected one stops working at once; if it was the main address, the always-on one is. */
export async function removeOwnDomain(cloudUrl: string, token: string, domain: string): Promise<ShopAddresses> {
  const data = await graphql<{ removeOwnDomain: ShopAddresses }>(cloudUrl, `mutation($d: String!) { removeOwnDomain(domain: $d) { ${ADDRESSES} } }`, { d: domain }, { token });
  return data.removeOwnDomain;
}

/**
 * What the owner typed, as the cloud takes a domain: no https://, no path,
 * no trailing dot, no capitals. Empty when nothing is left. The cloud
 * decides whether it is a domain it can use.
 */
export function domainInput(text: string): string {
  return text
    .trim()
    .replace(/^[a-z]+:\/\//i, "")
    .split(/[/?#]/)[0]
    .replace(/\.+$/, "")
    .toLowerCase();
}

/** Own domains in use, connected and being connected; a shop has at most `maxDomains`. */
export function ownDomainsInUse(addresses: Pick<ShopAddresses, "domains" | "requests">): number {
  return addresses.domains.length + (addresses.requests ?? []).length;
}

/** Whether the owner can add another own domain. */
export function canAddDomain(addresses: Pick<ShopAddresses, "domains" | "requests" | "maxDomains">): boolean {
  return ownDomainsInUse(addresses) < (addresses.maxDomains ?? 3);
}

/** What the cloud's last check found, in the owner's words. Empty when the record points at Dan. */
export function foundWords(request: Pick<DomainRequest, "found" | "foundValue" | "checkedAt">, t: (key: CopyKey) => string): string {
  if (!request.checkedAt) return t("domainNotChecked");
  switch (request.found) {
    case "not_registered":
      return t("domainFoundNotRegistered");
    case "no_record":
      return t("domainFoundNoRecord");
    case "elsewhere":
      return t("domainFoundElsewhere").replace("{value}", request.foundValue ?? "?");
    case "unreachable":
      return t("domainFoundUnreachable");
    default:
      return "";
  }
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

/**
 * The main address the owner chose, as the cloud takes it in `main` (DAN-258).
 * While the chosen address does not open, the cloud says the address that
 * always works in `main` and keeps the choice in `mainStopped`: the page shows
 * and sends that one, so a Save of something else does not lose it.
 */
export function chosenMain(addresses: Pick<ShopAddresses, "main" | "mainStopped" | "subdomainAddress">): string {
  const stopped = addresses.mainStopped?.trim();
  if (!stopped) return addresses.main;
  return sameAddress(stopped, addresses.subdomainAddress) ? "subdomain" : bareDomain(stopped);
}

/** An address for comparing: no trailing slash, no capitals. */
export function sameAddress(a: string | null | undefined, b: string | null | undefined): boolean {
  const clean = (value: string | null | undefined) => (value ?? "").trim().replace(/\/+$/, "").toLowerCase();
  return clean(a) === clean(b);
}

/**
 * What to save so the whole dashboard follows the shop's main address: the
 * session's `shopAddress`, which the QR cards, the code in the side menu and
 * the links all carry (DAN-258: nobody types an address any more). Null when
 * there is nothing to change (no session, or already the main address).
 */
export function followMainAddress(
  persisted: Pick<Persisted, "session">,
  addresses: Pick<ShopAddresses, "mainAddress">,
): Partial<Persisted> | null {
  const session = persisted.session;
  const main = addresses.mainAddress.trim();
  if (!session || !main) return null;
  if (sameAddress(session.shopAddress, main)) return null;
  return { session: { ...session, shopAddress: main } };
}
