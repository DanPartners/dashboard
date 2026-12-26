import { afterEach, describe, expect, it, vi } from "vitest";
import { graphql, GraphQLDanClient, unanswered } from "./graphql-client";
import type { Addon } from "./types";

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
    // Asked with the label of an item that comes ready packed (DAN-311), with "none of the 14" (DAN-211, text 55) and the sets that cannot be made (DAN-261), then with those sets alone, then stock counts (DAN-138), then constraints, then drafts, then options, then photos, then none of them.
    expect(asked).toHaveLength(9);
    expect(asked.shift()).toContain("readyPacked labelText");
    expect(asked.some((query) => query.includes("readyPacked"))).toBe(false);
    expect(asked.shift()).toContain("noAllergens");
    expect(asked.shift()).toContain("shortSets");
    expect(asked.some((query) => query.includes("noAllergens"))).toBe(false);
    expect(asked[0]).not.toContain("shortSets");
    expect(asked[0]).toContain("remaining");
    expect(asked[0]).toContain("constraints");
    // The dish's own constraints, not only its choices'.
    expect(asked[0]).toContain("allergens constraints soldOut");
    // Stations are gone (DAN-93): never asked.
    expect(asked.some((query) => query.includes("station"))).toBe(false);
    expect(asked[1]).toContain("constraints");
    expect(asked[1]).not.toContain("remaining");
    expect(asked[2]).toContain("draft");
    expect(asked[2]).not.toContain("constraints");
    expect(asked[3]).toContain("options");
    expect(asked[3]).not.toContain("draft");
    expect(asked[4]).not.toContain("options");
    expect(asked[5]).not.toContain("photo");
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

describe("a cloud from before the label of a ready-packed item (DAN-311)", () => {
  const older = (asked: { query: string; variables: { patch?: object; input?: object } }[]) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const sent = JSON.parse(String(init.body)) as { query: string; variables: { patch?: object; input?: object } };
        asked.push(sent);
        if (/readyPacked|labelText/.test(sent.query)) return reply({ data: null, errors: [{ message: 'Unknown field "readyPacked" on type "Item".' }] });
        const item = { id: "item-81", number: 81, allergens: [], noAllergens: true };
        return reply({ data: { updateItem: item, createItem: item } });
      }),
    );

  it("still saves an item that is not one, once, and keeps the rest of what was typed", async () => {
    const asked: Parameters<typeof older>[0] = [];
    older(asked);
    const client = new GraphQLDanClient("http://shop.test", "token");
    await client.updateMenuItem("item-81", { pricePence: 800, noAllergens: true });
    expect(asked.map((sent) => sent.variables.patch)).toEqual([{ pricePence: 800, noAllergens: true }, { pricePence: 800, noAllergens: true }]);
    asked.length = 0;
    await client.createMenuItem({ number: 82, categoryId: "c", nameEn: "Tea", nameZh: "", pricePence: 200, readyPacked: false, labelText: "" });
    expect(asked.at(-1)!.variables.input).toEqual({ number: 82, categoryId: "c", nameEn: "Tea", nameZh: "", pricePence: 200 });
  });

  it("never drops what the owner typed from the label without a word", async () => {
    const asked: Parameters<typeof older>[0] = [];
    older(asked);
    const client = new GraphQLDanClient("http://shop.test", "token");
    await expect(client.updateMenuItem("item-81", { readyPacked: true, labelText: "Carbonated water, sugar." })).rejects.toMatchObject({ code: "bad_response" });
    await expect(client.createMenuItem({ number: 82, categoryId: "c", nameEn: "Cola", nameZh: "", pricePence: 200, readyPacked: true })).rejects.toMatchObject({ code: "bad_response" });
    expect(asked).toHaveLength(2);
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

describe("a cloud from before open and closed (DAN-88)", () => {
  it("reads the ordering settings without it, so the switch stays hidden", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("opening")) return reply({ data: null, errors: [{ message: 'Unknown field "opening" on type "Query".' }] });
        return reply({ data: { orderingSettings: { settings: { till: true, table: true, collection: true, delivery: false, uberDirect: false, payInPerson: true, stripe: false, bankTransfer: false, deliveryFeePence: null, deliveryMinimumPence: null, payments: null }, bank: null, uberReady: false } } });
      }),
    );
    const client = new GraphQLDanClient("http://shop.test", "token");
    const setup = await client.getOrderingSettings();
    expect(setup.opening ?? null).toBeNull();
    expect(setup.settings.collection).toBe(true);
    // With who runs the shop first (DAN-312), then when a table pays (DAN-239), the ways customers can order (DAN-220), the kind of shop (DAN-143), the estimated wait's switch (DAN-58), then with open and closed, then without either.
    expect(asked).toHaveLength(10);
    expect(asked[9]).not.toContain("opening");
  });
});

