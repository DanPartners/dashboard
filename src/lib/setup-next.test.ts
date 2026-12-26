import { describe, expect, it } from "vitest";
import { DEFAULT_ORDERING, normalised, type OrderingSettings, type WaysReady } from "./ordering";
import { firstDay, notYetWords, stepWords, stripeTrouble, type ShopNow } from "./setup-next";

const after = { inPerson: true, card: false, bankTransfer: false };
const card = { inPerson: false, card: true, bankTransfer: false };
const transfer = { inPerson: false, card: false, bankTransfer: true };
const NONE: WaysReady = { table: false, collection: false, delivery: false, cards: false };

/** A shop as the cloud describes it: `ways` is what the cloud says customers can order by now. */
const shop = (settings: Partial<OrderingSettings>, ways: Partial<WaysReady> = {}, patch: Partial<ShopNow> = {}): ShopNow => ({
  settings: normalised({ ...DEFAULT_ORDERING, ...settings }),
  ways: { ...NONE, ...ways },
  bankReady: false,
  details: true,
  published: 0,
  items: 0,
  address: "https://order.dan.partners/lotus",
  catalogue: false,
  open: true,
  ...patch,
});
/** Every step with how it stands: `!` marks one that customers wait for. */
const ids = (now: ShopNow) => firstDay(now).steps.map((step) => `${step.id}:${step.state}${step.blocks ? "!" : ""}`);
const step = (now: ShopNow, id: string) => firstDay(now).steps.find((entry) => entry.id === id);
/** What the Open card says is missing, in English. */
const EN: Record<string, string> = {
  notYetOne: "{first} first.",
  notYetTwo: "{first} and {second} first.",
  notYetThree: "{first}, {second} and {third} first.",
  notYetFour: "{first}, {second}, {third} and {fourth} first.",
  notYetAdd: "Add an item",
  notYetPublish: "Publish an item",
  notYetCard: "Connect card payments",
  notYetBank: "Save your bank details",
  notYetWays: "Check how customers order",
  notYetPhone: "Add your phone number",
  notYetBusiness: "Say who runs your shop",
  notYetPay: "Choose how customers pay you",
  notYetTables: "Add your tables",
};
const says = (now: ShopNow) => notYetWords(firstDay(now), (key) => EN[key] ?? key);

/** A takeaway as set-up starts it: collection, paid by card first. */
const takeaway = { payments: { table: after, collection: card, delivery: card } };
/** A restaurant as set-up starts it: tables pay afterwards or by card, collection by card first. */
const restaurant = { table: true, collection: true, payments: { table: { ...after, card: true }, collection: card, delivery: card } };

