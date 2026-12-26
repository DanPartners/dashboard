import { describe, expect, it } from "vitest";
import { dayKey, fulfilmentLabel, weekStartKey } from "./format";
import { DanError } from "./errors";
import { english } from "./i18n";
import { GraphQLDanClient, pingServer } from "./graphql-client";
import { MockDanServer } from "./testing/mock-server";
import { DEFAULT_ORDERING } from "./ordering";
import { nextOnlineDraft } from "./testing/online-drafts";
import { STAMP_GOAL } from "./testing/seed";
import { normalizeServerUrl } from "./url";

const now = new Date("2026-06-10T15:00:00.000Z");

function server() {
  return new MockDanServer({ now: () => now });
}

describe("server url", () => {
  it("accepts the cloud's address bare and with a trailing slash", () => {
    expect(normalizeServerUrl("localhost:2290")).toBe("http://localhost:2290");
    expect(normalizeServerUrl("https://cloud.dan.partners/")).toBe("https://cloud.dan.partners");
  });

  it("rejects empty, non-http, and credentialed addresses", () => {
    expect(() => normalizeServerUrl("  ")).toThrow(DanError);
    expect(() => normalizeServerUrl("javascript:alert(1)")).toThrow(DanError);
    expect(() => normalizeServerUrl("https://user:secret@shop.example")).toThrow(DanError);
  });
});