describe("a cloud from before the estimated wait (DAN-58)", () => {
  it("reads the ordering settings without the switch, so it stays hidden", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("showWait")) return reply({ data: null, errors: [{ message: 'Unknown field "showWait" on type "OrderingSetup".' }] });
        return reply({
          data: {
            orderingSettings: { settings: { till: true, table: false, collection: true, delivery: false, uberDirect: false, payInPerson: true, stripe: true, bankTransfer: false, deliveryFeePence: null, deliveryMinimumPence: null, payments: null }, bank: null, uberReady: false },
            opening: { open: true, reason: "owner", since: null },
          },
        });
      }),
    );
    const client = new GraphQLDanClient("http://shop.test", "token");
    const setup = await client.getOrderingSettings();
    expect(setup.showWait).toBeUndefined();
    expect(setup.opening?.open).toBe(true);
    expect(asked).toHaveLength(9);
    expect(asked[7]).toContain("showWait");
    expect(asked[8]).not.toContain("showWait");
  });
});

describe("a cloud from before the ways customers can order by now (DAN-220)", () => {
  it("reads the ordering settings without them, so the dashboard does not say whether customers can order", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("waysReady")) return reply({ data: null, errors: [{ message: 'Unknown field "waysReady" on type "Query".' }] });
        return reply({
          data: {
            orderingSettings: { settings: { till: true, table: false, collection: true, delivery: false, uberDirect: false, payInPerson: false, stripe: true, bankTransfer: false, deliveryFeePence: 0, deliveryMinimumPence: 0, payments: null }, bank: null, showWait: false, uberReady: false },
            opening: { open: true, reason: "owner", since: null },
            shopType: "takeaway",
          },
        });
      }),
    );
    const setup = await new GraphQLDanClient("http://shop.test", "token").getOrderingSettings();
    expect(setup.waysReady).toBeUndefined();
    expect(setup.shopType).toBe("takeaway");
    expect(setup.opening?.open).toBe(true);
    expect(asked).toHaveLength(7);
    expect(asked[6]).not.toContain("waysReady");
  });
});

describe("a cloud from before it asked who runs the shop (DAN-312)", () => {
  it("reads which ways work without it, with the settings and by themselves, and asks nothing of the owner", async () => {
    const waysReady = { table: false, collection: true, delivery: false, cards: true, phoneNeeded: false, cardsState: "ready", payoutsHeld: false };
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("businessNeeded")) return reply({ data: null, errors: [{ message: 'Unknown field "businessNeeded" on type "WaysReady".' }] });
        return reply({ data: { orderingSettings: { settings: { payments: null }, bank: null, showWait: false, tablePaysAtEnd: true, uberReady: false }, opening: { open: true, reason: "owner", since: null, full: [] }, shopType: "takeaway", waysReady } });
      }),
    );
    const client = new GraphQLDanClient("http://shop.test", "token");
    const setup = await client.getOrderingSettings();
    expect(setup.waysReady).toEqual(waysReady);
    expect(setup.waysReady?.businessNeeded).toBeUndefined();
    expect(await client.getWaysReady()).toEqual(waysReady);
    // One question more each time, and what it did know is not lost with it.
    expect(asked).toHaveLength(4);
    expect(asked[1]).toContain("cardsState payoutsHeld");
    expect(asked[1]).toContain("full { kind limit }");
  });
});

describe("a cloud from before a shop needed a phone number to open (DAN-273)", () => {
  it("reads which ways work without it, with the settings and after they are saved, and asks for no number", async () => {
    const waysReady = { table: false, collection: true, delivery: false, cards: true };
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("phoneNeeded")) return reply({ data: null, errors: [{ message: 'Unknown field "phoneNeeded" on type "WaysReady".' }] });
        return reply({ data: { orderingSettings: { settings: { payments: null }, bank: null, showWait: false, tablePaysAtEnd: true, uberReady: false }, opening: { open: true, reason: "owner", since: null }, shopType: "takeaway", waysReady } });
      }),
    );
    const client = new GraphQLDanClient("http://shop.test", "token");
    const setup = await client.getOrderingSettings();
    expect(setup.waysReady).toEqual(waysReady);
    expect(setup.tablePaysAtEnd).toBe(true);
    expect(await client.getWaysReady()).toEqual(waysReady);
    expect(asked).toHaveLength(9);
  });

  it("reads an order's record without the settled sums", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("settledPence")) return reply({ data: null, errors: [{ message: 'Unknown field "settledPence" on type "OrderEdit".' }] });
        return reply({ data: { orderEdits: [{ id: "e1", kind: "edit" }] } });
      }),
    );
    expect(await new GraphQLDanClient("http://shop.test", "token").getOrderEdits("o1")).toHaveLength(1);
    expect(asked[1]).toContain("detail");
  });
});

