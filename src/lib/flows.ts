import type { CopyKey } from "./i18n";
import { graphql } from "./graphql-client";
import { isShopType, type OrderingSettings, type OrderingSetup, type ShopType } from "./ordering";

/**
 * The kind of shop (RK, 6 Dec 2026, DAN-143): a stall, an e-commerce shop, a
 * takeaway, a cafe or a restaurant. One dashboard serves every kind of shop.
 * The kind chooses the focused interface (`shop-capabilities`): each kind
 * shows only the features that fit it. A stall (RK, 17 Dec 2026) is the
 * simplest: collection, the menu, payments and QR codes. An e-commerce shop
 * (the cloud's `retail`, 19 Dec 2026) is for goods sold online: collection,
 * the catalogue, payments and QR codes. Allergens stay available, and start
 * off.
 *
 * The setup's first step asks it, and the Dan cloud switches on the ways of
 * ordering that kind starts with: collection for every kind, and table
 * service for a restaurant. Settings can change the kind later, after a
 * confirmation. A leftover way already on in the cloud still shows, so an
 * older shop does not lose live orders.
 */
export { isShopType, SHOP_TYPES, type ShopType } from "./ordering";

export type TypeCard = { type: ShopType; label: CopyKey; hint: CopyKey; starts: CopyKey };

/** What the setup and Settings offer, in this order: the simplest first, as the website asks it. */
export const TYPE_CARDS: TypeCard[] = [
  { type: "stall", label: "typeStall", hint: "typeStallHint", starts: "typeStallStarts" },
  { type: "retail", label: "typeRetail", hint: "typeRetailHint", starts: "typeRetailStarts" },
  { type: "takeaway", label: "typeTakeaway", hint: "typeTakeawayHint", starts: "typeTakeawayStarts" },
  { type: "cafe", label: "typeCafe", hint: "typeCafeHint", starts: "typeCafeStarts" },
  { type: "restaurant", label: "typeRestaurant", hint: "typeRestaurantHint", starts: "typeRestaurantStarts" },
];

/**
 * The shop's kind, as picked. A shop that has not picked yet (part way
 * through the setup), or a cloud from before the kind, counts by what it
 * offers: a restaurant with table service on, a takeaway otherwise, as the
 * cloud gave every shop from before (DAN-143).
 */
export function kindOf(shopType: ShopType | null | undefined, settings: Pick<OrderingSettings, "table">): ShopType {
  return shopType ?? (settings.table ? "restaurant" : "takeaway");
}

/**
 * Where the dashboard opens for a kind of shop: the orders board, for every
 * kind. A restaurant is to open on its table map once there is one (DAN-81).
 */
export function homeRoute(type: ShopType): string {
  switch (type) {
    case "restaurant":
    case "cafe":
    case "takeaway":
    case "stall":
    case "retail":
      return "/shop/orders";
  }
}

/**
 * Whether the dashboard shows the shop's table features: the table cards in
 * QR codes, a table on a new order, how tables pay. Only with table service
 * on, so a takeaway never sees them (DAN-143). The one check for every table
 * feature, the floor plan page and table sessions (DAN-130) among them. The
 * Floor plan link is in the menu only while it is on (DAN-155); an old link
 * to the page says where to switch table service on.
 */
export function tableFeatures(settings: Pick<OrderingSettings, "table">): boolean {
  return settings.table;
}

/**
 * Whether New order takes eating in: a cafe at its counter and a restaurant
 * (RK, 6 Dec 2026, DAN-143), and any shop with table service on. A takeaway,
 * a stall and an e-commerce shop take collection.
 */
export function eatsIn(type: ShopType, settings: Pick<OrderingSettings, "table">): boolean {
  return type === "cafe" || type === "restaurant" || tableFeatures(settings);
}

/** The shop's kind; null for a shop that has not picked yet, or a kind this dashboard does not know. */
export async function getShopType(cloudUrl: string, token: string): Promise<ShopType | null> {
  const data = await graphql<{ shopType: string | null }>(cloudUrl, "query { shopType }", {}, { token });
  return isShopType(data.shopType) ? data.shopType : null;
}

/**
 * The setup's first step: the kind of shop, and the ordering settings it
 * starts with, each way with its own payments. It can be picked again at
 * any time. Answers the settings it set.
 */
export async function applyShopType(cloudUrl: string, token: string, type: ShopType): Promise<OrderingSetup["settings"]> {
  const pay = "inPerson card bankTransfer";
  const data = await graphql<{ applyShopType: { settings: OrderingSetup["settings"] } }>(
    cloudUrl,
    `mutation($t: ShopType!) { applyShopType(type: $t) { settings { till table collection delivery uberDirect payInPerson stripe bankTransfer deliveryFeePence deliveryMinimumPence payments { table { ${pay} } collection { ${pay} } delivery { ${pay} } } } } }`,
    { t: type },
    { token },
  );
  return data.applyShopType.settings;
}