describe("mock shop", () => {
  it("is entered as its owner, with no sign-in (DAN-94)", () => {
    const shop = server();
    const session = shop.demoSession();
    expect(session.token).toBeTruthy();
    expect(session.staff).toMatchObject({ name: "Mei", role: "owner" });
    expect(session.shop).toMatchObject({ name: "Golden Dragon", nameZh: "金龍" });
  });

  it("prices an order from the menu and refuses a sold-out dish", async () => {
    const shop = server();
    const order = await shop.createOrder({
      source: "counter",
      fulfilment: "collection",
      lines: [
        { number: 80, qty: 2 },
        { number: 100, qty: 1 },
      ],
    });
    expect(order.totalPence).toBe(310 * 2 + 150);
    expect(order.status).toBe("preparing");
    expect(order.number).toBe(1857);

    await expect(
      shop.createOrder({ source: "counter", fulfilment: "collection", lines: [{ number: 23, qty: 1 }] }),
    ).rejects.toMatchObject({ code: "sold_out" });
  });

  it("keeps a draft patch, and refuses to sell a draft", async () => {
    const shop = server();
    const items = (await shop.getMenu()).items;
    expect(items.every((item) => item.draft === false)).toBe(true);
    const rice = items.find((item) => item.number === 80)!;
    expect((await shop.updateMenuItem(rice.id, { draft: true })).draft).toBe(true);
    expect((await shop.getMenu()).items.find((item) => item.number === 80)?.draft).toBe(true);
    await expect(shop.createOrder({ source: "counter", fulfilment: "collection", lines: [{ number: 80, qty: 1 }] })).rejects.toMatchObject({ code: "unknown_item" });
    expect((await shop.updateMenuItem(rice.id, { draft: false })).draft).toBe(false);
    await expect(shop.createOrder({ source: "counter", fulfilment: "collection", lines: [{ number: 80, qty: 1 }] })).resolves.toBeTruthy();
  });

  it("opens a set meal up into its parts without charging the parts twice", async () => {
    const shop = server();
    const order = await shop.createOrder({
      source: "counter",
      fulfilment: "collection",
      lines: [{ number: 201, qty: 1 }],
    });
    expect(order.totalPence).toBe(1240);
    expect(order.lines).toHaveLength(1);
    expect(order.lines[0].components.map((part) => part.number)).toEqual(expect.arrayContaining([25, 81, 2, 90]));
    expect(order.lines[0].components.every((part) => !("station" in part))).toBe(true);
  });

  it("moves an order one step at a time", async () => {
    const shop = server();
    const created = await shop.createOrder({
      source: "online",
      fulfilment: "collection",
      lines: [{ number: 71, qty: 1 }],
    });
    expect(created.status).toBe("new");
    await expect(shop.updateOrder(created.id, { status: "ready" })).rejects.toMatchObject({ code: "bad_status" });
    // To pay at the counter: it moves on all the same, and is still to pay (DAN-239).
    expect(created.payment).toEqual({ method: "at_shop", status: "due" });
    const preparing = await shop.updateOrder(created.id, { status: "preparing" });
    expect(preparing).toMatchObject({ status: "preparing", payment: { method: "at_shop", status: "due" } });
    expect(await shop.markOrderPaid(created.id)).toMatchObject({ status: "preparing", payment: { method: "at_shop", status: "paid" } });
  });

  it("answers the same send key with the same order, as it stands now (DAN-257)", async () => {
    const shop = server();
    const slip = { source: "counter" as const, fulfilment: "collection" as const, lines: [{ number: 71, qty: 1 }], pay: "later" as const };
    const placed = await shop.createOrder({ ...slip, sendKey: "a".repeat(32) });
    await shop.markOrderPaid(placed.id);
    const again = await shop.createOrder({ ...slip, sendKey: "a".repeat(32) });
    expect(again).toMatchObject({ id: placed.id, number: placed.number, payment: { status: "paid" } });
    // Another key, and none, is a new order each time.
    const others = [await shop.createOrder({ ...slip, sendKey: "b".repeat(32) }), await shop.createOrder(slip), await shop.createOrder(slip)];
    expect(new Set([placed.id, ...others.map((order) => order.id)]).size).toBe(4);
  });

  it("has a table pay at the end until the owner says before (DAN-239)", async () => {
    const shop = server();
    expect((await shop.getOrderingSettings()).tablePaysAtEnd).toBe(true);
    expect(await shop.setTablePaysAtEnd(false)).toBe(false);
    expect((await shop.getOrderingSettings()).tablePaysAtEnd).toBe(false);
  });

  it("keeps an eat-in order's table, tidied, and refuses a table name a link should not carry", async () => {
    const shop = server();
    // A table-service shop: a new shop is collection (DAN-89).
    await shop.updateOrderingSettings({ ...DEFAULT_ORDERING, table: true, collection: false });
    const order = await shop.createOrder({ source: "online", fulfilment: "eat_in", table: "  Patio   2 ", lines: [{ number: 71, qty: 1 }] });
    expect(order).toMatchObject({ fulfilment: "eat_in", table: "Patio 2" });
    expect(fulfilmentLabel(order, english)).toBe("Eat in · Table Patio 2");
    expect(fulfilmentLabel({ fulfilment: "delivery" }, english)).toBe("Delivery");
    for (const table of ["<script>", "Table number twelve", "1;2"]) {
      await expect(
        shop.createOrder({ source: "online", fulfilment: "eat_in", table, lines: [{ number: 71, qty: 1 }] }),
      ).rejects.toMatchObject({ code: "bad_table" });
    }
  });

  it("fills a stamp card and then asks for the reward to be redeemed", async () => {
    const shop = server();
    const office = (await shop.getCustomers({ phone: "01923 555014" })).customers[0];
    expect(office.stamps).toBe(STAMP_GOAL);
    await expect(shop.addStamp(office.phone)).rejects.toMatchObject({ code: "reward_pending" });
    const redeemed = await shop.redeemReward(office.phone);
    expect(redeemed.stamps).toBe(0);
    expect(redeemed.rewardsRedeemed).toBe(2);

    const stamped = await shop.addStamp("07700 900441");
    expect(stamped.stamps).toBe(8);
  });

  it("keeps today's takings inside the London day and the Monday week", async () => {
    const shop = server();
    const today = await shop.getSales("today");
    const week = await shop.getSales("week");
    const orders = (await shop.getOrders()).orders;
    const todayOrders = orders.filter((order) => dayKey(new Date(order.createdAt)) === dayKey(now));
    const weekOrders = orders.filter((order) => {
      const key = dayKey(new Date(order.createdAt));
      return key >= weekStartKey(now) && key <= dayKey(now);
    });

    expect(today.orderCount).toBe(todayOrders.length);
    expect(today.totalPence).toBe(todayOrders.reduce((sum, order) => sum + order.totalPence, 0));
    expect(week.orderCount).toBe(weekOrders.length);
    expect(week.orderCount).toBeGreaterThan(today.orderCount);
    expect(week.orderCount).toBeLessThan(orders.length);
    expect(today.topItems.length).toBeGreaterThan(0);
  });

  it("round-trips its state and can mark a dish sold out", async () => {
    const shop = server();
    const menu = await shop.getMenu();
    const rice = menu.items.find((item) => item.number === 80);
    expect(rice).toBeTruthy();
    const updated = await shop.updateMenuItem(rice!.id, { soldOut: true, pricePence: 330 });
    expect(updated.soldOut).toBe(true);
    expect(updated.pricePence).toBe(330);

    const restored = new MockDanServer({ state: shop.getState(), now: () => now });
    const again = await restored.getMenu();
    expect(again.items.find((item) => item.number === 80)?.soldOut).toBe(true);
  });

  it("skips online drafts that include a sold-out item", () => {
    const state = server().getState();
    const draft = nextOnlineDraft(state, () => 0.5);
    expect(draft).toBeTruthy();
    expect(draft!.lines.some((line) => line.number === 23)).toBe(false);
  });

  it("is a collection takeaway: no table service, no delivery orders, allergens asked (DAN-93)", async () => {
    const shop = server();
    const state = shop.getState();
    expect(state.orders.every((order) => order.fulfilment === "collection" && !order.address)).toBe(true);
    const ordering = await shop.getOrderingSettings();
    expect(ordering.settings).toMatchObject({ table: false, collection: true, delivery: false });
    const [allergens] = await shop.getConstraintGroups();
    expect(allergens).toMatchObject({ id: "allergens", on: true });
    // A demo saved before still loads: its words, views and stations are not read.
    const older = new MockDanServer({ state: { ...state, words: { allergenCheck: false } } as typeof state });
    expect((await older.getConstraintGroups())[0].on).toBe(true);
  });

  it("plays in only the online orders the demo takes: collection to start with, a table's once table service is on", async () => {
    const shop = server();
    // Golden Dragon is a collection takeaway (DAN-93).
    for (let step = 0; step < 10; step += 1) {
      const draft = nextOnlineDraft(shop.getState(), () => step / 10);
      expect(draft).toMatchObject({ fulfilment: "collection" });
      expect(draft!.table).toBeUndefined();
    }
    await shop.updateOrderingSettings({ ...DEFAULT_ORDERING, table: true, collection: false });
    const table = nextOnlineDraft(shop.getState(), () => 0.5);
    expect(table).toMatchObject({ fulfilment: "eat_in", table: "4" });
    await expect(shop.createOrder(table!)).resolves.toMatchObject({ table: "4" });
  });
});