describe("a cloud from before the owner said when a table pays (DAN-239)", () => {
  it("reads the ordering settings without it, so there is no choice to show and every order to pay is paid first", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("tablePaysAtEnd")) return reply({ data: null, errors: [{ message: 'Unknown field "tablePaysAtEnd" on type "OrderingSetup".' }] });
        return reply({
          data: {
            orderingSettings: { settings: { till: true, table: true, collection: false, delivery: false, uberDirect: false, payInPerson: true, stripe: false, bankTransfer: false, deliveryFeePence: 0, deliveryMinimumPence: 0, payments: null }, bank: null, showWait: false, uberReady: false },
            opening: { open: true, reason: "owner", since: null },
            shopType: "restaurant",
            waysReady: { table: true, collection: false, delivery: false, cards: false },
          },
        });
      }),
    );
    const setup = await new GraphQLDanClient("http://shop.test", "token").getOrderingSettings();
    expect(setup.tablePaysAtEnd).toBeUndefined();
    expect(setup.waysReady?.table).toBe(true);
    expect(setup.shopType).toBe("restaurant");
    expect(asked).toHaveLength(6);
    expect(asked[5]).toContain("waysReady");
  });
});

describe("a cloud from before the kind of shop (DAN-143)", () => {
  it("reads the ordering settings without it, so the kind is counted by what the shop offers and Settings shows no picker", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("shopType")) return reply({ data: null, errors: [{ message: 'Unknown field "shopType" on type "Query".' }] });
        return reply({
          data: {
            orderingSettings: { settings: { till: true, table: true, collection: false, delivery: false, uberDirect: false, payInPerson: true, stripe: true, bankTransfer: false, deliveryFeePence: null, deliveryMinimumPence: null, payments: null }, bank: null, showWait: false, uberReady: false },
            opening: { open: true, reason: "owner", since: null },
          },
        });
      }),
    );
    const client = new GraphQLDanClient("http://shop.test", "token");
    const setup = await client.getOrderingSettings();
    expect(setup.shopType).toBeUndefined();
    expect(setup.showWait).toBe(false);
    expect(asked).toHaveLength(8);
    expect(asked[6]).toContain("shopType");
    expect(asked[7]).not.toContain("shopType");
  });

  it("reads the kind the cloud gives, and none for a name it does not know", async () => {
    for (const [given, read] of [["cafe", "cafe"], [null, null], ["food_truck", null]] as const) {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          reply({
            data: {
              orderingSettings: { settings: { till: true, table: false, collection: true, delivery: false, uberDirect: false, payInPerson: false, stripe: true, bankTransfer: false, deliveryFeePence: 0, deliveryMinimumPence: 0, payments: null }, bank: null, showWait: false, uberReady: false },
              opening: { open: true, reason: "owner", since: null },
              shopType: given,
            },
          }),
        ),
      );
      const setup = await new GraphQLDanClient("http://shop.test", "token").getOrderingSettings();
      expect(setup.shopType).toBe(read);
    }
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
    // With the age check (DAN-296), with a bank transfer's reference (DAN-272), with whether Square shows the first items (DAN-253), with the way it was paid online (DAN-244), with card payments on Square, with promo codes (DAN-67), with who took it (DAN-44), with options, then without. How it was paid in person is no longer asked (DAN-91).
    expect(asked).toHaveLength(11);
    expect(asked[7]).toContain("promo");
    expect(asked[8]).toContain("takenBy");
    expect(asked[8]).not.toContain("promo");
    expect(asked[7]).not.toContain("paidWith");
    expect(asked[9]).toContain("amountPence");
    expect(asked[10]).toContain("paidPence");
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

