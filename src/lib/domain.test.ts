import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addOwnDomain,
  bareDomain,
  canAddDomain,
  checkOwnDomain,
  chosenMain,
  domainInput,
  followMainAddress,
  foundWords,
  isValidMain,
  mainAfterSubdomain,
  mainChoices,
  ownAddressUnlocked,
  ownDomainsInUse,
  removeOwnDomain,
  sameAddress,
  type DomainRequest,
} from "./domain";
import { copyFor, messageForError, type CopyKey } from "./i18n";
import type { Session } from "./types";

const addresses = {
  pathAddress: "https://order.dan.partners/goldendragon",
  subdomainAddress: "https://goldendragon.dan.partners",
  domains: ["https://order.goldendragon.co.uk"],
};

describe("the main address choices", () => {
  it("offers the path, the subdomain only while it is on, and each domain", () => {
    expect(mainChoices(addresses, false).map((choice) => choice.value)).toEqual(["order", "order.goldendragon.co.uk"]);
    expect(mainChoices(addresses, true).map((choice) => choice.value)).toEqual(["order", "subdomain", "order.goldendragon.co.uk"]);
    expect(mainChoices({ ...addresses, domains: [] }, true).map((choice) => choice.kind)).toEqual(["order", "subdomain"]);
  });

  it("names a domain bare, as the cloud does", () => {
    expect(bareDomain("https://order.goldendragon.co.uk/")).toBe("order.goldendragon.co.uk");
  });

  it("moves the main to the path when the subdomain goes off while it is the main one", () => {
    const off = mainChoices(addresses, false);
    expect(mainAfterSubdomain("subdomain", false, off)).toBe("order");
    expect(isValidMain(mainAfterSubdomain("subdomain", false, off), off)).toBe(true);
  });

  it("keeps the main when it is still on", () => {
    expect(mainAfterSubdomain("order.goldendragon.co.uk", false, mainChoices(addresses, false))).toBe("order.goldendragon.co.uk");
    expect(mainAfterSubdomain("subdomain", true, mainChoices(addresses, true))).toBe("subdomain");
    expect(mainAfterSubdomain("order", false, mainChoices(addresses, false))).toBe("order");
  });

  it("falls back to the path for a main that is not a choice", () => {
    expect(mainAfterSubdomain("gone.example", true, mainChoices(addresses, true))).toBe("order");
  });
});

describe("the session follows the main address", () => {
  const session = (extra: Partial<Session> = {}): Session => ({
    mode: "remote",
    serverUrl: "https://cloud.dan.partners",
    token: "t",
    cloudUrl: "https://cloud.dan.partners",
    cloudToken: "t",
    shopAddress: "https://goldendragon.dan.partners",
    shop: { id: "s", name: "Golden Dragon", nameZh: "金龍" } as Session["shop"],
    staff: { id: "o", name: "Owner", role: "owner" } as Session["staff"],
    ...extra,
  });
  const main = { ...addresses, mainAddress: "https://order.dan.partners/goldendragon" };

  it("compares addresses without a trailing slash or capitals", () => {
    expect(sameAddress("https://X.dan.partners/", "https://x.dan.partners")).toBe(true);
    expect(sameAddress("https://order.dan.partners/a", "https://order.dan.partners/b")).toBe(false);
  });

  it("puts the main address in the session, and no typed address beside it (DAN-258)", () => {
    const patch = followMainAddress({ session: session() }, main);
    expect(patch?.session?.shopAddress).toBe("https://order.dan.partners/goldendragon");
    expect(patch).not.toHaveProperty("orderingAddress");
  });

  it("keeps the owner's choice while the chosen address does not open (DAN-258)", () => {
    const stopped = { ...main, main: "order", subdomainAddress: "https://goldendragon.dan.partners" };
    expect(chosenMain({ ...stopped, mainStopped: null })).toBe("order");
    expect(chosenMain({ ...stopped, mainStopped: "https://goldendragon.dan.partners" })).toBe("subdomain");
    expect(chosenMain({ ...stopped, mainStopped: "https://Order.GoldenDragon.co.uk/" })).toBe("Order.GoldenDragon.co.uk");
    expect(chosenMain({ ...stopped, main: "subdomain" })).toBe("subdomain");
  });

  it("has nothing to do when it is already the main address, or signed out", () => {
    expect(followMainAddress({ session: session({ shopAddress: "https://order.dan.partners/goldendragon/" }) }, main)).toBeNull();
    expect(followMainAddress({ session: null }, main)).toBeNull();
  });
});

describe("own addresses on Dan Pro (DAN-121)", () => {
  it("are locked only when the cloud says so; a cloud from before plans allowed them", () => {
    expect(ownAddressUnlocked({ unlocked: false })).toBe(false);
    expect(ownAddressUnlocked({ unlocked: true })).toBe(true);
    expect(ownAddressUnlocked({})).toBe(true);
  });
});

