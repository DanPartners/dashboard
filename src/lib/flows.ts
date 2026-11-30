import type { CopyKey } from "./i18n";
import { graphql } from "./graphql-client";
import type { OrderingSetup } from "./ordering";

/**
 * The order flows a new owner picks from in the setup's first step (DAN-63):
 * how customers order and how each way is paid. Picking one sets the business
 * type (its screens, words and starter items) and the ordering settings
 * together, in the Dan cloud, which holds what each one means; this is their
 * names, their order and their words.
 */
export const ORDER_FLOWS = [
  "table_service",
  "takeaway",
  "dine_in_and_takeaway",
  "takeaway_with_delivery",
  "pay_at_table",
  "online_shop",
  "bank_transfer_shop",
  "pay_on_collection",
] as const;
export type OrderFlow = (typeof ORDER_FLOWS)[number];

export function isOrderFlow(value: unknown): value is OrderFlow {
  return typeof value === "string" && (ORDER_FLOWS as readonly string[]).includes(value);
}

export type FlowCard = { flow: OrderFlow; label: CopyKey; hint: CopyKey; pays: CopyKey };

/** The two groups the setup shows, in order, each with its flows. */
export const FLOW_GROUPS: { title: CopyKey; flows: FlowCard[] }[] = [
  {
    title: "flowGroupFood",
    flows: [
      { flow: "table_service", label: "flowTableService", hint: "flowTableServiceHint", pays: "flowTableServicePays" },
      { flow: "takeaway", label: "flowTakeaway", hint: "flowTakeawayHint", pays: "flowTakeawayPays" },
      { flow: "dine_in_and_takeaway", label: "flowDineInTakeaway", hint: "flowDineInTakeawayHint", pays: "flowDineInTakeawayPays" },
      { flow: "takeaway_with_delivery", label: "flowTakeawayDelivery", hint: "flowTakeawayDeliveryHint", pays: "flowTakeawayDeliveryPays" },
      { flow: "pay_at_table", label: "flowPayAtTable", hint: "flowPayAtTableHint", pays: "flowPayAtTablePays" },
    ],
  },
  {
    title: "flowGroupGoods",
    flows: [
      { flow: "online_shop", label: "flowOnlineShop", hint: "flowOnlineShopHint", pays: "flowOnlineShopPays" },
      { flow: "bank_transfer_shop", label: "flowBankShop", hint: "flowBankShopHint", pays: "flowBankShopPays" },
      { flow: "pay_on_collection", label: "flowPayOnCollection", hint: "flowPayOnCollectionHint", pays: "flowPayOnCollectionPays" },
    ],
  },
];

/** The flow the shop was started from; null for a shop from before, or one that has not picked. */
export async function getShopFlow(cloudUrl: string, token: string): Promise<OrderFlow | null> {
  const data = await graphql<{ shopFlow: string | null }>(cloudUrl, "query { shopFlow }", {}, { token });
  return isOrderFlow(data.shopFlow) ? data.shopFlow : null;
}

/**
 * Starts the shop from a flow: its business type, starter items and ordering
 * settings. Refused with `template_locked` once the shop has an order.
 */
export async function applyFlow(cloudUrl: string, token: string, flow: OrderFlow): Promise<OrderingSetup["settings"]> {
  const pay = "inPerson card bankTransfer";
  const data = await graphql<{ applyFlow: { settings: OrderingSetup["settings"] } }>(
    cloudUrl,
    `mutation($f: OrderFlow!) { applyFlow(flow: $f) { settings { till table collection delivery uberDirect payInPerson stripe bankTransfer deliveryFeePence deliveryMinimumPence payments { table { ${pay} } collection { ${pay} } delivery { ${pay} } } } } }`,
    { f: flow },
    { token },
  );
  return data.applyFlow.settings;
}