describe("what stands between a new shop and its first order (DAN-220)", () => {
  it("a takeaway with no menu and no card payments cannot be ordered from, and both are in the way", () => {
    const now = shop(takeaway);
    expect(firstDay(now).canOrder).toBe(false);
    expect(ids(now)).toEqual(["details:done", "ordering:done", "publish:todo!", "connect_card:todo!", "link:ready", "tables:ready", "till:ready"]);
    expect(firstDay(now).missing.map((entry) => entry.id)).toEqual(["publish", "connect_card"]);
    expect(says(now)).toBe("Add an item and connect card payments first.");
    expect(step(now, "connect_card")?.body).toBe("nextCardBodyAll");
    expect(step(now, "link")).toMatchObject({ title: "nextLinkWaitTitle", body: "nextLinkWaitBody" });
  });

  it("each job is ticked once it is done, and the next one is what is left", () => {
    const menuIn = shop(takeaway, {}, { published: 3, items: 3 });
    expect(ids(menuIn).slice(0, 4)).toEqual(["details:done", "ordering:done", "publish:done", "connect_card:todo!"]);
    expect(says(menuIn)).toBe("Connect card payments first.");
    const cardsOn = shop(takeaway, { collection: true, cards: true });
    expect(ids(cardsOn).slice(0, 4)).toEqual(["details:done", "ordering:done", "publish:todo!", "connect_card:done"]);
    expect(says(cardsOn)).toBe("Add an item first.");
    const both = firstDay(shop(takeaway, { collection: true, cards: true }, { published: 3, items: 3 }));
    expect(both.canOrder).toBe(true);
    expect(both.missing).toEqual([]);
    expect(both.left).toEqual([]);
    expect(both.steps.find((entry) => entry.id === "link")).toMatchObject({ title: "nextLinkTitle", body: "nextLinkBody" });
  });

  it("a shop that sells food and is closed opens only with a phone number; one that is open is asked for it (DAN-273)", () => {
    const ready = { collection: true, cards: true, phoneNeeded: true };
    const closed = shop(takeaway, ready, { published: 3, items: 3, open: false });
    expect(firstDay(closed).canOrder).toBe(false);
    expect(firstDay(closed).missing.map((entry) => entry.id)).toEqual(["phone"]);
    expect(says(closed)).toBe("Add your phone number first.");
    expect(step(closed, "phone")).toMatchObject({ body: "phoneUse", href: "/shop/settings/shop#shop-details-phone" });
    // Beside what else is left, in the order to do it.
    expect(says(shop(takeaway, { ...ready, collection: false, cards: false }, { open: false }))).toBe("Add your phone number, add an item and connect card payments first.");
    const open = firstDay(shop(takeaway, ready, { published: 3, items: 3, open: true }));
    expect(open.canOrder).toBe(true);
    expect(open.missing).toEqual([]);
    expect(open.left.map((entry) => entry.id)).toEqual(["phone"]);
    // The number is there, or a cloud from before the rule says nothing of it.
    expect(step(shop(takeaway, { ...ready, phoneNeeded: false }, { open: false }), "phone")).toBeUndefined();
    expect(step(shop(takeaway, { collection: true, cards: true }, { open: false }), "phone")).toBeUndefined();
  });

  it("a closed shop opens only once its owner has said who runs it; one that is open is asked (DAN-312)", () => {
    const ready = { collection: true, cards: true, businessNeeded: true };
    const closed = shop(takeaway, ready, { published: 3, items: 3, open: false });
    expect(firstDay(closed).canOrder).toBe(false);
    expect(firstDay(closed).missing.map((entry) => entry.id)).toEqual(["business"]);
    expect(says(closed)).toBe("Say who runs your shop first.");
    expect(step(closed, "business")).toMatchObject({ state: "todo", blocks: true, body: "businessWhy", href: "/shop/settings/shop#business" });
    // Whatever it sells, and beside all else that is left, in the order to do it.
    const nothing = { ...ready, phoneNeeded: true, collection: false, cards: false };
    expect(says(shop(takeaway, nothing, { open: false }))).toBe("Add your phone number, say who runs your shop, add an item and connect card payments first.");
    const open = firstDay(shop(takeaway, ready, { published: 3, items: 3, open: true }));
    expect(open.canOrder).toBe(true);
    expect(open.missing).toEqual([]);
    expect(open.left.map((entry) => entry.id)).toEqual(["business"]);
    expect(open.left.map(stepWords)).toEqual(["notYetBusiness"]);
    // After the phone number, which a shop that is open may lack as well.
    expect(firstDay(shop(takeaway, { ...ready, phoneNeeded: true }, { published: 3, items: 3 })).left.map((entry) => entry.id)).toEqual(["phone", "business"]);
    // Its owner has said, or a cloud from before the question says nothing of it.
    expect(step(shop(takeaway, { ...ready, businessNeeded: false }), "business")).toBeUndefined();
    expect(step(shop(takeaway, { collection: true, cards: true }), "business")).toBeUndefined();
    // With no way to order it is not enough to say who runs it: the owner is sent to the ways as well.
    const off = { ...takeaway, collection: false };
    expect(firstDay(shop(off, { ...ready, collection: false }, { published: 3, items: 3, open: false })).missing.map((entry) => entry.id)).toEqual(["business", "ways"]);
  });

  it("items that are all drafts are to be published, not added again", () => {
    const now = shop(takeaway, { collection: true, cards: true }, { items: 10 });
    expect(step(now, "publish")).toMatchObject({ title: "nextPublishTitle", body: "nextPublishBody" });
    expect(says(now)).toBe("Publish an item first.");
    expect(step(shop(takeaway), "publish")).toMatchObject({ title: "nextMenuTitle", body: "nextMenuBody" });
    // An e-commerce shop has a catalogue, not a menu (DAN-201).
    expect(step(shop(takeaway, {}, { catalogue: true }), "publish")).toMatchObject({ title: "nextCatalogueTitle" });
  });

  it("a restaurant's tables can order once its menu is in: card payments are left to do, and nobody waits for them", () => {
    const start = shop(restaurant, { table: true });
    expect(ids(start).slice(0, 4)).toEqual(["details:done", "ordering:done", "publish:todo!", "connect_card:todo"]);
    expect(says(start)).toBe("Add an item first.");
    const now = firstDay(shop(restaurant, { table: true }, { published: 2, items: 2 }));
    expect(now.canOrder).toBe(true);
    expect(now.left.map((entry) => entry.id)).toEqual(["connect_card"]);
    // Collection is paid by card only, so it waits.
    expect(now.left[0].body).toBe("nextCardBodySome");
  });

  it("where every way can be paid without a card, connecting it only adds a way to pay", () => {
    const now = shop({ payments: { table: after, collection: { ...after, card: true }, delivery: card } }, { collection: true }, { published: 1, items: 1 });
    expect(firstDay(now).canOrder).toBe(true);
    expect(step(now, "connect_card")).toMatchObject({ state: "todo", blocks: false, body: "nextCardBodyExtra" });
  });

  it("a shop that takes no card is never told to connect one", () => {
    const now = shop({ payments: { table: after, collection: after, delivery: after } }, { collection: true }, { published: 1, items: 1 });
    expect(ids(now)).toEqual(["details:done", "ordering:done", "publish:done", "link:ready", "tables:ready", "till:ready"]);
  });

  it("a bank transfer shop is asked for its bank details", () => {
    const bank = { collection: false, delivery: true, deliveryFeePence: 0, deliveryMinimumPence: 0, payments: { table: after, collection: transfer, delivery: transfer } };
    const now = shop(bank, {}, { published: 1, items: 1 });
    expect(step(now, "bank")).toMatchObject({ state: "todo", blocks: true });
    expect(says(now)).toBe("Save your bank details first.");
    expect(ids(shop(bank, { delivery: true }, { published: 1, items: 1, bankReady: true }))).toEqual(["details:done", "ordering:done", "publish:done", "bank:done", "link:ready", "till:ready"]);
  });

  it("no way works and neither payment would open one: the owner is sent to look at the ways", () => {
    // Uber Direct came off while delivery was the only way: the cloud says no way is ready.
    const now = shop({ collection: false, delivery: true, deliveryFeePence: 0, deliveryMinimumPence: 0, payments: { table: after, collection: after, delivery: after } }, {}, { published: 1, items: 1 });
    expect(firstDay(now).canOrder).toBe(false);
    expect(step(now, "ways")).toMatchObject({ state: "todo", blocks: true, href: "/shop/settings/ordering" });
    expect(says(now)).toBe("Check how customers order first.");
  });

  it("a shop that was open and unpublished everything, or lost its card payments, is told again", () => {
    expect(firstDay(shop(takeaway, { collection: true, cards: true }, { items: 40 })).canOrder).toBe(false);
    expect(says(shop(takeaway, {}, { items: 40, published: 40 }))).toBe("Connect card payments first.");
  });

  it("says which ways customers order by, whoever chose them", () => {
    expect(step(shop(takeaway), "ordering")?.ways).toEqual(["collection"]);
    expect(step(shop(restaurant), "ordering")?.ways).toEqual(["table", "collection"]);
  });

  it("ticks nothing that nobody did: no address, no tick; a QR code and a first order are only suggestions", () => {
    const now = shop(takeaway, {}, { details: false });
    expect(step(now, "details")).toBeUndefined();
    expect(["link", "tables", "till"].map((id) => step(now, id)?.state)).toEqual(["ready", "ready", "ready"]);
  });

  it("suggests the QR codes the shop uses, and no link when its address is not known", () => {
    // Collection's QR code is the skip-the-queue card; table service's are the tables' (DAN-89).
    expect(step(shop(takeaway), "tables")?.title).toBe("nextQrTitle");
    expect(step(shop(restaurant), "tables")?.title).toBe("nextTablesTitle");
    expect(step(shop(takeaway, {}, { address: "" }), "link")).toBeUndefined();
  });
});

