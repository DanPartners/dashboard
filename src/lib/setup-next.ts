import type { CopyKey } from "./i18n";
import { byWay, wayOn, WAYS, type OrderingSettings, type Way, type WaysReady } from "./ordering";
import { FLOOR_ROUTE } from "./floor";
import { settingsRoute } from "./settings";

/**
 * What stands between a shop and its first order, and what its owner can do
 * next (RK, 30 Nov 2026, DAN-68; one rule for the whole dashboard, DAN-220).
 * The Open card, the list on Orders and the end of the setup all read it, so
 * none of them says that customers can order when they cannot, or ticks
 * something nobody has done. Pure, so it can be tested without a screen.
 */
export type NextStepId = "details" | "phone" | "business" | "ordering" | "publish" | "connect_card" | "pay" | "bank" | "add_tables" | "ways" | "link" | "tables" | "till";

export type NextStep = {
  id: NextStepId;
  /** `done`: finished. `todo`: still to do. `ready`: a suggestion, for when the owner likes. */
  state: "done" | "todo" | "ready";
  /** Customers cannot order until it is done. */
  blocks: boolean;
  title: CopyKey;
  body: CopyKey | null;
  /** The words on its button. */
  action: CopyKey | null;
  /** A page of the dashboard to go to; none for the ordering link, which opens the ordering site. */
  href: string | null;
  /** The ways of ordering that are on, named after its title: what the shop offers, whoever chose it. */
  ways?: Way[];
};

export type ShopNow = {
  settings: OrderingSettings;
  /** The ways customers can order by now, as the cloud says. */
  ways: WaysReady;
  /** The shop's bank details are saved. */
  bankReady: boolean;
  /** The shop's address is saved. */
  details: boolean;
  /** Items customers can see, of all the items the shop has. */
  published: number;
  items: number;
  /** The shop's ordering address, or empty when it is not known. */
  address: string;
  /** An e-commerce shop: it has a catalogue, not a menu (DAN-201). */
  catalogue: boolean;
  /** Open, and staying so. */
  open: boolean;
  /**
   * Dan can take cards for a shop today: it has terms and a fee to accept
   * (DAN-211, text 41). False: connecting a card opens nothing, so the list
   * names the way that does. Left out when not known: as before.
   */
  cardsCanStart?: boolean | null;
  /** The tables on the floor plan, while table service is on. Left out when not known: as before. */
  tables?: number | null;
};

export type FirstDay = {
  /** Customers can order while the shop is open: something to buy, and a way to buy it. */
  canOrder: boolean;
  /** Everything, in the order to do it: what is done, what is left, then the suggestions. */
  steps: NextStep[];
  /** What customers wait for. Empty exactly when `canOrder`. */
  missing: NextStep[];
  /** What the owner chose and has not finished, though nobody waits for it. */
  left: NextStep[];
};

const done = (id: NextStepId, title: CopyKey): NextStep => ({ id, state: "done", blocks: false, title, body: null, action: null, href: null });
const suggestion = (id: NextStepId, title: CopyKey, body: CopyKey, action: CopyKey | null = null, href: string | null = null): NextStep => ({ id, state: "ready", blocks: false, title, body, action, href });

/** The shop's phone number, in Settings, Shop: the page goes to the field and puts the cursor in it (DAN-273). */
export const PHONE_FIELD = `${settingsRoute("shop")}#shop-details-phone`;

/** Who runs the shop, in Settings, Shop (DAN-312). */
export const BUSINESS_FORM = `${settingsRoute("shop")}#business`;

/**
 * What Stripe has done to a shop whose card payments worked (DAN-271): stopped
 * them, or put the payouts on hold. Said on Orders without "Hide", until
 * Stripe is satisfied. A shop that never connected, or has not finished, is
 * not this: it keeps the line about connecting. Nothing where the cloud does
 * not say.
 */
export function stripeTrouble(ways: Pick<WaysReady, "cardsState" | "payoutsHeld"> | null | undefined): "stopped" | "payouts" | null {
  if (ways?.cardsState === "stopped") return "stopped";
  if (ways?.cardsState === "ready" && ways.payoutsHeld === true) return "payouts";
  return null;
}

/** Where both are put right: the Stripe page in Settings. */
export const STRIPE_ROUTE = `${settingsRoute("integrations")}/stripe`;