describe("a cloud from before an extra's allergens (DAN-310)", () => {
  const cheese: Addon = { id: "cheese", nameEn: "Extra cheese", nameZh: "加芝士", scope: "item", level: "item", targets: ["item-81"], kind: "fixed", value: 120, auto: false, required: false, channels: "both" };
  const milk: Addon = { ...cheese, constraints: ["allergens/milk"], allergens: ["milk"], noAllergens: false };
  function server(knows: boolean) {
    const asked: { query: string; variables: { addons?: Record<string, unknown>[] } }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { query: string; variables: { addons?: Record<string, unknown>[] } };
        asked.push(body);
        if (!knows && /noAllergens/.test(JSON.stringify(body))) return reply({ data: null, errors: [{ message: 'Unknown field "noAllergens" on type "Addon".' }] });
        return reply({ data: body.query.includes("updateAddons") ? { updateAddons: knows ? [milk] : [cheese] } : { addons: knows ? [milk] : [cheese] } });
      }),
    );
    return asked;
  }

  it("asks what each extra brings, and sends it back as it is ticked", async () => {
    const asked = server(true);
    const client = new GraphQLDanClient("http://shop.test", "token");
    expect(await client.getAddons()).toEqual([milk]);
    await client.updateAddons([milk]);
    // The constraints say the allergens too, so those alone are sent.
    expect(asked.at(-1)!.variables.addons![0]).toMatchObject({ constraints: ["allergens/milk"], noAllergens: false });
    expect(asked.at(-1)!.variables.addons![0]).not.toHaveProperty("allergens");
    expect(asked).toHaveLength(2);
  });

  it("reads and saves the extras of an older one, and never drops what the owner ticked without a word", async () => {
    const asked = server(false);
    const client = new GraphQLDanClient("http://shop.test", "token");
    expect(await client.getAddons()).toEqual([cheese]);
    expect(await client.updateAddons([cheese])).toEqual([cheese]);
    expect(asked.at(-1)!.variables.addons![0]).not.toHaveProperty("constraints");
    expect(asked.at(-1)!.variables.addons![0]).toMatchObject({ level: "item", targets: ["item-81"] });
    await expect(client.updateAddons([milk])).rejects.toMatchObject({ code: "server_too_old" });
    await expect(client.updateAddons([{ ...cheese, constraints: [], noAllergens: true }])).rejects.toMatchObject({ code: "server_too_old" });
  });
});

describe("a shop server from before add-on levels (DAN-86)", () => {
  const old = { id: "sauce", nameEn: "Sauce", nameZh: "Sauce", scope: "item", kind: "fixed", value: 50, auto: false, required: false, channels: "both" };
  function server() {
    const asked: { query: string; variables: { addons?: Record<string, unknown>[] } }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { query: string; variables: { addons?: Record<string, unknown>[] } };
        asked.push(body);
        if (/\blevel\b/.test(body.query)) return reply({ data: null, errors: [{ message: 'Unknown field "level" on type "Addon".' }] });
        return reply({ data: body.query.includes("updateAddons") ? { updateAddons: body.variables.addons } : { addons: [old] } });
      }),
    );
    return asked;
  }

  it("reads an add-on on items as an extra on every category", async () => {
    const asked = server();
    const client = new GraphQLDanClient("http://shop.test", "token");
    const addons = await client.getAddons();
    expect(addons).toHaveLength(1);
    expect([addons[0].scope, addons[0].level, addons[0].targets]).toEqual(["item", "category", []]);
    // With what each brings, then without that, then without the levels.
    expect(asked).toHaveLength(3);
    expect(asked[2].query).not.toContain("level");
  });

  it("saves what that server understands, and says so for an extra on one item", async () => {
    const asked = server();
    const client = new GraphQLDanClient("http://shop.test", "token");
    const every = { ...old, level: "category", targets: [] } as unknown as Addon;
    const saved = await client.updateAddons([every]);
    expect(saved[0].level).toBe("category");
    expect(asked.at(-1)!.variables.addons![0]).not.toHaveProperty("level");
    const before = asked.length;
    await expect(client.updateAddons([{ ...every, level: "item", targets: ["item-81"] }])).rejects.toMatchObject({ code: "server_too_old" });
    // Asked with what each brings and with the levels, and not a third time.
    expect(asked.length).toBe(before + 2);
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
    // Asked with a bank transfer's reference (DAN-272), with whether Square shows the first items (DAN-253), with the way it was paid online (DAN-244), with card payments on Square, with promo codes, with who took it, with options and add-ons, then with the owner's changes, then without any of them.
    expect(asked).toHaveLength(12);
    expect(asked[11]).toContain("columnRemap");
    expect(asked[11]).not.toContain("paidPence");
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
    // Asked with a bank transfer's reference (DAN-272), with whether Square shows the first items (DAN-253), with the way it was paid online (DAN-244), with card payments on Square, with promo codes, with who took it, with options and add-ons, then with the owner's changes, then with board columns, then with couriers, then with none of them.
    expect(asked).toHaveLength(14);
    expect(asked[13]).toContain("deliveryBy");
    expect(asked[13]).not.toContain("courier");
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

describe("a shop server from before who took each order (DAN-44)", () => {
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
    // With the age check (DAN-296), with a bank transfer's reference (DAN-272), with whether Square shows the first items (DAN-253), with the way it was paid online (DAN-244), with card payments on Square, with promo codes and who took it, with who took it, then without.
    expect(asked).toHaveLength(10);
    expect(asked[9]).toContain("paidPence");
    expect(asked[9]).not.toContain("takenBy");
  });
});

