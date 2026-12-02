import { describe, expect, it } from "vitest";
import { applyFlow, FLOW_CARDS, getShopFlow, isOrderFlow, ORDER_FLOWS } from "./flows";

type Call = { url: string; query: string; variables: Record<string, unknown>; auth: string | null };

function cloud(...replies: { data?: unknown; errors?: { message: string; extensions?: { code: string } }[] }[]) {
  const calls: Call[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push({ url, query: body.query, variables: body.variables, auth: new Headers(init.headers).get("authorization") });
    const reply = replies[Math.min(calls.length - 1, replies.length - 1)];
    return new Response(JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = original) };
}

describe("the ways of serving a new owner picks from", () => {
  it("are collection or table service, collection first (DAN-89), and nothing else (DAN-93)", () => {
    expect(FLOW_CARDS.map((card) => card.flow)).toEqual(["takeaway", "table_service"]);
    expect([...ORDER_FLOWS].sort()).toEqual(["table_service", "takeaway"]);
    expect(isOrderFlow("takeaway")).toBe(true);
    expect(isOrderFlow("table_service")).toBe(true);
    // The business types and the other flows are gone.
    for (const old of ["restaurant", "online_shop", "pay_at_table", "takeaway_with_delivery"]) expect(isOrderFlow(old)).toBe(false);
  });

  it("reads the flow picked, and nothing for a shop from before or a name it does not know", async () => {
    const stand = cloud({ data: { shopFlow: "takeaway" } }, { data: { shopFlow: null } }, { data: { shopFlow: "pay_at_table" } });
    try {
      expect(await getShopFlow("https://cloud.test", "tok")).toBe("takeaway");
      expect(await getShopFlow("https://cloud.test", "tok")).toBeNull();
      expect(await getShopFlow("https://cloud.test", "tok")).toBeNull();
      expect(stand.calls[0].auth).toBe("Bearer tok");
    } finally {
      stand.restore();
    }
  });

  it("applies a flow by the cloud's name and gives back the settings it set", async () => {
    const pay = { inPerson: false, card: true, bankTransfer: false };
    const stand = cloud({ data: { applyFlow: { settings: { stripe: true, payments: { table: pay, collection: pay, delivery: pay } } } } });
    try {
      const set = await applyFlow("https://cloud.test", "tok", "table_service");
      expect(set.stripe).toBe(true);
      expect(stand.calls[0].variables).toEqual({ f: "table_service" });
      expect(stand.calls[0].query).toContain("applyFlow(flow: $f)");
      expect(stand.calls[0].query).toContain("payments { table { inPerson card bankTransfer }");
    } finally {
      stand.restore();
    }
  });
});