describe("graphql client", () => {
  const shop = { id: "g", name: "Golden Dragon", nameZh: "金龍", address: "", city: "Watford", phone: "" };

  function answer(body: unknown, status = 200) {
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  }

  /** Records each request and replies with the next body. */
  function fake(...bodies: { body: unknown; status?: number }[]) {
    const seen: { url: string; headers: Record<string, string>; query: string; variables: Record<string, unknown> }[] = [];
    const fetchImpl = (input: RequestInfo | URL, init?: RequestInit) => {
      const sent = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
      expect(init?.method).toBe("POST");
      seen.push({ url: String(input), headers: init?.headers as Record<string, string>, ...sent });
      const next = bodies.shift() ?? { body: {} };
      return answer(next.body, next.status);
    };
    return { fetchImpl, seen };
  }

  it("treats a refused connection as unreachable and a foreign page as not Dan", async () => {
    await expect(
      pingServer("https://cloud.example", () => Promise.reject(new TypeError("failed to fetch"))),
    ).rejects.toMatchObject({ code: "unreachable" });

    const html = () =>
      Promise.resolve(new Response("<html>nope</html>", { status: 404, headers: { "content-type": "text/html" } }));
    // A page that is not whole JSON is no answer (DAN-211, text 49).
    await expect(pingServer("https://example.com", html)).rejects.toMatchObject({ code: "unreachable" });

    const otherGraphQL = fake({ body: { errors: [{ message: "Cannot query field ping" }] }, status: 400 });
    await expect(pingServer("https://example.com", otherGraphQL.fetchImpl)).rejects.toMatchObject({ code: "not_dan" });

    const wrongProduct = fake({ body: { data: { ping: { ok: true, product: "immich", version: "1", shop } } } });
    await expect(pingServer("https://example.com", wrongProduct.fetchImpl)).rejects.toMatchObject({ code: "not_dan" });
    // Whatever code the cloud answers with, the ping did not find the shop.
    const refused = fake({ body: { data: null, errors: [{ message: "Sign in first.", extensions: { code: "unauthorized" } }] } });
    await expect(pingServer("https://cloud.example", refused.fetchImpl)).rejects.toMatchObject({ code: "not_dan" });
  });

  it("pings the Dan cloud at /graphql with the shop's token, asking only what the light needs (DAN-94)", async () => {
    const ok = fake({ body: { data: { ping: { ok: true, product: "dan", version: "0.1.0", shop } } } });
    const ping = await pingServer("https://cloud.example/", ok.fetchImpl, "tok");
    expect(ok.seen).toHaveLength(1);
    expect(ok.seen[0].url).toBe("https://cloud.example/graphql");
    expect(ok.seen[0].headers.authorization).toBe("Bearer tok");
    expect(ok.seen[0].query.replace(/\s+/g, " ")).toBe("query Ping { ping { ok product version shop { id name nameZh address city phone } } }");
    expect(ping.shop.name).toBe("Golden Dragon");
  });

  it("sends the token with every request, and none without one", async () => {
    const { fetchImpl, seen } = fake({ body: { data: { orders: [] } } }, { body: { data: { orders: [] } } });
    await new GraphQLDanClient("https://cloud.example", "tok", fetchImpl).getOrders();
    expect(seen[0].url).toBe("https://cloud.example/graphql");
    expect(seen[0].headers.authorization).toBe("Bearer tok");
    await new GraphQLDanClient("https://cloud.example", null, fetchImpl).getOrders();
    expect(seen[1].headers.authorization).toBeUndefined();
  });

  it("passes the server's error code through", async () => {
    const { fetchImpl } = fake(
      { body: { data: null, errors: [{ message: "Only the owner can do that.", extensions: { code: "forbidden" } }] } },
      { body: { errors: [{ message: "That request is too large.", extensions: { code: "too_large" } }] }, status: 413 },
      { body: { data: null, errors: [{ message: "Something odd" }] } },
    );
    const client = new GraphQLDanClient("http://192.168.1.20:2283", "tok", fetchImpl);
    await expect(client.getSales("today")).rejects.toEqual(new DanError("forbidden", "Only the owner can do that."));
    await expect(client.getSales("today")).rejects.toMatchObject({ code: "too_large" });
    await expect(client.getSales("today")).rejects.toMatchObject({ code: "bad_response" });
  });

  it("sends each operation's variables as the schema names them", async () => {
    const { fetchImpl, seen } = fake(
      { body: { data: { updateOrder: { id: "o1" } } } },
      { body: { data: { updateItem: { id: "item-81" } } } },
      { body: { data: { customers: [] } } },
      { body: { data: { createOrder: { id: "o2" } } } },
    );
    const client = new GraphQLDanClient("http://192.168.1.20:2283", "tok", fetchImpl);
    await client.updateOrder("o1", { status: "ready" });
    await client.updateMenuItem("item-81", { soldOut: true });
    await client.getCustomers();
    await client.createOrder({ source: "counter", fulfilment: "collection", lines: [{ number: 81, qty: 2 }] });
    expect(seen[0].variables).toEqual({ id: "o1", status: "ready" });
    expect(seen[1].variables).toEqual({ id: "item-81", patch: { soldOut: true } });
    expect(seen[2].variables).toEqual({ phone: null });
    expect(seen[3].variables).toEqual({ input: { source: "counter", fulfilment: "collection", lines: [{ number: 81, qty: 2 }] } });
  });
  it("lets the owner build the menu: dishes and categories", async () => {
    const server = new MockDanServer();
    const drinks = await server.createCategory({ nameEn: " Drinks ", nameZh: "" });
    // One name given: used for both languages.
    expect(drinks).toMatchObject({ nameEn: "Drinks", nameZh: "Drinks" });
    await expect(server.createCategory({ nameEn: " ", nameZh: "" })).rejects.toMatchObject({ code: "invalid" });

    const cola = await server.createMenuItem({ number: 900, categoryId: drinks.id, nameEn: "Cola", nameZh: "", pricePence: 150 });
    expect(cola).toMatchObject({ nameEn: "Cola", nameZh: "Cola", kind: "item", soldOut: false });
    expect(cola).not.toHaveProperty("station");
    await expect(server.createMenuItem({ number: 900, categoryId: drinks.id, nameEn: "Lemonade", nameZh: "", pricePence: 150 })).rejects.toMatchObject({
      code: "duplicate_number",
    });
    await expect(server.createMenuItem({ number: 901, categoryId: "nowhere", nameEn: "Lemonade", nameZh: "", pricePence: 150 })).rejects.toMatchObject({
      code: "invalid",
    });

    // Renaming a dish with one name keeps one name; a second name is kept.
    const renamed = await server.updateMenuItem(cola.id, { nameEn: "Cola (can)", nameZh: "Cola" });
    expect(renamed.nameZh).toBe("Cola (can)");
    const bilingual = await server.updateMenuItem(cola.id, { nameZh: "可樂" });
    expect(bilingual).toMatchObject({ nameEn: "Cola (can)", nameZh: "可樂" });

    await expect(server.deleteCategory(drinks.id)).rejects.toMatchObject({ code: "category_not_empty" });
    await server.deleteMenuItem(cola.id);
    await expect(server.deleteMenuItem(cola.id)).rejects.toMatchObject({ code: "not_found" });
    await server.deleteCategory(drinks.id);
    expect((await server.getMenu()).categories.some((category) => category.id === drinks.id)).toBe(false);
  });

  it("keeps a dish that a set meal includes, and puts categories in a new order", async () => {
    const server = new MockDanServer();
    const menu = await server.getMenu();
    const set = menu.items.find((item) => item.kind === "set");
    expect(set).toBeDefined();
    const part = menu.items.find((item) => item.number === set!.includes[0].number)!;
    await expect(server.deleteMenuItem(part.id)).rejects.toMatchObject({ code: "in_a_set" });

    const ids = menu.categories.map((category) => category.id).reverse();
    const reordered = await server.reorderCategories(ids);
    expect(reordered.map((category) => category.id)).toEqual(ids);
    expect(reordered[0].sort).toBe(1);
    await expect(server.reorderCategories(ids.slice(1))).rejects.toMatchObject({ code: "invalid" });
  });

  it("changes the shop's details", async () => {
    const server = new MockDanServer();
    const saved = await server.updateShop({ name: " Golden  Dragon Two ", phone: "01923 000000" });
    expect(saved).toMatchObject({ name: "Golden Dragon Two", phone: "01923 000000" });
    expect(server.getState().shop.name).toBe("Golden Dragon Two");
    await expect(server.updateShop({ name: "  " })).rejects.toMatchObject({ code: "invalid" });
  });

  it("logs what is done in the demo, as its owner (DAN-44)", async () => {
    const server = new MockDanServer();
    const order = await server.createOrder({ source: "counter", fulfilment: "collection", lines: [{ number: 81, qty: 1 }] });
    expect(order.takenBy).toEqual({ id: "mei", name: "Mei" });
    await server.updateMenuItem("item-81", { soldOut: true });
    const log = await server.getActivity();
    expect(log.entries.map((entry) => entry.action)).toEqual(["sold_out_on", "order_taken"]);
    expect(log.entries[1]).toMatchObject({ action: "order_taken", orderNumber: order.number, byId: "mei", byName: "Mei", byRole: "owner" });
    // The Who filter: the owner, or online customers.
    expect((await server.getActivity({ by: "mei" })).entries).toHaveLength(2);
    expect((await server.getActivity({ by: "online" })).entries).toHaveLength(0);
  });
});
