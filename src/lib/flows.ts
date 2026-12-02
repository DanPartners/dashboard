import type { CopyKey } from "./i18n";
import { graphql } from "./graphql-client";
import type { OrderingSetup } from "./ordering";

/**
 * How the shop serves, as the setup's first step asks (DAN-63, DAN-89,
 * DAN-93): collection or table service. Picking one writes the ordering
 * settings that way starts with, in the Dan cloud, which holds what each
 * means. Every shop starts the same otherwise: no business type, no starter
 * items. This is their names, their order and their words.
 */
export const ORDER_FLOWS = ["takeaway", "table_service"] as const;
export type OrderFlow = (typeof ORDER_FLOWS)[number];

export function isOrderFlow(value: unknown): value is OrderFlow {
  return typeof value === "string" && (ORDER_FLOWS as readonly string[]).includes(value);
}

export type FlowCard = { flow: OrderFlow; label: CopyKey; hint: CopyKey; pays: CopyKey };

/** What the setup offers, collection first (RK, 1 Dec 2026, DAN-89). */
export const FLOW_CARDS: FlowCard[] = [
  { flow: "takeaway", label: "flowTakeaway", hint: "flowTakeawayHint", pays: "flowTakeawayPays" },
  { flow: "table_service", label: "flowTableService", hint: "flowTableServiceHint", pays: "flowTableServicePays" },
];

/** The way the shop picked; null for a shop that has not picked, or one whose pick is no longer a way. */
export async function getShopFlow(cloudUrl: string, token: string): Promise<OrderFlow | null> {
  const data = await graphql<{ shopFlow: string | null }>(cloudUrl, "query { shopFlow }", {}, { token });
  return isOrderFlow(data.shopFlow) ? data.shopFlow : null;
}

/**
 * Starts the shop's ordering from a way of serving: the ordering settings
 * that way starts with, each way with its own payments. Nothing else
 * changes, and it can be picked again at any time. Answers the settings it set.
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
