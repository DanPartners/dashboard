import { describe, expect, it } from "vitest";
import { addressNameFrom, cloudLogin, demoLogoUrl, demoSignIn, joinWaitlist, linkToken, listDemos } from "./cloud";

const base = "https://cloud.test";

function answering(status: number, body: unknown, seen: { url?: string; init?: RequestInit } = {}): typeof fetch {
  return (async (url: RequestInfo | URL, init?: RequestInit) => {
    seen.url = String(url);
    seen.init = init;
    return new Response(body === undefined ? "" : JSON.stringify(body), { status });
  }) as typeof fetch;
}

const signedIn = {
  token: "dst_0123456789abcdef_t",
  shopAddress: "https://corner-bakery.shops.test",
  staff: { id: "owner", name: "Mei", role: "owner" },
  shop: { id: "corner-bakery", name: "Corner Bakery", nameZh: "", address: "", city: "", phone: "", addressName: "corner-bakery" },
};

describe("the Dan cloud's account calls, at its one address (DAN-43)", () => {
  it("signs in over GraphQL and keeps the cloud, the shop's address name and its own address", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const session = await cloudLogin("mei@example.com", "three small words", { base, fetchImpl: answering(200, { data: { signIn: signedIn } }, seen) });
    expect(seen.url).toBe("https://cloud.test/graphql");
    const sent = JSON.parse(String(seen.init?.body));
    // The owner's email and password, and nothing else: no shop to choose (DAN-94).
    expect(sent.query).toContain("signIn(email: $email, password: $password)");
    expect(sent.query).not.toContain("$shop");
    expect(sent.variables).toEqual({ email: "mei@example.com", password: "three small words" });
    expect(session).toMatchObject({
      token: "dst_0123456789abcdef_t",
      cloudUrl: "https://cloud.test",
      addressName: "corner-bakery",
      shopAddress: "https://corner-bakery.shops.test",
      shop: { name: "Corner Bakery" },
    });
    expect(session.shop).not.toHaveProperty("addressName");
  });

  it("turns the cloud's refusals into errors with their code", async () => {
    const refused = (code: string) => answering(200, { data: null, errors: [{ message: "No.", extensions: { code } }] });
    await expect(cloudLogin("mei@example.com", "wrong", { base, fetchImpl: refused("unauthorized") })).rejects.toMatchObject({ code: "unauthorized" });
    await expect(joinWaitlist("x@example.com", { base, fetchImpl: refused("rate_limited") })).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("says so when the cloud cannot be reached, or answers with something else", async () => {
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    await expect(joinWaitlist("x@example.com", { base, fetchImpl: down })).rejects.toMatchObject({ code: "cloud_unreachable" });
    await expect(cloudLogin("x@example.com", "p", { base, fetchImpl: answering(200, { data: { signIn: { token: "t" } } }) })).rejects.toMatchObject({ code: "bad_response" });
    await expect(cloudLogin("x@example.com", "p", { base, fetchImpl: answering(200, undefined) })).rejects.toMatchObject({ code: "bad_response" });
  });
});

describe("address names and link tokens", () => {
  it("makes an address name from a shop's name", () => {
    expect(addressNameFrom("Corner Bakery")).toBe("corner-bakery");
    expect(addressNameFrom("  Café  Olé! ")).toBe("cafe-ole");
    expect(addressNameFrom("金龍")).toBe("");
    expect(addressNameFrom("A".repeat(60))).toHaveLength(40);
  });

  it("reads a token only when it is a whole one", () => {
    const token = "a1".repeat(32);
    expect(linkToken(`#${token}`)).toBe(token);
    expect(linkToken(token)).toBe(token);
    expect(linkToken("#a1")).toBeNull();
    expect(linkToken(`#${"A1".repeat(32)}`)).toBeNull();
    expect(linkToken("")).toBeNull();
  });
});

describe("the demo shops to try (DAN-111)", () => {
  const takoyaki = {
    addressName: "demo",
    name: "Takoyaki Party",
    nameZh: "章魚燒派對",
    brand: { colour: "#d9480f", logo: "images/0a1b2c" },
    orderingAddress: "https://order.shops.test/demo",
  };

  it("lists them with no sign-in, asking only what the picker shows", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const demos = await listDemos({ base, fetchImpl: answering(200, { data: { demos: [takoyaki] } }, seen) });
    expect(demos).toEqual([takoyaki]);
    const sent = JSON.parse(String(seen.init?.body));
    expect(sent.query).toContain("demos { addressName name nameZh brand { colour logo } orderingAddress }");
    expect(new Headers(seen.init?.headers).get("authorization")).toBeNull();
    await expect(listDemos({ base, fetchImpl: answering(200, { data: { demos: null } }) })).rejects.toMatchObject({ code: "bad_response" });
  });

  it("finds a logo on the cloud, under the shop, and nothing that is not a logo's name", () => {
    expect(demoLogoUrl(takoyaki, { base })).toBe("https://cloud.test/shops/demo/images/0a1b2c/thumb.jpg");
    expect(demoLogoUrl({ ...takoyaki, brand: { colour: null, logo: null } }, { base })).toBeNull();
    expect(demoLogoUrl({ ...takoyaki, brand: { colour: null, logo: "../../admin" } }, { base })).toBeNull();
    expect(demoLogoUrl({ ...takoyaki, brand: { colour: null, logo: "https://elsewhere.test/x.png" } }, { base })).toBeNull();
  });

  it("signs in to one as its visitor, with no password", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const visitor = { ...signedIn, staff: { id: "demo", name: "Demo visitor", role: "demo" }, shop: { ...signedIn.shop, name: "Takoyaki Party", addressName: "demo" } };
    const session = await demoSignIn("demo", { base, fetchImpl: answering(200, { data: { demoSignIn: visitor } }, seen) });
    const sent = JSON.parse(String(seen.init?.body));
    expect(sent.query).toContain("demoSignIn(address: $address)");
    expect(sent.variables).toEqual({ address: "demo" });
    expect(session).toMatchObject({ staff: { role: "demo" }, addressName: "demo", cloudUrl: "https://cloud.test" });
    const refused = answering(200, { errors: [{ message: "There is no demo shop there.", extensions: { code: "not_a_demo" } }] });
    await expect(demoSignIn("lotus", { base, fetchImpl: refused })).rejects.toMatchObject({ code: "not_a_demo" });
  });
});
