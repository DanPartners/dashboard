import { afterEach, describe, expect, it, vi } from "vitest";
import { GraphQLDanClient } from "./graphql-client";

const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

afterEach(() => vi.unstubAllGlobals());

describe("a shop server from before dish photos", () => {
  it("still gives the menu: asked again without the photo field", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("photo")) {
          return reply({ data: null, errors: [{ message: 'Unknown field "photo" on type "Item".' }] });
        }
        return reply({ data: { catalog: { categories: [], items: [{ id: "item-81", number: 81 }] } } });
      }),
    );
    const menu = await new GraphQLDanClient("http://shop.test", "token").getMenu();
    expect(menu.items[0].id).toBe("item-81");
    // Asked with constraints, then with drafts, then with options, then with photos, then with none of them.
    expect(asked).toHaveLength(5);
    expect(asked[0]).toContain("constraints");
    expect(asked[1]).toContain("draft");
    expect(asked[1]).not.toContain("constraints");
    expect(asked[2]).toContain("options");
    expect(asked[2]).not.toContain("draft");
    expect(asked[3]).not.toContain("options");
    expect(asked[4]).not.toContain("photo");
    // A server that does not say counts every dish as for sale.
    expect(menu.items[0].draft).toBe(false);
    // And a dish from before constraints carries its allergens, here none.
    expect(menu.items[0].constraints).toEqual([]);
  });

  it("still saves a dish, once", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("photo")) return reply({ data: null, errors: [{ message: 'Unknown field "photo" on type "Item".' }] });
        return reply({ data: { updateItem: { id: "item-81", soldOut: true } } });
      }),
    );
    const saved = await new GraphQLDanClient("http://shop.test", "token").updateMenuItem("item-81", { soldOut: true });
    expect(saved.id).toBe("item-81");
    expect(asked.filter((query) => !query.includes("photo"))).toHaveLength(1);
  });
});

describe("drafts on the wire", () => {
  it("asks for draft with every dish and sends a draft patch", async () => {
    const asked: { query: string; variables: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { query: string; variables: Record<string, unknown> };
        asked.push(body);
        if (body.query.includes("catalog")) return reply({ data: { catalog: { categories: [], items: [{ id: "item-1", draft: true }] } } });
        return reply({ data: { updateItem: { id: "item-1", draft: false } } });
      }),
    );
    const client = new GraphQLDanClient("http://shop.test", "token");
    expect((await client.getMenu()).items[0].draft).toBe(true);
    expect((await client.updateMenuItem("item-1", { draft: false })).draft).toBe(false);
    expect(asked).toHaveLength(2);
    expect(asked.every((call) => /\bdraft\b/.test(call.query.replace("Catalog", "")))).toBe(true);
    expect(asked[1].variables.patch).toEqual({ draft: false });
  });
});

describe("a shop server from before board columns", () => {
  it("gives the board without columns, and the four default columns", async () => {
    vi.resetModules();
    const { GraphQLDanClient: Fresh } = await import("./graphql-client");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (/\bcolumn(At|Remap)?\b/.test(query) || query.includes("board")) {
          return reply({ data: null, errors: [{ message: 'Unknown field "column" on type "Order".' }] });
        }
        return reply({ data: { orders: [{ id: "o1", courier: null }] } });
      }),
    );
    const client = new Fresh("http://shop.test", "token");
    const { orders } = await client.getOrders();
    expect(orders[0].id).toBe("o1");
    expect(asked.at(-1)).toContain("courier");
    expect((await client.getBoard()).columns.map((column) => column.id)).toEqual(["new", "preparing", "ready", "completed"]);
  });
});

describe("a shop server from before dish options and add-ons", () => {
  const before = (query: string) => /\b(addons|options|detail)\b/.test(query);

  it("still gives the board, asked again without them, and the menu with photos", async () => {
    vi.resetModules();
    const { GraphQLDanClient: Fresh } = await import("./graphql-client");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (before(query)) return reply({ data: null, errors: [{ message: 'Unknown field "addons" on type "Order".' }] });
        if (query.includes("catalog")) return reply({ data: { catalog: { categories: [], items: [{ id: "item-81", photo: "images/abc" }] } } });
        return reply({ data: { orders: [{ id: "o1", editCount: 2 }] } });
      }),
    );
    const client = new Fresh("http://shop.test", "token");
    const { orders } = await client.getOrders();
    expect(orders[0].editCount).toBe(2);
    // With who took it (DAN-44), with options, then without.
    expect(asked).toHaveLength(3);
    expect(asked[1]).toContain("amountPence");
    expect(asked[2]).toContain("paidPence");
    const menu = await client.getMenu();
    expect(menu.items[0].photo).toBe("images/abc");
    expect(asked.at(-1)).toContain("photo");
  });

  it("has no add-ons, and keeps the record without each line's detail", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (before(query)) return reply({ data: null, errors: [{ message: 'Unknown field "detail" on type "LineChange".' }] });
        return reply({ data: { orderEdits: [{ id: "e1", lines: [{ number: 81, beforeQty: 1, afterQty: 2 }] }] } });
      }),
    );
    const client = new GraphQLDanClient("http://shop.test", "token");
    expect(await client.getAddons()).toEqual([]);
    const record = await client.getOrderEdits("o1");
    expect(record[0].lines[0].afterQty).toBe(2);
    expect(asked.at(-1)).not.toContain("detail");
  });
});