describe("a cloud from before promo codes (DAN-67)", () => {
  it("still gives the board, asked again without the code and free orders", async () => {
    vi.resetModules();
    const { GraphQLDanClient: Fresh } = await import("./graphql-client");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (/\bpromo\b|\bfree\b/.test(query)) return reply({ data: null, errors: [{ message: 'Unknown field "promo" on type "Order".' }] });
        return reply({ data: { orders: [{ id: "o1", takenBy: { id: "owner", name: "Owner" } }] } });
      }),
    );
    const { orders } = await new Fresh("http://shop.test", "token").getOrders();
    expect(orders[0].takenBy?.name).toBe("Owner");
    expect(asked).toHaveLength(9);
    expect(asked[2]).toContain("promo { codeId code kind value amountPence }");
    expect(asked[2]).toContain("payment { free }");
    expect(asked[8]).toContain("takenBy");
    expect(asked[8]).not.toMatch(/\bpromo\b|\bfree\b/);
  });
});

describe("a cloud from before card payments on Square were told apart (DAN-243)", () => {
  it("still gives the board, asked again without it", async () => {
    vi.resetModules();
    const { GraphQLDanClient: Fresh } = await import("./graphql-client");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("paidOnSquare")) return reply({ data: null, errors: [{ message: 'Unknown field "paidOnSquare" on type "Order".' }] });
        return reply({ data: { orders: [{ id: "o1", refund: "failed" }] } });
      }),
    );
    const { orders } = await new Fresh("http://shop.test", "token").getOrders();
    expect(orders[0].refund).toBe("failed");
    expect(asked).toHaveLength(8);
    expect(asked[7]).toContain("promo {");
  });
});

describe("a cloud from before the way an order was paid online was kept (DAN-244)", () => {
  it("still gives the board, asked again without it", async () => {
    vi.resetModules();
    const { GraphQLDanClient: Fresh } = await import("./graphql-client");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("onlineWay")) return reply({ data: null, errors: [{ message: 'Unknown field "onlineWay" on type "OrderPayment".' }] });
        return reply({ data: { orders: [{ id: "o1", payment: { method: "card", status: "paid" } }] } });
      }),
    );
    const { orders } = await new Fresh("http://shop.test", "token").getOrders();
    expect(orders[0].payment).toEqual({ method: "card", status: "paid" });
    expect(asked).toHaveLength(7);
    expect(asked[5]).toContain("payment { onlineWay }");
    expect(asked[6]).toContain("paidOnSquare");
  });
});

describe("a cloud from before Square was told of changes (DAN-253)", () => {
  it("still gives the board, asked again without it", async () => {
    vi.resetModules();
    const { GraphQLDanClient: Fresh } = await import("./graphql-client");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("squareShowsFirst")) return reply({ data: null, errors: [{ message: 'Unknown field "squareShowsFirst" on type "Order".' }] });
        return reply({ data: { orders: [{ id: "o1", paidOnSquare: true }] } });
      }),
    );
    const { orders } = await new Fresh("http://shop.test", "token").getOrders();
    expect(orders[0].paidOnSquare).toBe(true);
    expect(asked).toHaveLength(6);
    expect(asked[5]).toContain("payment { onlineWay }");
  });
});

describe("a cloud from before it kept a bank transfer's reference (DAN-272)", () => {
  it("still gives the board, asked again without it", async () => {
    vi.resetModules();
    const { GraphQLDanClient: Fresh } = await import("./graphql-client");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("bankReference")) return reply({ data: null, errors: [{ message: 'Unknown field "bankReference" on type "Order".' }] });
        return reply({ data: { orders: [{ id: "o1", squareShowsFirst: false }] } });
      }),
    );
    const { orders } = await new Fresh("http://shop.test", "token").getOrders();
    expect(orders).toHaveLength(1);
    expect(asked).toHaveLength(5);
    expect(asked[4]).toContain("squareShowsFirst");
  });
});

