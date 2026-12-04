import { describe, expect, it } from "vitest";
import { bareDomain, followMainAddress, isValidMain, mainAfterSubdomain, mainChoices, ownAddressUnlocked, sameAddress } from "./domain";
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

  it("puts the main address in the session and moves an address the owner never typed", () => {
    const patch = followMainAddress({ session: session(), orderingAddress: "https://goldendragon.dan.partners" }, main);
    expect(patch?.session?.shopAddress).toBe("https://order.dan.partners/goldendragon");
    expect(patch?.orderingAddress).toBe("https://order.dan.partners/goldendragon");
  });

  it("leaves an address the owner typed themselves", () => {
    const patch = followMainAddress({ session: session(), orderingAddress: "https://tables.example" }, main);
    expect(patch?.session?.shopAddress).toBe("https://order.dan.partners/goldendragon");
    expect(patch).not.toHaveProperty("orderingAddress");
  });

  it("has nothing to do when it is already the main address, or signed out", () => {
    expect(followMainAddress({ session: session({ shopAddress: "https://order.dan.partners/goldendragon/" }), orderingAddress: null }, main)).toBeNull();
    expect(followMainAddress({ session: null, orderingAddress: null }, main)).toBeNull();
  });
});

describe("own addresses on Dan Pro (DAN-121)", () => {
  it("are locked only when the cloud says so; a cloud from before plans allowed them", () => {
    expect(ownAddressUnlocked({ unlocked: false })).toBe(false);
    expect(ownAddressUnlocked({ unlocked: true })).toBe(true);
    expect(ownAddressUnlocked({})).toBe(true);
  });
});