export function firstDay(now: ShopNow): FirstDay {
  const payments = byWay(now.settings);
  const on = WAYS.filter((way) => wayOn(now.settings, way));
  // A table to order at: the cloud looks at how a table is paid, not whether there is one (DAN-211, text 41).
  const noTables = now.settings.table && now.tables === 0;
  const open = WAYS.some((way) => now.ways[way] && !(way === "table" && noTables));
  // A shop that sells food opens only with a phone number. One that is open already stays open, and is asked for it (DAN-273).
  const phoneBlocks = now.ways.phoneNeeded === true && !now.open;
  // Nor does any shop open before its owner has said who runs it (DAN-312).
  const businessBlocks = now.ways.businessNeeded === true && !now.open;
  const canOrder = open && now.published > 0 && !phoneBlocks && !businessBlocks;
  const takesCard = on.some((way) => payments[way].card);
  const takesBank = on.some((way) => payments[way].bankTransfer);
  const steps: NextStep[] = [];

  if (now.details) steps.push(done("details", "nextDetailsDone"));
  if (now.ways.phoneNeeded) {
    steps.push({ id: "phone", state: "todo", blocks: phoneBlocks, title: "nextPhoneTitle", body: "phoneUse", action: "nextPhoneGo", href: PHONE_FIELD });
  }
  // Customers must see who sells to them (DAN-312). A shop that is open is asked, and takes orders meanwhile.
  if (now.ways.businessNeeded) {
    steps.push({ id: "business", state: "todo", blocks: businessBlocks, title: "nextBusinessTitle", body: "businessWhy", action: "nextBusinessGo", href: BUSINESS_FORM });
  }
  if (on.length > 0) steps.push({ ...done("ordering", "nextOrderingDone"), ways: on });

  if (now.published > 0) steps.push(done("publish", now.catalogue ? "nextCatalogueDone" : "nextMenuDone"));
  else if (now.items > 0) steps.push({ id: "publish", state: "todo", blocks: true, title: "nextPublishTitle", body: "nextPublishBody", action: "nextPublishGo", href: "/shop/menu" });
  else steps.push({ id: "publish", state: "todo", blocks: true, title: now.catalogue ? "nextCatalogueTitle" : "nextMenuTitle", body: "nextMenuBody", action: now.catalogue ? "nextCatalogueTitle" : "nextMenuTitle", href: "/shop/menu" });

  if (takesCard) {
    // No way works without it, one still waits for it, or it only adds a way to pay.
    const waits = on.some((way) => !now.ways[way] && payments[way].card);
    if (now.ways.cards) steps.push(done("connect_card", "nextCardDone"));
    else if (now.cardsCanStart === false) {
      // Dan has no terms yet: a card cannot open the shop today, paying at the counter can. Nothing is asked of a shop that takes orders already.
      if (!open) steps.push({ id: "pay", state: "todo", blocks: true, title: "nextPayTitle", body: "nextPayBody", action: "nextPayGo", href: settingsRoute("ordering") });
    } else
      steps.push({
        id: "connect_card",
        state: "todo",
        blocks: !open,
        title: "nextCardTitle",
        body: !open ? "nextCardBodyAll" : waits ? "nextCardBodySome" : "nextCardBodyExtra",
        action: "nextCardGo",
        href: `${settingsRoute("integrations")}/stripe`,
      });
  }
  if (takesBank) {
    if (now.bankReady) steps.push(done("bank", "nextBankDone"));
    // Card payments alone would open the shop, so it waits for one of the two.
    else steps.push({ id: "bank", state: "todo", blocks: !open && !(takesCard && !now.ways.cards), title: "nextBankTitle", body: "nextBankBody", action: "nextBankGo", href: settingsRoute("ordering") });
  }
  // Table service with no table: nobody can sit down and order. It blocks when no other way works.
  if (noTables) steps.push({ id: "add_tables", state: "todo", blocks: !open, title: "nextAddTablesTitle", body: "nextAddTablesBody", action: "nextAddTablesGo", href: FLOOR_ROUTE });
  // Nothing above would open a way: the owner is sent to look at the ways themselves.
  if (!open && !steps.some((step) => step.blocks && !["publish", "phone", "business"].includes(step.id))) {
    steps.push({ id: "ways", state: "todo", blocks: true, title: "nextWaysTitle", body: "nextWaysBody", action: "nextWaysGo", href: settingsRoute("ordering") });
  }

  // The link customers order from: to try now, or what it waits for.
  if (on.length > 0 && now.address) {
    steps.push(suggestion("link", canOrder ? "nextLinkTitle" : "nextLinkWaitTitle", canOrder ? "nextLinkBody" : "nextLinkWaitBody"));
  }
  // Its QR codes (DAN-89): table cards for table service, the "skip the queue" card for collection.
  if (noTables ? now.settings.collection : now.settings.table || now.settings.collection) {
    const cards = now.settings.table && !noTables;
    steps.push(suggestion("tables", cards ? "nextTablesTitle" : "nextQrTitle", cards ? "nextTablesBody" : "nextQrBody", "nextQrGo", settingsRoute("tables")));
  }
  steps.push(suggestion("till", "nextTillTitle", "nextTillBody", "createOrder", "/shop/till"));

  const todo = steps.filter((step) => step.state === "todo");
  return { canOrder, steps, missing: todo.filter((step) => step.blocks), left: todo.filter((step) => !step.blocks) };
}

/** A step in a few words, as a verb and what to do: "Connect card payments". */
export function stepWords(step: NextStep): CopyKey {
  if (step.id === "publish") return step.title === "nextPublishTitle" ? "notYetPublish" : "notYetAdd";
  if (step.id === "connect_card") return "notYetCard";
  if (step.id === "phone") return "notYetPhone";
  if (step.id === "business") return "notYetBusiness";
  if (step.id === "pay") return "notYetPay";
  if (step.id === "add_tables") return "notYetTables";
  return step.id === "bank" ? "notYetBank" : "notYetWays";
}

/** The same words inside a sentence. (Chinese has no capitals to lower.) */
export const inSentence = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);

/** What is missing, all of it, in one line: "Add an item and connect card payments first." Four things at most: the phone number (DAN-273), who runs the shop (DAN-312), an item, and a way to pay. Empty once customers can order. */
export function notYetWords(day: Pick<FirstDay, "missing">, t: (key: CopyKey) => string): string {
  const [first, second, third, fourth] = day.missing.map((step) => t(stepWords(step)));
  if (!first) return "";
  if (!second) return t("notYetOne").replace("{first}", first);
  if (!third) return t("notYetTwo").replace("{first}", first).replace("{second}", inSentence(second));
  const three = t(fourth ? "notYetFour" : "notYetThree").replace("{first}", first).replace("{second}", inSentence(second)).replace("{third}", inSentence(third));
  return fourth ? three.replace("{fourth}", inSentence(fourth)) : three;
}