describe("the owner's own domains (DAN-123)", () => {
  afterEach(() => vi.unstubAllGlobals());

  const waiting: DomainRequest = {
    domain: "order.goldendragon.co.uk",
    status: "waiting",
    recordType: "CNAME",
    recordName: "order",
    recordValue: "b9873fdfead3f38d.vercel-dns-017.com",
    provider: "Cloudflare",
    nameserver: "dina.ns.cloudflare.com",
    found: "no_record",
    foundValue: null,
    checkedAt: "2026-12-04T10:00:00Z",
    requestedAt: "2026-12-04T09:58:00Z",
    reason: null,
  };

  it("tidies what the owner types into a bare domain, and leaves the rest to the cloud", () => {
    expect(domainInput("  https://Order.GoldenDragon.co.uk/menu?x=1 ")).toBe("order.goldendragon.co.uk");
    expect(domainInput("goldendragon.co.uk.")).toBe("goldendragon.co.uk");
    expect(domainInput("http://")).toBe("");
    expect(domainInput("   ")).toBe("");
  });

  it("counts connected and waiting domains against the shop's three", () => {
    const addresses = { domains: ["https://a.example"], requests: [waiting], maxDomains: 3 };
    expect(ownDomainsInUse(addresses)).toBe(2);
    expect(canAddDomain(addresses)).toBe(true);
    expect(canAddDomain({ ...addresses, requests: [waiting, { ...waiting, domain: "b.example" }] })).toBe(false);
  });

  it("says what the last DNS check found, in English and Chinese", () => {
    const en = (key: CopyKey) => copyFor("en", key);
    const zh = (key: CopyKey) => copyFor("zh-Hant", key);
    expect(foundWords(waiting, en)).toContain("not there yet");
    expect(foundWords({ ...waiting, found: "elsewhere", foundValue: "shops.wix.com" }, en)).toBe("The domain points at shops.wix.com, not Dan. Change the record to the value above.");
    expect(foundWords({ ...waiting, found: "not_registered" }, en)).toContain("not seem to be registered");
    expect(foundWords({ ...waiting, found: "unreachable" }, en)).toContain("try again");
    expect(foundWords({ ...waiting, found: null }, en)).toBe("");
    expect(foundWords({ ...waiting, checkedAt: null }, en)).toBe("Not checked yet.");
    expect(foundWords({ ...waiting, found: "elsewhere", foundValue: "1.2.3.4" }, zh)).toContain("1.2.3.4");
  });

  it("names the cloud's refusals in the owner's words", () => {
    const en = (key: CopyKey) => copyFor("en", key);
    expect(messageForError("bad_domain", en)).toContain("order.yourshop.co.uk");
    expect(messageForError("domain_taken", en)).toContain("Another shop");
    expect(messageForError("too_many_domains", en)).toContain("3 domains");
    expect(messageForError("not_in_plan", en)).toContain("Dan Pro");
  });

  it("adds, checks and removes a domain at the cloud with the owner's token, and answers the addresses", async () => {
    const asked: { query: string; variables: Record<string, unknown> }[] = [];
    const addresses = { pathAddress: "p", subdomainAddress: "s", subdomain: false, unlocked: true, domains: [], requests: [waiting], maxDomains: 3, main: "order", mainAddress: "p" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        expect(url).toBe("https://cloud.example/graphql");
        expect((init.headers as Record<string, string>).authorization).toBe("Bearer owner-token");
        const body = JSON.parse(String(init.body)) as { query: string; variables: Record<string, unknown> };
        asked.push(body);
        const name = body.query.match(/(addOwnDomain|checkOwnDomain|removeOwnDomain)/)![1];
        return new Response(JSON.stringify({ data: { [name]: addresses } }), { status: 200 });
      }),
    );
    await expect(addOwnDomain("https://cloud.example", "owner-token", "order.goldendragon.co.uk")).resolves.toEqual(addresses);
    await checkOwnDomain("https://cloud.example", "owner-token", "order.goldendragon.co.uk");
    await removeOwnDomain("https://cloud.example", "owner-token", "order.goldendragon.co.uk");
    expect(asked.map((a) => a.variables)).toEqual([{ d: "order.goldendragon.co.uk" }, { d: "order.goldendragon.co.uk" }, { d: "order.goldendragon.co.uk" }]);
    for (const a of asked) {
      expect(a.query).toContain("requests { domain status recordType recordName recordValue provider nameserver found foundValue checkedAt requestedAt reason }");
      expect(a.query).toContain("maxDomains");
    }
  });
});
