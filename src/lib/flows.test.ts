import { describe, expect, it } from "vitest";
import { applyShopType, eatsIn, getShopType, homeRoute, isShopType, kindOf, SHOP_TYPES, tableFeatures, TYPE_CARDS } from "./flows";
import { orderKinds } from "./create-order";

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

const tables = { table: true };
const noTables = { table: false };

describe("the kinds of shop (DAN-143)", () => {
  it("are a stall, an e-commerce shop, a takeaway, a cafe and a restaurant, in that order, and nothing else", () => {
    expect(TYPE_CARDS.map((card) => card.type)).toEqual(["stall", "retail", "takeaway", "cafe", "restaurant"]);
    expect([...SHOP_TYPES]).toEqual(["stall", "retail", "takeaway", "cafe", "restaurant"]);
    for (const type of SHOP_TYPES) expect(isShopType(type)).toBe(true);
    // The ways of serving from before are not kinds of shop.
    for (const old of ["table_service", "online_shop", "pay_at_table", "food_truck", null, 3]) expect(isShopType(old)).toBe(false);
  });

  it("count a shop that has not picked, or a cloud from before, by what it offers", () => {
    expect(kindOf("cafe", tables)).toBe("cafe");
    expect(kindOf("takeaway", tables)).toBe("takeaway");
    // A stall and an e-commerce shop are kinds of their own, not a shop that has not picked.
    expect(kindOf("stall", noTables)).toBe("stall");
    expect(kindOf("retail", noTables)).toBe("retail");
    expect(kindOf(null, tables)).toBe("restaurant");
    expect(kindOf(undefined, noTables)).toBe("takeaway");
  });

  it("open every kind on the orders board until there is a table map (DAN-81)", () => {
    for (const type of SHOP_TYPES) expect(homeRoute(type)).toBe("/shop/orders");
  });

  it("give New order eat in or takeaway for a cafe and a restaurant, collection for a takeaway, a stall and an e-commerce shop", () => {
    expect(orderKinds(eatsIn("takeaway", noTables))).toEqual(["collection"]);
    expect(orderKinds(eatsIn("stall", noTables))).toEqual(["collection"]);
    expect(orderKinds(eatsIn("retail", noTables))).toEqual(["collection"]);
    // A cafe eats in at the counter, with no table codes.
    expect(orderKinds(eatsIn("cafe", noTables))).toEqual(["eat_in", "collection"]);
    expect(orderKinds(eatsIn("restaurant", tables))).toEqual(["eat_in", "collection"]);
    expect(orderKinds(eatsIn("restaurant", noTables))).toEqual(["eat_in", "collection"]);
    // A takeaway that switched table service on takes table orders too.
    expect(orderKinds(eatsIn("takeaway", tables))).toEqual(["eat_in", "collection"]);
    expect(orderKinds(eatsIn("stall", tables))).toEqual(["eat_in", "collection"]);
    expect(orderKinds(eatsIn("retail", tables))).toEqual(["eat_in", "collection"]);
  });

  it("show the table features only with table service on", () => {
    expect(tableFeatures(tables)).toBe(true);
    expect(tableFeatures(noTables)).toBe(false);
  });

  it("read the kind picked, and nothing for a shop that has not picked or a name it does not know", async () => {
    const stand = cloud({ data: { shopType: "cafe" } }, { data: { shopType: null } }, { data: { shopType: "food_truck" } }, { data: { shopType: "stall" } }, { data: { shopType: "retail" } });
    try {
      expect(await getShopType("https://cloud.test", "tok")).toBe("cafe");
      expect(await getShopType("https://cloud.test", "tok")).toBeNull();
      expect(await getShopType("https://cloud.test", "tok")).toBeNull();
      expect(await getShopType("https://cloud.test", "tok")).toBe("stall");
      expect(await getShopType("https://cloud.test", "tok")).toBe("retail");
      expect(stand.calls[0].auth).toBe("Bearer tok");
      expect(stand.calls[0].query).toContain("shopType");
    } finally {
      stand.restore();
    }
  });

  it("apply a kind by the cloud's name and give back the settings it started", async () => {
    const pay = { inPerson: false, card: true, bankTransfer: false };
    const stand = cloud({ data: { applyShopType: { settings: { stripe: true, table: true, collection: true, payments: { table: pay, collection: pay, delivery: pay } } } } });
    try {
      const set = await applyShopType("https://cloud.test", "tok", "restaurant");
      expect(set.stripe).toBe(true);
      expect(stand.calls[0].variables).toEqual({ t: "restaurant" });
      expect(stand.calls[0].query).toContain("applyShopType(type: $t)");
      expect(stand.calls[0].query).toContain("payments { table { inPerson card bankTransfer }");
    } finally {
      stand.restore();
    }
  });
});