describe("a shop server from before the owner could change an order", () => {
  it("still gives the board: asked again without the count of changes and what was paid", async () => {
    vi.resetModules();
    const { GraphQLDanClient: Fresh } = await import("./graphql-client");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("editCount")) return reply({ data: null, errors: [{ message: 'Unknown field "editCount" on type "Order".' }] });
        return reply({ data: { orders: [{ id: "o1", column: "ready" }] } });
      }),
    );
    const { orders } = await new Fresh("http://shop.test", "token").getOrders();
    expect(orders[0].column).toBe("ready");
    // Asked with options and add-ons, then with the owner's changes, then without either.
    expect(asked).toHaveLength(4);
    expect(asked[3]).toContain("columnRemap");
    expect(asked[3]).not.toContain("paidPence");
  });
});

describe("a shop server from before Uber couriers", () => {
  it("still gives the board, with delivery fees, asked again without the courier", async () => {
    vi.resetModules();
    const { GraphQLDanClient } = await import("./graphql-client");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("courier")) return reply({ data: null, errors: [{ message: 'Unknown field "courier" on type "Order".' }] });
        return reply({ data: { orders: [{ id: "o1", deliveryBy: "shop" }] } });
      }),
    );
    const { orders } = await new GraphQLDanClient("http://shop.test", "token").getOrders();
    expect(orders[0].deliveryBy).toBe("shop");
    // Asked with options and add-ons, then with the owner's changes, then with board columns, then with couriers, then with none of them.
    expect(asked).toHaveLength(6);
    expect(asked[5]).toContain("deliveryBy");
    expect(asked[5]).not.toContain("courier");
  });

  it("says Uber is not connected rather than failing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => reply({ data: null, errors: [{ message: 'Unknown field "uberOptions" on type "Query".' }] })),
    );
    const options = await new GraphQLDanClient("http://shop.test", "token").getUberOptions();
    expect(options.connected).toBe(false);
  });
});

describe("a shop server from before named staff", () => {
  it("still gives the board, asked again without who took each order", async () => {
    vi.resetModules();
    const { GraphQLDanClient: Fresh } = await import("./graphql-client");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("takenBy")) return reply({ data: null, errors: [{ message: 'Unknown field "takenBy" on type "Order".' }] });
        return reply({ data: { orders: [{ id: "o1", paidPence: 900 }] } });
      }),
    );
    const { orders } = await new Fresh("http://shop.test", "token").getOrders();
    expect(orders[0].paidPence).toBe(900);
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain("paidPence");
    expect(asked[1]).not.toContain("takenBy");
  });
});

describe("a shop server from before constraints", () => {
  it("is sent the dish's allergens alone, and saves it once", async () => {
    const sent: { query: string; patch: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query, variables } = JSON.parse(String(init.body)) as { query: string; variables: { patch: Record<string, unknown> } };
        sent.push({ query, patch: variables.patch });
        if (query.includes("constraints")) {
          return reply({ data: null, errors: [{ message: 'Unknown field "constraints" on type "Item".' }] });
        }
        return reply({ data: { updateItem: { id: "item-81", number: 81, allergens: ["soya"] } } });
      }),
    );
    const saved = await new GraphQLDanClient("http://shop.test", "token").updateMenuItem("item-81", {
      constraints: ["allergens/soya", "g-legal/e-18"],
      options: [{ id: "size", nameEn: "Size", nameZh: "Size", kind: "one", choices: [{ id: "large", nameEn: "Large", nameZh: "Large", pricePence: 100, allergens: [], constraints: ["allergens/eggs"] }] }],
    });
    expect(sent).toHaveLength(2);
    // First as it is now: everything in the one field, each choice with its allergens in step.
    expect(sent[0].patch.constraints).toEqual(["allergens/soya", "g-legal/e-18"]);
    // Then as a server from before takes it: allergens only, on the dish and on each choice.
    expect(sent[1].patch).toEqual({
      allergens: ["soya"],
      options: [{ id: "size", nameEn: "Size", nameZh: "Size", kind: "one", choices: [{ id: "large", nameEn: "Large", nameZh: "Large", pricePence: 100, allergens: ["eggs"] }] }],
    });
    expect(saved.constraints).toEqual(["allergens/soya"]);
  });

  it("has the allergens group alone, asked while its allergen check is on", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        if (query.includes("constraintGroups")) return reply({ data: null, errors: [{ message: 'Unknown field "constraintGroups" on type "Query".' }] });
        return reply({ data: { words: { allergenCheck: false } } });
      }),
    );
    const groups = await new GraphQLDanClient("http://shop.test", "token").getConstraintGroups();
    expect(groups.map((group) => [group.id, group.on, group.locked])).toEqual([["allergens", false, true]]);
  });
});
