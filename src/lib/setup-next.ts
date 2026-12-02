import type { CopyKey } from "./i18n";
import { byWay, takesAny, usableNow, wayOn, WAYS, type OrderingSettings } from "./ordering";
import { settingsRoute } from "./settings";

/**
 * What a new owner does next, once the setup is finished (RK, 30 Nov 2026,
 * DAN-68). Chosen from the shop as it stands, so the screen explains how
 * things work: what is still between the shop and its first order, the link
 * customers order from, and what the owner can do right now. Pure, so it can
 * be tested without a screen.
 */
export type NextStepId = "publish" | "connect_card" | "bank" | "link" | "tables" | "till";

export type NextStep = {
  id: NextStepId;
  /** `todo`: it stands between the shop and its customers. `ready`: it works now. */
  state: "todo" | "ready";
  title: CopyKey;
  body: CopyKey;
  /** A page of the dashboard to go to; none for the ordering link, which opens the ordering site. */
  href: string | null;
};

export type ShopNow = {
  settings: OrderingSettings;
  /** Card payments are connected and ready. */
  cardReady: boolean;
  /** The shop's bank details are saved. */
  bankReady: boolean;
  /** Items customers can see, of all the items the shop has. */
  published: number;
  items: number;
  /** The shop's ordering address, or empty when it is not known. */
  address: string;
};

export function nextSteps(now: ShopNow): NextStep[] {
  const payments = byWay(now.settings);
  const on = WAYS.filter((way) => wayOn(now.settings, way));
  // A way customers can order by now: switched on, with a payment they can use.
  const open = on.some((way) => takesAny(usableNow(payments[way], now.cardReady, now.bankReady)));
  const wantsCard = on.some((way) => payments[way].card) && !now.cardReady;
  const wantsBank = on.some((way) => payments[way].bankTransfer) && !now.bankReady;
  const steps: NextStep[] = [];

  // What stands between the shop and its first customer, in the order to do it.
  if (now.published === 0) {
    steps.push({ id: "publish", state: "todo", title: "nextPublishTitle", body: now.items > 0 ? "nextPublishBody" : "nextPublishNone", href: "/shop/menu" });
  }
  if (wantsCard) {
    steps.push({ id: "connect_card", state: "todo", title: "nextCardTitle", body: open ? "nextCardBodySome" : "nextCardBodyAll", href: `${settingsRoute("integrations")}/stripe` });
  }
  if (wantsBank) {
    steps.push({ id: "bank", state: "todo", title: "nextBankTitle", body: "nextBankBody", href: settingsRoute("ordering") });
  }
  // The link customers order from: ready to try, or what it waits for.
  if (on.length > 0 && now.address) {
    const ready = open && now.published > 0;
    steps.push({ id: "link", state: ready ? "ready" : "todo", title: ready ? "nextLinkTitle" : "nextLinkWaitTitle", body: ready ? "nextLinkBody" : "nextLinkWaitBody", href: null });
  }
  // What works from today, whatever customers can do yet.
  // Its QR codes (DAN-89): table cards for table service, the "skip the queue" card for collection.
  if (now.settings.table || now.settings.collection) {
    steps.push({ id: "tables", state: "ready", title: now.settings.table ? "nextTablesTitle" : "nextQrTitle", body: now.settings.table ? "nextTablesBody" : "nextQrBody", href: settingsRoute("tables") });
  }
  if (now.settings.till) steps.push({ id: "till", state: "ready", title: "nextTillTitle", body: "nextTillBody", href: "/shop/till" });
  return steps;
}