describe("a new shop while Dan has no terms, and a restaurant with no table (DAN-211, text 41)", () => {
  it("names paying at the counter, not a card that cannot open the shop today", () => {
    const stall = shop(takeaway, {}, { published: 1, items: 1, cardsCanStart: false });
    expect(step(stall, "connect_card")).toBeUndefined();
    expect(step(stall, "pay")).toMatchObject({ state: "todo", blocks: true, title: "nextPayTitle", body: "nextPayBody", href: "/shop/settings/ordering" });
    expect(step(stall, "ways")).toBeUndefined();
    expect(says(stall)).toBe("Choose how customers pay you first.");
    // With terms, or where the cloud does not say, the card step is as before.
    expect(step({ ...stall, cardsCanStart: true }, "connect_card")).toMatchObject({ blocks: true });
    expect(step({ ...stall, cardsCanStart: null }, "connect_card")).toMatchObject({ blocks: true });
  });

  it("asks nothing about cards of a shop that takes orders already", () => {
    const counter = shop({ payments: { table: after, collection: { ...card, inPerson: true }, delivery: card } }, { collection: true }, { published: 1, items: 1, cardsCanStart: false });
    expect(firstDay(counter).canOrder).toBe(true);
    expect(firstDay(counter).steps.some((entry) => entry.id === "pay" || entry.id === "connect_card")).toBe(false);
  });

  it("does not say customers can order at a table that is not there", () => {
    const diner = shop(restaurant, { table: true }, { published: 1, items: 1, tables: 0, cardsCanStart: true });
    expect(firstDay(diner).canOrder).toBe(false);
    expect(step(diner, "add_tables")).toMatchObject({ state: "todo", blocks: true, href: "/shop/floor" });
    expect(says(diner)).toBe("Connect card payments and add your tables first.");
    // One table, or a floor plan that is not known: as the cloud says.
    expect(firstDay({ ...diner, tables: 1 }).canOrder).toBe(true);
    expect(firstDay({ ...diner, tables: null }).canOrder).toBe(true);
    expect(step({ ...diner, tables: 1 }, "add_tables")).toBeUndefined();
  });

  it("tells cards that Stripe stopped from cards never connected, and payouts on hold (DAN-271)", () => {
    expect(stripeTrouble({ cardsState: "stopped", payoutsHeld: null })).toBe("stopped");
    expect(stripeTrouble({ cardsState: "ready", payoutsHeld: true })).toBe("payouts");
    // Never connected, not finished, or Stripe's first check: today's line, not this one.
    expect(stripeTrouble({ cardsState: "never", payoutsHeld: null })).toBeNull();
    expect(stripeTrouble({ cardsState: "unfinished", payoutsHeld: true })).toBeNull();
    expect(stripeTrouble({ cardsState: "ready", payoutsHeld: false })).toBeNull();
    // Dan does not know for a moment, cards switched off, Square, an older cloud: nothing is said.
    expect(stripeTrouble({ cardsState: null, payoutsHeld: true })).toBeNull();
    expect(stripeTrouble({})).toBeNull();
    expect(stripeTrouble(undefined)).toBeNull();
  });

  it("leaves the tables as something left when collection works", () => {
    const both = shop({ table: true, collection: true, payments: { table: after, collection: after, delivery: card } }, { table: true, collection: true }, { published: 1, items: 1, tables: 0 });
    expect(firstDay(both).canOrder).toBe(true);
    expect(firstDay(both).left.map((entry) => entry.id)).toContain("add_tables");
  });
});
