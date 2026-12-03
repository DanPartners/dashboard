/*
 * For the unit tests only (DAN-111): what was the in-browser Golden Dragon
 * demo, kept as a shop to test the dashboard's own rules against. Nothing
 * in the app imports it; demo shops are shops in the Dan cloud.
 */
import { normalizeSetup, type OrderingSettings } from "../ordering";
import type { DemoState } from "./seed";
import type { CreateOrderInput } from "../types";

/** Whether the shop takes an online order this way now: a table order while table service is on, and so on. */
export function takesOnline(settings: OrderingSettings, input: Pick<CreateOrderInput, "fulfilment" | "table">): boolean {
  return input.table ? settings.table : input.fulfilment === "delivery" ? settings.delivery : settings.collection;
}

/**
 * The online orders the demo plays in, now and then, as customers would place
 * them. The demo starts as a collection takeaway (DAN-93); the delivery and
 * table ones arrive only once its owner switches those on in Settings, Ordering.
 */
export const onlineDrafts: CreateOrderInput[] = [
  {
    source: "online",
    fulfilment: "collection",
    customerName: "Priya Shah",
    phone: "07700 900551",
    lines: [
      { number: 71, qty: 1 },
      { number: 80, qty: 1 },
    ],
  },
  {
    source: "online",
    fulfilment: "delivery",
    customerName: "Chris Hale",
    phone: "07700 900662",
    address: "22 Cassiobury Drive, Watford WD17 3AD",
    notes: "Leave it in the porch. No onion.",
    lines: [
      { number: 42, qty: 1 },
      { number: 81, qty: 1 },
      { number: 2, qty: 1 },
    ],
  },
  {
    source: "online",
    fulfilment: "collection",
    customerName: "Helen Brooks",
    phone: "07700 900884",
    lines: [
      { number: 23, qty: 1 },
      { number: 81, qty: 1 },
    ],
  },
  {
    source: "online",
    fulfilment: "delivery",
    customerName: "Sam Iqbal",
    phone: "07700 900190",
    address: "6 The Parade, Watford WD17 1LU",
    lines: [
      { number: 201, qty: 2 },
      { number: 100, qty: 2 },
    ],
  },
  {
    source: "online",
    fulfilment: "collection",
    customerName: "Grace Adeyemi",
    phone: "07700 900318",
    notes: "Sauce on the side.",
    lines: [
      { number: 52, qty: 1 },
      { number: 83, qty: 1 },
      { number: 90, qty: 1 },
    ],
  },
  {
    source: "online",
    fulfilment: "eat_in",
    table: "4",
    customerName: "Tom Reid",
    phone: "07700 900726",
    lines: [
      { number: 60, qty: 1 },
      { number: 81, qty: 1 },
      { number: 90, qty: 1 },
    ],
  },
];

/** One of the drafts the demo takes as it is set now: a way it takes, with nothing sold out. Null when none is. */
export function nextOnlineDraft(state: DemoState, random: () => number = Math.random): CreateOrderInput | null {
  const settings = normalizeSetup(state.ordering).settings;
  const available = onlineDrafts.filter(
    (draft) =>
      takesOnline(settings, draft) &&
      draft.lines.every((line) => {
        const item = state.items.find((entry) => entry.number === line.number);
        return item && !item.soldOut;
      }),
  );
  if (!available.length) return null;
  const index = Math.min(available.length - 1, Math.floor(random() * available.length));
  return available[index];
}
