import { DEFAULT_BOARD } from "../src/lib/board";

/** What the visual checks pretend the Dan cloud said. The assistant itself is the in-browser stand-in. */
export type FixturePlan = "PRO" | "BASIC";

const shop = {
  id: "golden-dragon",
  name: "Golden Dragon",
  nameZh: "金龍",
  address: "48 High Street, Watford WD17 2BS",
  city: "Watford",
  phone: "01923 220418",
};

const category = { id: "mains", nameEn: "Mains", nameZh: "主菜", sort: 10 };

const item = {
  id: "item-23",
  number: 23,
  categoryId: "mains",
  nameEn: "Salt and pepper chicken wings",
  nameZh: "椒鹽雞翼",
  descriptionEn: "",
  pricePence: 780,
  allergens: [],
  constraints: [],
  soldOut: false,
  kind: "item",
  includes: [],
  photo: null,
  options: [],
  draft: false,
};

const ordering = {
  orderingSettings: {
    settings: {
      till: true,
      table: false,
      collection: true,
      delivery: false,
      uberDirect: false,
      payInPerson: true,
      stripe: false,
      bankTransfer: false,
      deliveryFeePence: null,
      deliveryMinimumPence: null,
      payments: {
        table: { inPerson: true, card: false, bankTransfer: false },
        collection: { inPerson: true, card: false, bankTransfer: false },
        delivery: { inPerson: false, card: false, bankTransfer: false },
      },
    },
    bank: null,
    uberReady: false,
    showWait: false,
  },
  opening: { open: true, reason: null, since: null },
  shopType: "takeaway",
  waysReady: { table: false, collection: true, delivery: false, cards: false },
};

/** The GraphQL answer for one operation, or null when this stand-in does not know it. */
export function answerShop(query: string, variables: Record<string, unknown> | undefined, plan: FixturePlan): Record<string, unknown> | null {
  if (query.includes("ping")) return { ping: { ok: true, product: "dan", version: "test", shop } };
  if (query.includes("catalog")) return { catalog: { categories: [category], items: [item] } };
  if (query.includes("orders")) return { orders: [] };
  if (query.includes("customers")) return { customers: [] };
  if (query.includes("orderingSettings")) return ordering;
  if (query.includes("board")) return { board: DEFAULT_BOARD };
  if (query.includes("addons")) return { addons: [] };
  if (query.includes("constraintGroups")) return { constraintGroups: [] };
  if (query.includes("danTerms")) return { danTerms: { needsAcceptance: false, terms: null, accepted: null } };
  if (query.includes("setup")) return { setup: { done: true, step: "type", skipped: [] } };
  // Every device's printing strip asks (DAN-129): no printers here.
  if (query.includes("printing")) return { printing: { printers: [], failed: [] } };
  // The floor plan and its tables (DAN-81): none here.
  if (query.includes("floorPlan")) return { floorPlan: { areas: [], tables: [], pieces: [] } };
  if (query.includes("tablesNow")) return { tablesNow: [] };
  if (query.includes("plan")) {
    // The assistant is one of Dan Pro's features: unlocked on Pro, and built.
    const features = [{ feature: "SHOP_ASSISTANT", unlocked: plan === "PRO", built: true }];
    return { plan: { plan, bannerLimit: plan === "PRO" ? null : 1, videoBanners: plan === "PRO", features } };
  }
  if (query.includes("createItem")) {
    const input = (variables?.input ?? {}) as Record<string, unknown>;
    return { createItem: { ...item, id: "item-new", draft: false, ...input } };
  }
  if (query.includes("updateItem")) {
    const id = typeof variables?.id === "string" ? variables.id : item.id;
    return { updateItem: { ...item, id, ...(variables?.patch as object) } };
  }
  return null;
}
