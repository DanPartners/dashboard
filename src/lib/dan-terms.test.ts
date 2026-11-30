import { describe, expect, it } from "vitest";
import { getInvite, joinShop } from "./cloud";
import { acceptDanTerms, canAccept, getDanTerms } from "./dan-terms";

const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

/** A stand-in for the cloud: notes each request and answers with `answer`. */
function cloud(answer: (query: string, variables: Record<string, unknown>) => unknown) {
  const asked: { query: string; variables: Record<string, unknown>; auth: string | null }[] = [];
  const fetchImpl = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
    asked.push({ query, variables, auth: new Headers(init?.headers).get("authorization") });
    return reply(answer(query, variables));
  }) as typeof fetch;
  return { asked, fetchImpl };
}

const TERMS = { version: "2026-12-01", text: "Terms of use." };
const SESSION = { token: "dst_shop_token", shopAddress: "https://order.dan.partners/lotus", staff: { id: "s1", name: "Mei", role: "owner" }, shop: { id: "lotus", name: "Lotus", addressName: "lotus" } };

describe("Dan's terms on the join page (DAN-73)", () => {
  it("gives the invite's email and the terms in force", async () => {
    const { asked, fetchImpl } = cloud(() => ({ data: { invitation: { email: "mei@lotus.example", terms: TERMS } } }));
    expect(await getInvite("token", { fetchImpl, base: "https://cloud.test" })).toEqual({ email: "mei@lotus.example", terms: TERMS });
    expect(asked).toHaveLength(1);
    expect(asked[0].query).toContain("terms { version text }");
  });

  it("gives no terms while Dan has published none", async () => {
    const { fetchImpl } = cloud(() => ({ data: { invitation: { email: "mei@lotus.example", terms: null } } }));
    expect((await getInvite("token", { fetchImpl, base: "https://cloud.test" })).terms).toBeNull();
  });

  it("still opens an invite on a Dan cloud from before the terms: asked again without them", async () => {
    const { asked, fetchImpl } = cloud((query) =>
      query.includes("terms") ? { data: null, errors: [{ message: 'Unknown field "terms" on type "LinkOwner".' }] } : { data: { invitation: { email: "mei@lotus.example" } } },
    );
    expect(await getInvite("token", { fetchImpl, base: "https://cloud.test" })).toEqual({ email: "mei@lotus.example", terms: null });
    expect(asked).toHaveLength(2);
    expect(asked[1].query).not.toContain("terms");
  });

  it("does not ask twice for an invite the cloud refuses", async () => {
    const { asked, fetchImpl } = cloud(() => ({ data: null, errors: [{ message: "This link cannot be used.", extensions: { code: "link_invalid" } }] }));
    await expect(getInvite("token", { fetchImpl, base: "https://cloud.test" })).rejects.toMatchObject({ code: "link_invalid" });
    expect(asked).toHaveLength(1);
  });

  it("sends the version accepted with the join, and nothing when there were no terms", async () => {
    const { asked, fetchImpl } = cloud(() => ({ data: { join: SESSION } }));
    const input = { invite: "token", ownerName: "Mei", password: "long enough pw", shopName: "Lotus", addressName: "lotus" };
    await joinShop({ ...input, termsVersion: "2026-12-01" }, { fetchImpl, base: "https://cloud.test" });
    await joinShop(input, { fetchImpl, base: "https://cloud.test" });
    expect((asked[0].variables.input as Record<string, unknown>).termsVersion).toBe("2026-12-01");
    // An older cloud would refuse an input field it does not know: none is sent.
    expect("termsVersion" in (asked[1].variables.input as Record<string, unknown>)).toBe(false);
  });
});

describe("the owner's standing with Dan's terms (DAN-73)", () => {
  const needed = { needsAcceptance: true, terms: TERMS, accepted: null };

  it("reads it with the owner's sign-in", async () => {
    const { asked, fetchImpl } = cloud(() => ({ data: { danTerms: needed } }));
    expect(await getDanTerms("https://cloud.test", "dst_shop_token", { fetchImpl })).toEqual(needed);
    expect(asked[0].auth).toBe("Bearer dst_shop_token");
  });

  it("asks nobody on a Dan cloud from before the terms", async () => {
    const { asked, fetchImpl } = cloud(() => ({ data: null, errors: [{ message: 'Unknown field "danTerms" on type "Query".' }] }));
    expect(await getDanTerms("https://cloud.test", "dst_shop_token", { fetchImpl })).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it("asks nobody on a shop's own machine", async () => {
    const { fetchImpl } = cloud(() => ({ data: null, errors: [{ message: "Managed through the Dan cloud.", extensions: { code: "cloud_only" } }] }));
    expect(await getDanTerms("http://shop.local:2283", "token", { fetchImpl })).toBeNull();
  });

  it("passes on any other refusal", async () => {
    const { fetchImpl } = cloud(() => ({ data: null, errors: [{ message: "Sign in again.", extensions: { code: "signed_out" } }] }));
    await expect(getDanTerms("https://cloud.test", "dst_shop_token", { fetchImpl })).rejects.toMatchObject({ code: "signed_out" });
  });

  it("accepts the version shown, with the owner's name", async () => {
    const done = { needsAcceptance: false, terms: TERMS, accepted: { termsVersion: "2026-12-01", ownerName: "Mei Chan", ownerEmail: "mei@lotus.example", acceptedAt: "2026-12-01T10:00:00Z" } };
    const { asked, fetchImpl } = cloud(() => ({ data: { acceptDanTerms: done } }));
    expect(await acceptDanTerms("https://cloud.test", "dst_shop_token", "2026-12-01", "Mei Chan", { fetchImpl })).toEqual(done);
    expect(asked[0].variables).toEqual({ termsVersion: "2026-12-01", name: "Mei Chan" });
  });

  it("says when the terms changed while the page was open", async () => {
    const { fetchImpl } = cloud(() => ({ data: null, errors: [{ message: "Dan's terms have just changed.", extensions: { code: "terms_changed" } }] }));
    await expect(acceptDanTerms("https://cloud.test", "dst_shop_token", "2026-11-01", "Mei Chan", { fetchImpl })).rejects.toMatchObject({ code: "terms_changed" });
  });

  it("needs a name and the tick", () => {
    expect(canAccept("Mei Chan", true)).toBe(true);
    expect(canAccept("  ", true)).toBe(false);
    expect(canAccept("Mei Chan", false)).toBe(false);
  });
});
