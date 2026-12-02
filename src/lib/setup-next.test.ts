import { describe, expect, it } from "vitest";
import { DEFAULT_ORDERING, normalised, type OrderingSettings } from "./ordering";
import { nextSteps, type ShopNow } from "./setup-next";

const after = { inPerson: true, card: false, bankTransfer: false };
const card = { inPerson: false, card: true, bankTransfer: false };
const transfer = { inPerson: false, card: false, bankTransfer: true };

const shop = (settings: Partial<OrderingSettings>, patch: Partial<ShopNow> = {}): ShopNow => ({
  settings: normalised({ ...DEFAULT_ORDERING, ...settings }),
  cardReady: false,
  bankReady: false,
  published: 0,
  items: 10,
  address: "https://order.dan.partners/lotus",
  ...patch,
});
const ids = (now: ShopNow) => nextSteps(now).map((step) => `${step.id}:${step.state}`);

describe("what a new owner does next", () => {
  it("a restaurant with drafts only and no card payments: publish, connect, then its link waits", () => {
    // Table service: tables pay afterwards or by card.
    const now = shop({ table: true, collection: false, payments: { table: { ...after, card: true }, collection: card, delivery: card } });
    expect(ids(now)).toEqual(["publish:todo", "connect_card:todo", "link:todo", "tables:ready", "till:ready"]);
    const steps = nextSteps(now);
    // Tables can already order (paid afterwards), so only some ways wait for card.
    expect(steps.find((step) => step.id === "connect_card")?.body).toBe("nextCardBodySome");
    expect(steps.find((step) => step.id === "link")?.title).toBe("nextLinkWaitTitle");
  });

  it("once an item is published and a way can be paid, the link is ready to try", () => {
    const now = shop({ payments: { table: after, collection: after, delivery: card } }, { published: 2 });
    expect(ids(now)).toEqual(["link:ready", "tables:ready", "till:ready"]);
    expect(nextSteps(now)[0]).toMatchObject({ title: "nextLinkTitle", href: null });
    // Collection's QR code is the skip-the-queue card; table service's are the tables' (DAN-89).
    expect(nextSteps(now).find((step) => step.id === "tables")?.title).toBe("nextQrTitle");
    expect(nextSteps(shop({ table: true, collection: false }, { published: 2 })).find((step) => step.id === "tables")?.title).toBe("nextTablesTitle");
  });

  it("an online shop paid by card takes nothing until card payments are connected", () => {
    const online = { till: false, table: false, collection: false, delivery: true, deliveryFeePence: 0, deliveryMinimumPence: 0, payments: { table: card, collection: card, delivery: card } };
    const waiting = shop(online, { published: 3 });
    expect(ids(waiting)).toEqual(["connect_card:todo", "link:todo", "till:ready"]);
    expect(nextSteps(waiting)[0].body).toBe("nextCardBodyAll");
    expect(ids(shop(online, { published: 3, cardReady: true }))).toEqual(["link:ready", "till:ready"]);
  });

  it("a bank transfer shop is asked for its bank details", () => {
    const bank = { till: false, table: false, collection: false, delivery: true, deliveryFeePence: 0, deliveryMinimumPence: 0, payments: { table: card, collection: transfer, delivery: transfer } };
    expect(ids(shop(bank, { published: 1 }))).toEqual(["bank:todo", "link:todo", "till:ready"]);
    expect(ids(shop(bank, { published: 1, bankReady: true }))).toEqual(["link:ready", "till:ready"]);
  });

  it("a shop with only the till has no link to show, and one with no items is told to add some", () => {
    const till = shop({ table: false, collection: false }, { items: 0 });
    expect(ids(till)).toEqual(["publish:todo", "till:ready"]);
    expect(nextSteps(till)[0].body).toBe("nextPublishNone");
    // No address known: the link is left out, not shown broken.
    expect(ids(shop({}, { address: "", published: 1, cardReady: true }))).toEqual(["tables:ready", "till:ready"]);
  });
});