describe("a cloud from before it said whose ID to check (DAN-296)", () => {
  it("still gives the board, asked again without it", async () => {
    vi.resetModules();
    const { GraphQLDanClient: Fresh } = await import("./graphql-client");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("ageCheck")) return reply({ data: null, errors: [{ message: 'Unknown field "ageCheck" on type "Order".' }] });
        return reply({ data: { orders: [{ id: "o1", bankReference: null }] } });
      }),
    );
    const { orders } = await new Fresh("http://shop.test", "token").getOrders();
    expect(orders).toHaveLength(1);
    expect(asked).toHaveLength(4);
    expect(asked[3]).toContain("bankReference");
  });
});

describe("a cloud from before an order kept its allergens (DAN-308)", () => {
  it("still gives the board, asked again without them", async () => {
    vi.resetModules();
    const { GraphQLDanClient: Fresh } = await import("./graphql-client");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("notGivenFor")) return reply({ data: null, errors: [{ message: 'Unknown field "allergens" on type "OrderLine".' }] });
        return reply({ data: { orders: [{ id: "o1", ageCheck: false }] } });
      }),
    );
    const { orders } = await new Fresh("http://shop.test", "token").getOrders();
    expect(orders).toHaveLength(1);
    expect(asked).toHaveLength(2);
    expect(asked[0]).toContain("lines { allergens { listed { id nameEn nameZh } notGivenFor { nameEn nameZh } } }");
    // Everything else is asked for as before.
    expect(asked[1]).toContain("orders(olderOpen: true) {");
    expect(asked[1]).toContain("ageCheck");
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
    expect(sent).toHaveLength(5);
    // First as it is now (with the label, with "none of the 14", then with counts, then without): everything in the one field, each choice with its allergens in step.
    for (const { patch } of sent.slice(0, 4)) expect(patch.constraints).toEqual(["allergens/soya", "g-legal/e-18"]);
    // Then as a server from before takes it: allergens only, on the item and on each choice.
    expect(sent[4].patch).toEqual({
      allergens: ["soya"],
      options: [{ id: "size", nameEn: "Size", nameZh: "Size", kind: "one", choices: [{ id: "large", nameEn: "Large", nameZh: "Large", pricePence: 100, allergens: ["eggs"] }] }],
    });
    expect(saved.constraints).toEqual(["allergens/soya"]);
  });

  it("that has groups and does not say whether the owner has a choice is asked once more without it, and keeps the shop's own groups (DAN-309)", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("askFixed")) return reply({ data: null, errors: [{ message: 'Unknown field "askFixed" on type "ConstraintGroup".' }] });
        const group = { nameEn: "", nameZh: "", entries: [], confirmEn: "", confirmZh: "", ask: "when_tagged", on: true };
        return reply({ data: { constraintGroups: [{ ...group, id: "allergens", locked: true }, { ...group, id: "g-legal", locked: false }] } });
      }),
    );
    const groups = await new GraphQLDanClient("http://shop.test", "token").getConstraintGroups();
    expect(groups.map((group) => [group.id, group.askFixed])).toEqual([
      ["allergens", false],
      ["g-legal", false],
    ]);
    expect(asked).toHaveLength(2);
  });

  it("has the allergens group alone, asked, without asking for anything else", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        return reply({ data: null, errors: [{ message: 'Unknown field "constraintGroups" on type "Query".' }] });
      }),
    );
    const groups = await new GraphQLDanClient("http://shop.test", "token").getConstraintGroups();
    expect(groups.map((group) => [group.id, group.on, group.locked])).toEqual([["allergens", true, true]]);
    expect(asked).toHaveLength(2);
  });
});

describe("a shop server from before paying in person (DAN-75)", () => {
  const unknown = (what: string) => reply({ data: null, errors: [{ message: `Unknown field "${what}".` }] });

  it("still takes an order: sent again without how it is paid, once", async () => {
    vi.resetModules();
    const { GraphQLDanClient: Fresh } = await import("./graphql-client");
    const sent: { query: string; input: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query, variables } = JSON.parse(String(init.body)) as { query: string; variables: { input: Record<string, unknown> } };
        sent.push({ query, input: variables.input });
        if ("pay" in variables.input) return unknown("pay");
        return reply({ data: { createOrder: { id: "o1", number: 7, payment: null } } });
      }),
    );
    const order = await new Fresh("http://shop.test", "token").createOrder({ source: "counter", fulfilment: "collection", lines: [{ number: 81, qty: 1 }], pay: "paid" });
    expect(order.number).toBe(7);
    expect(order.payment).toBeNull();
    // Paid, then the way a cloud from before Paid only knew it (cash), then without paying at all.
    expect(sent).toHaveLength(3);
    expect(sent[0].input.pay).toBe("paid");
    expect(sent[1].input.pay).toBe("cash");
    expect("pay" in sent[2].input).toBe(false);
  });

  it("asks a cloud from before send keys once more, without the key and the same in all else (DAN-257)", async () => {
    const sent: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { variables } = JSON.parse(String(init.body)) as { variables: { input: Record<string, unknown> } };
        sent.push(variables.input);
        if ("sendKey" in variables.input) return unknown("sendKey");
        return reply({ data: { createOrder: { id: "o1", number: 7, payment: { method: "at_shop", status: "due" } } } });
      }),
    );
    const slip = { source: "counter" as const, fulfilment: "collection" as const, lines: [{ number: 81, qty: 1 }], pay: "later" as const };
    expect((await new GraphQLDanClient("http://shop.test", "token").createOrder({ ...slip, sendKey: "k".repeat(32) })).number).toBe(7);
    expect(sent).toEqual([{ ...slip, sendKey: "k".repeat(32) }, slip]);
  });

  it("does not send an order again by itself when its answer is lost or cannot be read: the shop may have it (DAN-257)", async () => {
    const page = (status: number) => new Response("<html>Bad gateway</html>", { status });
    for (const [answer, code] of [
      [() => Promise.reject(new TypeError("Failed to fetch")), "unreachable"],
      [() => Promise.resolve(page(502)), "unreachable"],
      [() => Promise.resolve(page(200)), "unreachable"],
      [() => Promise.resolve(new Response("", { status: 504 })), "unreachable"],
    ] as const) {
      const sent: unknown[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn((_url: string, init: RequestInit) => {
          sent.push(init.body);
          return answer();
        }),
      );
      await expect(
        new GraphQLDanClient("http://shop.test", "token").createOrder({ source: "counter", fulfilment: "collection", lines: [{ number: 81, qty: 1 }], pay: "paid", sendKey: "k".repeat(32) }),
      ).rejects.toMatchObject({ code });
      expect(sent).toHaveLength(1);
    }
  });

  it("does not send an order twice for any other refusal", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        sent.push(init.body);
        return reply({ data: null, errors: [{ message: "Paid first.", extensions: { code: "payment_required" } }] });
      }),
    );
    await expect(
      new GraphQLDanClient("http://shop.test", "token").createOrder({ source: "counter", fulfilment: "collection", lines: [{ number: 81, qty: 1 }], pay: "later" }),
    ).rejects.toMatchObject({ code: "payment_required" });
    expect(sent).toHaveLength(1);
  });

  it("reads a cloud from before Paid only: cash and card machine are paid in person, and Paid is marked as cash (DAN-91)", async () => {
    const asked: { query: string; variables: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { query: string; variables: Record<string, unknown> };
        asked.push(body);
        if (body.query.includes("paidInPersonPence")) return unknown("paidInPersonPence");
        if (body.query.includes("markOrderPaid(id: $id)")) return unknown("with");
        if (body.query.includes("markOrderPaid")) return reply({ data: { markOrderPaid: { id: "o1", payment: { method: "at_shop", status: "paid" } } } });
        return reply({ data: { sales: { range: "today", orderCount: 3, totalPence: 2400, cashPence: 500, cardMachinePence: 700, toPayPence: 300 } } });
      }),
    );
    const client = new GraphQLDanClient("http://shop.test", "token");
    const sales = await client.getSales("today");
    expect(sales.paidInPersonPence).toBe(1200);
    expect(sales.toPayPence).toBe(300);
    expect("cashPence" in sales).toBe(false);
    const paid = await client.markOrderPaid("o1");
    expect(paid.payment?.status).toBe("paid");
    expect(asked[asked.length - 1].query).toContain("with: cash");
  });

  it("gives sales without the sums", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("paidInPersonPence")) return unknown("paidInPersonPence");
        if (query.includes("cashPence")) return unknown("cashPence");
        return reply({ data: { sales: { range: "today", orderCount: 3, totalPence: 2400 } } });
      }),
    );
    const client = new GraphQLDanClient("http://shop.test", "token");
    const sales = await client.getSales("today");
    expect(sales.totalPence).toBe(2400);
    expect(sales.paidInPersonPence).toBeUndefined();
    // Sales with paid in person, with cash and card machine, and without.
    expect(asked).toHaveLength(3);
    expect(asked[2]).not.toContain("cashPence");
  });
});

describe("a cloud from before late bank transfers (DAN-272)", () => {
  it("still lists the ones that wait, and none as late", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("late")) return reply({ data: null, errors: [{ message: 'Unknown argument "late" on field "awaitingPayments" of type "Query".' }] });
        return reply({ data: { awaitingPayments: [{ id: "held-1", reference: "GD-2CV79F" }] } });
      }),
    );
    const list = await new GraphQLDanClient("http://shop.test", "token").getAwaitingPayments();
    expect(list).toEqual([{ id: "held-1", reference: "GD-2CV79F", state: "awaiting", endedAt: null }]);
    expect(asked).toHaveLength(2);
  });

  it("a cloud that knows them is asked once, with the late ones", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        asked.push((JSON.parse(String(init.body)) as { query: string }).query);
        return reply({ data: { awaitingPayments: [{ id: "held-1", reference: "GD-2CV79F", state: "rejected", endedAt: "2026-12-24T19:25:00.000Z" }] } });
      }),
    );
    expect((await new GraphQLDanClient("http://shop.test", "token").getAwaitingPayments())[0].state).toBe("rejected");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("awaitingPayments(late: true)");
    expect(asked[0]).toContain("state endedAt");
  });
});

describe("a cloud from before the board held every older open order (DAN-211, text 67)", () => {
  it("asks for them, and without them of a cloud that does not know the argument", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        asked.push(query);
        if (query.includes("olderOpen")) return reply({ data: null, errors: [{ message: 'Unknown argument "olderOpen" on field "Query.orders".' }] });
        return reply({ data: { orders: [] } });
      }),
    );
    vi.resetModules();
    const { GraphQLDanClient: Fresh } = await import("./graphql-client");
    await new Fresh("http://shop.test", "token").getOrders();
    expect(asked).toHaveLength(3);
    expect(asked[0]).toContain("orders(olderOpen: true) {");
    expect(asked[2]).toContain("orders {");
    expect(asked[2]).toContain("ageCheck");
  });
});

describe("an answer that is not whole, or never comes (DAN-211, text 49)", () => {
  const client = () => new GraphQLDanClient("http://shop.test", "token");
  const cut = () => new Response('{"data":{"orders":[{"id":"o1","lin', { status: 200, headers: { "content-type": "application/json" } });

  it("keeps asking the whole question about orders, however often the answer breaks off", async () => {
    const asked: string[] = [];
    let cuts = 10;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        asked.push((JSON.parse(String(init.body)) as { query: string }).query);
        return cuts-- > 0 ? cut() : reply({ data: { orders: [] } });
      }),
    );
    for (let i = 0; i < 10; i += 1) await expect(client().getOrders()).rejects.toMatchObject({ code: "unreachable" });
    await client().getOrders();
    expect(asked).toHaveLength(11);
    expect(asked[10]).toContain("options { groupId");
    expect(asked[10]).toBe(asked[0]);
  });

  it("never fills settings that could not be read with Dan's starting settings, and asks once", async () => {
    const fetched = vi.fn(async () => cut());
    vi.stubGlobal("fetch", fetched);
    await expect(client().getOrderingSettings()).rejects.toMatchObject({ code: "unreachable" });
    await expect(client().getBoard()).rejects.toMatchObject({ code: "unreachable" });
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it("does not mark an order paid a second time by itself", async () => {
    const fetched = vi.fn(async () => new Response("<html>Bad gateway</html>", { status: 502 }));
    vi.stubGlobal("fetch", fetched);
    await expect(client().markOrderPaid("o1")).rejects.toMatchObject({ code: "unreachable" });
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it("still reads 401 as signed out, whole or not", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 401 })));
    await expect(client().getOrders()).rejects.toMatchObject({ code: "unauthorized" });
  });

  it("ends a call after 20 seconds: a change says no answer, a read says too long, and a named limit is longer", async () => {
    vi.useFakeTimers();
    try {
      const stalled = ((_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))))) as unknown as typeof fetch;
      const ends = async (query: string, limitMs?: number) => {
        let code = "";
        void graphql("http://shop.test", query, {}, { fetchImpl: stalled, limitMs }).catch((error: { code: string }) => (code = error.code));
        await vi.advanceTimersByTimeAsync(19_999);
        const before = code;
        await vi.advanceTimersByTimeAsync(1);
        return [before, code];
      };
      expect(await ends("mutation Save { save }")).toEqual(["", "no_answer"]);
      expect(await ends("query Read { read }")).toEqual(["", "timeout"]);
      expect(await ends("mutation Slow { slow }", 60_000)).toEqual(["", ""]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("tells an answer nobody got from the cloud's own refusal", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({ data: null, errors: [{ message: 'Unknown field "x".' }] })));
    const refused = await graphql("http://shop.test", "{ x }").catch((error: unknown) => error);
    expect(unanswered(refused)).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => cut()));
    expect(unanswered(await graphql("http://shop.test", "{ x }").catch((error: unknown) => error))).toBe(true);
  });
});
