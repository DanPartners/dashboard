import { readPlan, type ShopPlan } from "./plans";
import { allergensOf, carried, groupsInput, normalizeGroups, type ConstraintGroup, type GroupDraft } from "./constraints";
import { normalizeAddons } from "./addons";
import { asDanError, DanError, type Short } from "./errors";
import { SHOP_STOPPED, tellShopStopped, tellSignInEnded } from "./sign-in-ended";
import { normalizeServerUrl } from "./url";
import type {
  ActivityPage,
  ActivityQuery,
  Addon,
  AwaitingPayment,
  Brand,
  Category,
  CategoryNames,
  CreateOrderInput,
  Customer,
  DanClient,
  MenuItem,
  MenuItemPatch,
  MenuPayload,
  NewMenuItem,
  Order,
  OrderStatus,
  SalesLastWeek,
  SalesRange,
  SalesSummary,
  ServerPing,
  Shop,
  ShopPatch,
} from "./types";
import { DAN_PRODUCT } from "./types";
import { isShopType, normalised, type BankDetails, type Opening, type OrderingSettings, type OrderingSetup, type ShopType, type WaysReady } from "./ordering";
import { DEFAULT_BOARD, type Board } from "./board";
import type { Business, BusinessInput } from "./business";
import { HISTORY_PAGE, historyPage, type OrderHistoryFilter, type OrderPage } from "./history";
import { orderEditFields, type OrderEdit, type OrderEditInput } from "./order-edit";
import { DEFAULT_UBER, UBER_FIELDS, type UberKeys, type UberOptions, type UberOptionsInput } from "./uber";

/**
 * Talks to the shop over GraphQL, at the Dan cloud's one address, which runs
 * every shop's rules (RK, 1 Dec 2026, DAN-94: there is no shop server). The
 * wire contract is the shop's schema (`dan-server schema`, from the dan-server
 * crate in the cloud's repository); this file asks for exactly the fields the
 * types in ./types.ts declare.
 */

const PING_TIMEOUT_MS = 6000;

const SHOP = "id name nameZh address city phone";
const ACTIVITY_ENTRY = "id at byId byName byRole action orderId orderNumber detail";
const CATEGORY = "id nameEn nameZh sort";
const MENU_ITEM_BASE =
  "id number categoryId nameEn nameZh descriptionEn pricePence allergens soldOut kind includes { number qty }";
const MENU_ITEM_PHOTO = `${MENU_ITEM_BASE} photo`;
/** With an item's options (DAN-32). */
const MENU_ITEM_OPTIONS = `${MENU_ITEM_PHOTO} options { id nameEn nameZh kind choices { id nameEn nameZh pricePence allergens } }`;
/** With whether the item is a draft. */
const MENU_ITEM = `${MENU_ITEM_OPTIONS} draft`;
/** With what the item and each choice carry from the shop's groups of constraints (DAN-69). */
const MENU_ITEM_CONSTRAINTS = MENU_ITEM.replace("allergens soldOut", "allergens constraints soldOut").replace("pricePence allergens }", "pricePence allergens constraints }");
/** With how many are left (DAN-138). */
const MENU_ITEM_STOCK = `${MENU_ITEM_CONSTRAINTS} remaining`;
/** With whether the owner said that the item, or a choice, has none of the 14 allergens (DAN-211, text 55). */
const MENU_ITEM_NONE = MENU_ITEM_STOCK.replace("allergens constraints soldOut", "allergens noAllergens constraints soldOut").replace("pricePence allergens constraints }", "pricePence allergens noAllergens constraints }");
/** With whether the item comes ready packed, and the words of its label (DAN-311). */
const MENU_ITEM_LABEL = `${MENU_ITEM_NONE} readyPacked labelText`;
/** What the server may know of an item, newest first: asked in turn until one is read. */
const MENU_ITEM_LEVELS = [MENU_ITEM_LABEL, MENU_ITEM_NONE, MENU_ITEM_STOCK, MENU_ITEM_CONSTRAINTS, MENU_ITEM, MENU_ITEM_OPTIONS, MENU_ITEM_PHOTO, MENU_ITEM_BASE];
/** A set that cannot be made now, and the dish it is short of (DAN-261). */
const SHORT_SET = "number short reason";
const CONSTRAINT_GROUP_BEFORE = "id nameEn nameZh entries { id nameEn nameZh } confirmEn confirmZh ask on locked";
/** With whether asking about it is the owner's to choose (DAN-309). */
const CONSTRAINT_GROUP = `${CONSTRAINT_GROUP_BEFORE} askFixed`;

/**
 * A shop server from before drafts does not say: every item it has is for
 * sale. One from before constraints sends allergens only: they are what the
 * item carries.
 */
function withDraft(item: MenuItem): MenuItem {
  return {
    ...item,
    draft: item.draft ?? false,
    constraints: carried(item),
    ...(item.options ? { options: item.options.map((group) => ({ ...group, choices: group.choices.map((choice) => ({ ...choice, constraints: carried(choice) })) })) } : {}),
  };
}

/** An item as a shop server from before constraints takes it: its allergens, and nothing from other groups. */
function beforeConstraints<T extends { allergens?: MenuItem["allergens"]; constraints?: string[]; options?: MenuItem["options"] }>(sent: T): T {
  const next = { ...sent };
  if (next.constraints) {
    next.allergens = allergensOf(next.constraints);
    delete next.constraints;
  }
  if (next.options) {
    next.options = next.options.map((group) => ({
      ...group,
      choices: group.choices.map(({ constraints, ...choice }) => ({ ...choice, allergens: constraints ? allergensOf(constraints) : choice.allergens })),
    }));
  }
  return next;
}

/** An item as a server from before "none of the 14" takes it: without that word, on the item and on each choice. */
function beforeNone<T extends { noAllergens?: boolean; options?: MenuItem["options"] }>(sent: T): T {
  const next = { ...sent };
  delete next.noAllergens;
  if (next.options) next.options = next.options.map((group) => ({ ...group, choices: group.choices.map((choice) => {
        const rest = { ...choice };
        delete rest.noAllergens;
        return rest;
      }),
    }));
  return next;
}

/** Whether a label is sent with an item. A cloud from before it would drop the words, so the item is not sent there without them (DAN-311). */
const hasLabel = (sent: { readyPacked?: boolean; labelText?: string }) => sent.readyPacked === true || Boolean(sent.labelText?.trim());

/** An item as a cloud from before the label of a ready-packed one takes it. */
function beforeLabel<T extends { readyPacked?: boolean; labelText?: string }>(sent: T): T {
  const next = { ...sent };
  delete next.readyPacked;
  delete next.labelText;
  return next;
}

/** An item as it is sent now: each choice says what it carries in the one field, so an old list of allergens cannot bring one back. */
function withConstraints<T extends { options?: MenuItem["options"] }>(sent: T): T {
  if (!sent.options) return sent;
  return { ...sent, options: sent.options.map((group) => ({ ...group, choices: group.choices.map((choice) => (choice.constraints ? { ...choice, allergens: allergensOf(choice.constraints) } : choice)) })) };
}
const ADDON_BEFORE_LEVELS = "id nameEn nameZh scope kind value auto required channels";
// What each is on, and which items or categories (DAN-86).
const ADDON_BEFORE_ALLERGENS = `${ADDON_BEFORE_LEVELS} level targets`;
/** What an extra brings to an item (DAN-310). */
const ADDON = `${ADDON_BEFORE_ALLERGENS} allergens constraints noAllergens`;
const APPLIED_ADDON = "id nameEn nameZh kind value amountPence";
/** A shop server from before payment per way (DAN-63): the shop-wide switches only. */
const ORDERING_BEFORE =
  "settings { till table collection delivery uberDirect payInPerson stripe bankTransfer deliveryFeePence deliveryMinimumPence } bank { accountName sortCode accountNumber referencePrefix } uberReady";
const WAY_PAY = "inPerson card bankTransfer";
const ORDERING = ORDERING_BEFORE.replace(
  "deliveryMinimumPence }",
  `deliveryMinimumPence payments { table { ${WAY_PAY} } collection { ${WAY_PAY} } delivery { ${WAY_PAY} } } }`,
);
/** With the shop's own words on how far it delivers (DAN-211, text 33). */
const ORDERING_AREA = ORDERING.replace("deliveryMinimumPence payments", "deliveryMinimumPence deliveryAreaEn deliveryAreaZh payments");
/** What the server sent, with each way's payments always there. */
const withWays = (setup: OrderingSetup): OrderingSetup => ({ ...setup, settings: normalised(setup.settings) });
const OPENING = "open reason since";
/** With the limits of waiting orders that are reached now (DAN-265). */
const OPENING_FULL = `${OPENING} full { kind limit }`;
const WAYS_READY_BEFORE = "table collection delivery cards";
/** With whether the shop needs a phone number before it can open (DAN-273). */
const WAYS_READY = `${WAYS_READY_BEFORE} phoneNeeded`;
/** With whether Stripe has stopped cards that worked, or holds the payouts (DAN-271). */
const WAYS_READY_STRIPE = `${WAYS_READY} cardsState payoutsHeld`;
/** With whether the owner still has to say who runs the shop (DAN-312). */
const WAYS_READY_BUSINESS = `${WAYS_READY_STRIPE} businessNeeded`;
/** Who runs the shop. */
const BUSINESS = "kind legalName companyNumber registeredIn registeredOffice businessAddress email vatNumber";
/** The order fields a shop server from before delivery and bank transfer knows. */
const ORDER_HEAD = "id number createdAt source fulfilment status customerName phone address notes table totalPence payment { method status }";
const LINE_FIELDS = "itemId number nameEn nameZh qty unitPricePence kind components { number nameEn nameZh qty }";
/** What a line kept of its allergens (DAN-308), on an order and on a kitchen's ticket. */
export const KEPT_ALLERGENS = "allergens { listed { id nameEn nameZh } notGivenFor { nameEn nameZh } }";
const ORDER_FIELDS_BASE = `${ORDER_HEAD}
  lines { ${LINE_FIELDS} }`;
/** With the options chosen for each item, and the add-ons on items and on the bill (DAN-32). */
const ORDER_FIELDS_PRICED = `${ORDER_HEAD}
  lines { ${LINE_FIELDS} options { groupId choiceId groupEn groupZh nameEn nameZh pricePence } addons { ${APPLIED_ADDON} } } addons { ${APPLIED_ADDON} }`;
const BOARD_COLUMN = "id nameEn nameZh role colour";
const COURIER = "courier { deliveryId status trackingUrl feePence pickupEta dropoffEta courierName problem } refund";
/** Turned down while it was still new (DAN-131). */
const REJECTED = "rejected";
/** The promo code typed at checkout, and whether a code made it free (DAN-67). The same `payment` again: GraphQL merges the two. */
const PROMO = "promo { codeId code kind value amountPence } payment { free }";
/** Whether the card payment was taken on Square (DAN-243). */
const ON_SQUARE = "paidOnSquare";
/** Which way an order was paid online (DAN-244). The same `payment` again. */
const PAID_WAY = "payment { onlineWay }";
/** Whether Square still shows the items as they were first paid for (DAN-253). */
const SQUARE_FIRST = "squareShowsFirst";
/** The reference a bank transfer was paid with (DAN-272), and what a changed or cancelled order still owes either way (DAN-273): one cloud brought both. */
const TRANSFER_REFERENCE = "bankReference";
const MONEY_DUE = "settledPence differencePence giveBack { paymentPence counterPence }";
/** Whether something on it is only for people aged 18 or over (DAN-296). */
const AGE_CHECK = "ageCheck";
/** The allergens of each line, as the order kept them (DAN-308). The same `lines` again: GraphQL merges the two. */
const LINE_ALLERGENS = `lines { ${KEPT_ALLERGENS} }`;
/**
 * What the server knows: 12 with the age check (DAN-296), 11 with a bank transfer's reference (DAN-272) and what is due after a change (DAN-273), 10 with whether Square still shows the first items (DAN-253), 9 with which way an order was paid online (DAN-244), 8 with card payments on Square (DAN-243), 7 with promo codes (DAN-67), 6 with who took it (DAN-44), 5 with options and add-ons (DAN-32), 4 with the owner's changes (DAN-31),
 * 3 with board columns (DAN-25), 2 with couriers (DAN-23), 1 with delivery fees, 0 before them. How an order was paid in person
 * (`paidWith`, DAN-75) is no longer asked: an order is Paid or Not paid yet (DAN-91).
 */
// 13: the board is asked for every older order that is still open, too (DAN-211, text 67). Its fields are those of 12.
// 14: with the allergens that each line kept (DAN-308).
let orderLevel = 14;
/** The order fields the dashboard uses, for queries and the live channel alike. */
export function orderFields(): string {
  const taken = `${ORDER_FIELDS_PRICED} deliveryFeePence deliveryBy ${COURIER} column columnAt columnRemap editCount paidPence takenBy { id name } ${REJECTED}`;
  if (orderLevel >= 12) return `${taken} ${PROMO} ${ON_SQUARE} ${PAID_WAY} ${SQUARE_FIRST} ${TRANSFER_REFERENCE} ${MONEY_DUE} ${AGE_CHECK}${orderLevel >= 14 ? ` ${LINE_ALLERGENS}` : ""}`;
  if (orderLevel === 11) return `${taken} ${PROMO} ${ON_SQUARE} ${PAID_WAY} ${SQUARE_FIRST} ${TRANSFER_REFERENCE} ${MONEY_DUE}`;
  if (orderLevel === 10) return `${taken} ${PROMO} ${ON_SQUARE} ${PAID_WAY} ${SQUARE_FIRST}`;
  if (orderLevel === 9) return `${taken} ${PROMO} ${ON_SQUARE} ${PAID_WAY}`;
  if (orderLevel === 8) return `${taken} ${PROMO} ${ON_SQUARE}`;
  if (orderLevel === 7) return `${taken} ${PROMO}`;
  if (orderLevel === 6) return taken;
  if (orderLevel === 5) return `${ORDER_FIELDS_PRICED} deliveryFeePence deliveryBy ${COURIER} column columnAt columnRemap editCount paidPence`;
  if (orderLevel === 4) return `${ORDER_FIELDS_BASE} deliveryFeePence deliveryBy ${COURIER} column columnAt columnRemap editCount paidPence`;
  if (orderLevel === 3) return `${ORDER_FIELDS_BASE} deliveryFeePence deliveryBy ${COURIER} column columnAt columnRemap`;
  if (orderLevel === 2) return `${ORDER_FIELDS_BASE} deliveryFeePence deliveryBy ${COURIER}`;
  return orderLevel === 1 ? `${ORDER_FIELDS_BASE} deliveryFeePence deliveryBy` : ORDER_FIELDS_BASE;
}
const CUSTOMER = "id phone name stamps rewardsRedeemed createdAt";
const PLAN = "plan bannerLimit videoBanners features { feature unlocked built }";
const PLAN_NOTICE = " planNotice { to timedMenus stockCounts tableCalls }";
const SALES =
  "range orderCount totalPence averagePence collectionCount deliveryCount eatInCount openCount topItems { number nameEn nameZh qty totalPence }";
/** With what was paid in person by cash and by card machine, and what is still to pay (DAN-75). */
const SALES_PAID = `${SALES} paidInPersonPence toPayPence`;
/** A cloud from before Paid only (DAN-91): paid in person was split into cash and card machine. */
const SALES_CASH = `${SALES} cashPence cardMachinePence toPayPence`;

type GraphQLError = { message?: string; extensions?: { code?: unknown; item?: unknown; short?: unknown; left?: unknown } & Record<string, unknown> };
type GraphQLBody<T> = { data?: T | null; errors?: GraphQLError[] };

export function endpoint(baseUrl: string): string {
  return `${normalizeServerUrl(baseUrl)}/graphql`;
}

/**
 * The three ways a call ends without a usable answer, told apart here and
 * nowhere else (DAN-211, text 49):
 *
 * 1. `NotKnownError` (code `bad_response`): the cloud read the request and
 *    refused it whole, in whole JSON, as one from before a field or a value in
 *    it does. Nothing was done, so it may be asked again for less. Only this
 *    means "an older cloud".
 * 2. `unreachable`: no answer came, or one that broke off or is not whole
 *    JSON. What was asked for may have been done; nothing is sent again by
 *    itself, and a read asks the same whole question again.
 * 3. `timeout` (a read) and `no_answer` (a change): the time limit passed.
 *    A change may have been done.
 */
export class NotKnownError extends DanError {}

/** Nobody can tell whether a change arrived: no answer, one too late, or one that could not be read. A cloud's own refusal is not this. */
export function unanswered(error: unknown): boolean {
  if (!(error instanceof DanError) || error instanceof NotKnownError) return false;
  return ["unreachable", "timeout", "no_answer", "bad_response"].includes(error.code);
}

/** How long a call may go without an answer (DAN-211, text 49), and the longer limits of calls that are slow by nature. */
export const CALL_LIMIT_MS = 20_000;
/** Reading a menu with AI: the cloud may ask the AI three times, 45 seconds each, and open a link before that. */
export const AI_IMPORT_LIMIT_MS = 4 * 60_000;
export const AI_TEST_LIMIT_MS = 60_000;
/** Whatever waits for Stripe, Square or Uber, publishing an import, and sending a photo or the logo. */
export const SLOW_LIMIT_MS = 2 * 60_000;

const NO_ANSWER = () => new DanError("no_answer", "No answer from Dan. Check your connection, then look whether it was saved.");

/** A signal that ends a call after `limitMs`, or when the caller's own signal does. `late()` says the limit ended it. */
function limited(limitMs: number, outer?: AbortSignal) {
  const controller = new AbortController();
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    controller.abort();
  }, limitMs);
  const follow = () => controller.abort();
  if (outer?.aborted) controller.abort();
  else outer?.addEventListener("abort", follow, { once: true });
  return {
    signal: controller.signal,
    late: () => late,
    done: () => {
      clearTimeout(timer);
      outer?.removeEventListener("abort", follow);
    },
  };
}

/** The numbers a refusal for too little stock comes with (DAN-261); none from a cloud from before them. */
function shortFrom(extensions: GraphQLError["extensions"]): Short | undefined {
  const { item, short, left } = extensions ?? {};
  return typeof item === "number" && typeof short === "number" && typeof left === "number" ? { item, short, left } : undefined;
}

/** What a refusal says besides its code (the line and the names of an import that cannot be published, say); nothing when it says no more. */
function detailsFrom(extensions: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!extensions) return undefined;
  const rest = Object.fromEntries(Object.entries(extensions).filter(([key]) => key !== "code"));
  return Object.keys(rest).length > 0 ? rest : undefined;
}

function errorFrom(error: GraphQLError | undefined, status: number): DanError {
  const code = typeof error?.extensions?.code === "string" ? error.extensions.code : undefined;
  if (code) return new DanError(code, error?.message || "The server could not do that.", shortFrom(error?.extensions), detailsFrom(error?.extensions));
  if (status === 401) return new DanError("unauthorized", "Those details were not recognised.");
  return new (error ? NotKnownError : DanError)("bad_response", "The server answered in a way Dan could not read.");
}

/** The error to throw. One that says the sign-in has ended is told on the way, whatever was asked (DAN-256). */
function refusal(error: DanError, token?: string | null): DanError {
  if (token && error.code === "unauthorized") tellSignInEnded(token);
  if (token && error.code === SHOP_STOPPED) tellShopStopped(token);
  return error;
}

/**
 * Sends one GraphQL operation and returns its data, or throws a DanError with the server's code.
 * A call ends after 20 seconds without an answer unless `limitMs` names more: a read then says
 * `timeout`, a change `no_answer`, because it may have been done (DAN-211, text 49).
 */
export async function graphql<T>(
  baseUrl: string,
  query: string,
  variables: Record<string, unknown> = {},
  options: { token?: string | null; fetchImpl?: typeof fetch; signal?: AbortSignal; limitMs?: number } = {},
): Promise<T> {
  const limit = limited(options.limitMs ?? CALL_LIMIT_MS, options.signal);
  const change = /^\s*mutation\b/.test(query);
  const tooLate = () => (change ? NO_ANSWER() : new DanError("timeout", "The Dan cloud took too long to answer."));
  let response: Response;
  let text: string | null = null;
  try {
    try {
      response = await (options.fetchImpl ?? fetch)(endpoint(baseUrl), {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        },
        body: JSON.stringify({ query, variables }),
        cache: "no-store",
        signal: limit.signal,
      });
    } catch (error) {
      throw limit.late() ? tooLate() : asDanError(error);
    }
    try {
      text = await response.text();
    } catch {
      // The answer broke off, or the time ran out while it was being read.
      if (limit.late()) throw tooLate();
    }
  } finally {
    limit.done();
  }
  let body: GraphQLBody<T> | null = null;
  try {
    body = text ? (JSON.parse(text) as GraphQLBody<T>) : null;
  } catch {
    body = null;
  }
  // An answer that is not whole is no answer: only whole JSON can say that the cloud does not know a field. 401 still means signed out.
  if (!body || typeof body !== "object") {
    if (response.status === 401) throw refusal(errorFrom(undefined, 401), options.token);
    throw new DanError("unreachable", "The Dan cloud could not be reached. Check the internet connection.");
  }
  if (body.errors?.length) throw refusal(errorFrom(body.errors[0], response.status), options.token);
  if (!response.ok || body.data == null) throw refusal(errorFrom(undefined, response.status), options.token);
  return body.data;
}

/**
 * Is the Dan cloud there, with this shop? Asked with the shop's token: on the
 * cloud's one address a call without one is nobody's, and nobody's schema has
 * no ping. Feeds the Dan cloud light (DAN-94).
 */
export async function pingServer(input: string, fetchImpl: typeof fetch = fetch, token?: string | null): Promise<ServerPing> {
  const base = normalizeServerUrl(input);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
  try {
    const data = await graphql<{ ping: ServerPing }>(base, `query Ping { ping { ok product version shop { ${SHOP} } } }`, {}, { fetchImpl, signal: controller.signal, token });
    const ping = data.ping;
    if (!ping || ping.ok !== true || ping.product !== DAN_PRODUCT || !ping.shop?.name) {
      throw new DanError("not_dan", "That address answered, but it is not a Dan server.");
    }
    return ping;
  } catch (error) {
    if (error instanceof DanError) {
      // Not there, or too slow. Anything else that answered is not Dan.
      if (["unreachable", "timeout", "not_dan"].includes(error.code)) throw error;
      throw new DanError("not_dan", "That address answered, but it is not a Dan server.");
    }
    throw asDanError(error);
  } finally {
    clearTimeout(timer);
  }
}

export class GraphQLDanClient implements DanClient {
  constructor(
    private readonly baseUrl: string,
    private readonly token?: string | null,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private run<T>(query: string, variables: Record<string, unknown> = {}, limitMs?: number): Promise<T> {
    return graphql<T>(this.baseUrl, query, variables, { token: this.token, fetchImpl: this.fetchImpl, limitMs });
  }

  async logout(): Promise<void> {
    await this.run<{ logout: boolean }>("mutation Logout { logout }");
  }

  /**
   * Runs a query that asks for item photos. A shop server from before them
   * does not know the field and says so without a code (a query it cannot
   * read), so the query is asked once more without it.
   */
  private async withPhotos<T>(query: (fields: string) => string, variables: Record<string, unknown> = {}, from = 0): Promise<T> {
    for (const fields of MENU_ITEM_LEVELS.slice(from, -1)) {
      try {
        return await this.run<T>(query(fields), variables);
      } catch (error) {
        if (!(error instanceof NotKnownError)) throw error;
      }
    }
    return this.run<T>(query(MENU_ITEM_BASE), variables);
  }

  async getMenu(): Promise<MenuPayload> {
    const ask = (fields: string, sets = "") => `query Catalog { catalog { categories { id nameEn nameZh sort } items { ${fields} }${sets} } }`;
    const menu = ({ catalog }: { catalog: MenuPayload }) => ({ ...catalog, items: catalog.items.map(withDraft), shortSets: catalog.shortSets ?? [] });
    for (const fields of [MENU_ITEM_LABEL, MENU_ITEM_NONE, MENU_ITEM_STOCK]) {
      try {
        return menu(await this.run(ask(fields, ` shortSets { ${SHORT_SET} }`)));
      } catch (error) {
        if (!(error instanceof NotKnownError)) throw error;
      }
    }
    // A cloud from before it said which sets cannot be made: it is older than "none of the 14", so that level is not asked twice (DAN-211, text 55).
    return menu(await this.withPhotos<{ catalog: MenuPayload }>(ask, {}, 2));
  }

  /** Owner only. Takes an item's photo off (any server). */
  async removeMenuItemPhoto(id: string): Promise<MenuItem> {
    const data = await this.run<{ removeItemPhoto: MenuItem }>(
      `mutation RemoveItemPhoto($id: ID!) { removeItemPhoto(id: $id) { ${MENU_ITEM} } }`,
      { id },
    );
    return withDraft(data.removeItemPhoto);
  }

  // ------------------------------------------------------------ building the menu (owner only)

  async createMenuItem(input: NewMenuItem): Promise<MenuItem> {
    const create = (fields: string, sent: NewMenuItem) =>
      this.run<{ createItem: MenuItem }>(`mutation CreateItem($input: NewItem!) { createItem(input: $input) { ${fields} } }`, { input: sent });
    try {
      return withDraft((await create(MENU_ITEM_LABEL, withConstraints(input))).createItem);
    } catch (error) {
      if (!(error instanceof NotKnownError) || hasLabel(input)) throw error;
    }
    input = beforeLabel(input);
    try {
      return withDraft((await create(MENU_ITEM_NONE, withConstraints(input))).createItem);
    } catch (error) {
      if (!(error instanceof NotKnownError)) throw error;
    }
    input = beforeNone(input);
    try {
      return withDraft((await create(MENU_ITEM_CONSTRAINTS, withConstraints(input))).createItem);
    } catch (error) {
      if (!(error instanceof NotKnownError)) throw error;
    }
    // A shop server from before constraints: refused before anything was saved, so asking again saves once.
    return withDraft((await create(MENU_ITEM, beforeConstraints(input))).createItem);
  }

  async deleteMenuItem(id: string): Promise<void> {
    await this.run<{ deleteItem: boolean }>(`mutation DeleteItem($id: ID!) { deleteItem(id: $id) }`, { id });
  }

  async createCategory(names: CategoryNames): Promise<Category> {
    const data = await this.run<{ createCategory: Category }>(
      `mutation CreateCategory($input: CategoryInput!) { createCategory(input: $input) { ${CATEGORY} } }`,
      { input: names },
    );
    return data.createCategory;
  }

  async updateCategory(id: string, names: CategoryNames): Promise<Category> {
    const data = await this.run<{ updateCategory: Category }>(
      `mutation UpdateCategory($id: ID!, $input: CategoryInput!) { updateCategory(id: $id, input: $input) { ${CATEGORY} } }`,
      { id, input: names },
    );
    return data.updateCategory;
  }

  async deleteCategory(id: string): Promise<void> {
    await this.run<{ deleteCategory: boolean }>(`mutation DeleteCategory($id: ID!) { deleteCategory(id: $id) }`, { id });
  }

  async reorderCategories(ids: string[]): Promise<Category[]> {
    const data = await this.run<{ reorderCategories: Category[] }>(
      `mutation ReorderCategories($ids: [ID!]!) { reorderCategories(ids: $ids) { ${CATEGORY} } }`,
      { ids },
    );
    return data.reorderCategories;
  }

  async updateShop(patch: ShopPatch): Promise<Shop> {
    const data = await this.run<{ updateShop: Shop }>(
      `mutation UpdateShop($patch: ShopPatch!) { updateShop(patch: $patch) { ${SHOP} } }`,
      { patch },
    );
    return data.updateShop;
  }

  /** The shop's add-ons. A server from before add-ons has none. */
  /**
   * The shop's groups of constraints (DAN-69). A shop server from before them
   * does not know the field: it has the allergens alone, asked.
   */
  async getConstraintGroups(): Promise<ConstraintGroup[]> {
    for (const fields of [CONSTRAINT_GROUP, CONSTRAINT_GROUP_BEFORE]) {
      try {
        const data = await this.run<{ constraintGroups: ConstraintGroup[] }>(`query ConstraintGroups { constraintGroups { ${fields} } }`);
        return normalizeGroups(data.constraintGroups);
      } catch (error) {
        if (!(error instanceof NotKnownError)) throw error;
      }
    }
    return normalizeGroups(undefined);
  }

  async saveConstraintGroups(groups: GroupDraft[]): Promise<ConstraintGroup[]> {
    const data = await this.run<{ saveConstraintGroups: ConstraintGroup[] }>(
      `mutation SaveConstraintGroups($groups: [ConstraintGroupInput!]!) { saveConstraintGroups(groups: $groups) { ${CONSTRAINT_GROUP} } }`,
      { groups: groupsInput(groups) },
    );
    return normalizeGroups(data.saveConstraintGroups);
  }

  async getAddons(): Promise<Addon[]> {
    for (const fields of [ADDON, ADDON_BEFORE_ALLERGENS]) {
      try {
        const data = await this.run<{ addons: Addon[] }>(`query Addons { addons { ${fields} } }`);
        return data.addons;
      } catch (error) {
        if (!(error instanceof NotKnownError)) throw error;
      }
    }
    // A shop server from before levels: an add-on on items is on every one of them.
    try {
      const data = await this.run<{ addons: Addon[] }>(`query Addons { addons { ${ADDON_BEFORE_LEVELS} } }`);
      return normalizeAddons(data.addons);
    } catch (error) {
      if (error instanceof NotKnownError) return [];
      throw error;
    }
  }

  /** Owner only. */
  async updateAddons(addons: Addon[]): Promise<Addon[]> {
    // What each is and what it is on, for every cloud since levels; one that knows what an extra brings is told that too (DAN-310).
    const before = ({ id, nameEn, nameZh, scope, level, targets, kind, value, auto, required, channels }: Addon) => ({ id, nameEn, nameZh, scope, level, targets, kind, value, auto, required, channels });
    // Its allergens are among what it carries, so those are not sent beside them.
    const now = (addon: Addon) => (addon.constraints ? { ...before(addon), constraints: addon.constraints, noAllergens: addon.noAllergens === true } : before(addon));
    for (const [fields, sent] of [[ADDON, now], [ADDON_BEFORE_ALLERGENS, before]] as const) {
      // An older cloud would drop what the owner has ticked without a word.
      if (sent === before && addons.some((addon) => addon.constraints?.length || addon.noAllergens)) {
        throw new DanError("server_too_old", "This shop's server is older than allergens on an extra. Update it, then save again.");
      }
      try {
        const data = await this.run<{ updateAddons: Addon[] }>(`mutation UpdateAddons($addons: [AddonInput!]!) { updateAddons(addons: $addons) { ${fields} } }`, { addons: addons.map(sent) });
        return data.updateAddons;
      } catch (error) {
        if (!(error instanceof NotKnownError)) throw error;
      }
    }
    // A shop server from before levels knows the bill and every item, and nothing between.
    if (addons.some((addon) => addon.level === "item" || (addon.level === "category" && addon.targets.length > 0))) {
      throw new DanError("server_too_old", "This shop's server is older than extras for one item or one category. Update it, then save again.");
    }
    const data = await this.run<{ updateAddons: Addon[] }>(`mutation UpdateAddons($addons: [AddonInput!]!) { updateAddons(addons: $addons) { ${ADDON_BEFORE_LEVELS} } }`, {
      addons: addons.map(({ id, nameEn, nameZh, scope, kind, value, auto, required, channels }) => ({ id, nameEn, nameZh, scope, kind, value, auto, required, channels })),
    });
    return normalizeAddons(data.updateAddons);
  }

  async getActivity(query: ActivityQuery = {}): Promise<ActivityPage> {
    const data = await this.run<{ activity: ActivityPage }>(
      `query Activity($by: String, $from: String, $to: String, $before: String, $limit: Int) { activity(by: $by, from: $from, to: $to, before: $before, limit: $limit) { more entries { ${ACTIVITY_ENTRY} } } }`,
      { by: query.by ?? null, from: query.from ?? null, to: query.to ?? null, before: query.before ?? null, limit: query.limit ?? 50 },
    );
    return data.activity;
  }

  async updateMenuItem(id: string, patch: MenuItemPatch): Promise<MenuItem> {
    const update = (fields: string) => `mutation UpdateItem($id: ID!, $patch: ItemPatch!) { updateItem(id: $id, patch: $patch) { ${fields} } }`;
    // A query the server cannot read is refused before it runs: asking again saves once.
    try {
      return withDraft((await this.run<{ updateItem: MenuItem }>(update(MENU_ITEM_LABEL), { id, patch: withConstraints(patch) })).updateItem);
    } catch (error) {
      if (!(error instanceof NotKnownError) || hasLabel(patch)) throw error;
    }
    patch = beforeLabel(patch);
    for (const fields of [MENU_ITEM_NONE, MENU_ITEM_STOCK, MENU_ITEM_CONSTRAINTS]) {
      try {
        return withDraft((await this.run<{ updateItem: MenuItem }>(update(fields), { id, patch: withConstraints(patch) })).updateItem);
      } catch (error) {
        if (!(error instanceof NotKnownError)) throw error;
      }
      // A server from before "none of the 14" does not know the word.
      patch = beforeNone(patch);
    }
    // A shop server from before constraints takes the allergens alone.
    const data = await this.withPhotos<{ updateItem: MenuItem }>(update, { id, patch: beforeConstraints(patch) }, 4);
    return withDraft(data.updateItem);
  }

  async setItemRemaining(id: string, remaining: number | null): Promise<MenuItem> {
    const set = (fields: string) =>
      this.run<{ setItemRemaining: MenuItem }>(
          `mutation SetItemRemaining($id: ID!, $remaining: Int) { setItemRemaining(id: $id, remaining: $remaining) { ${fields} } }`,
          { id, remaining },
        );
    let data: { setItemRemaining: MenuItem };
    try {
      data = await set(MENU_ITEM_NONE);
    } catch (error) {
      if (!(error instanceof NotKnownError)) throw error;
      data = await set(MENU_ITEM_STOCK);
    }
    return withDraft(data.setItemRemaining);
  }

  /** The board's orders: the newest 200, and every older one still in New, Preparing or Ready (DAN-211, text 67), newest first. */
  async getOrders(): Promise<{ orders: Order[] }> {
    try {
      // A cloud from before the older open orders does not know the argument: it is asked as before, one level down.
      return await this.run<{ orders: Order[] }>(`query Orders { orders${orderLevel >= 13 ? "(olderOpen: true)" : ""} { ${orderFields()} } }`);
    } catch (error) {
      // A shop server from before couriers (or delivery fees): ask for less from now on.
      if (orderLevel > 0 && error instanceof NotKnownError) {
        orderLevel -= 1;
        return this.getOrders();
      }
      throw error;
    }
  }

  async getOrder(id: string): Promise<Order> {
    const data = await this.run<{ order: Order }>(`query Order($id: ID!) { order(id: $id) { ${orderFields()} } }`, { id });
    return data.order;
  }

  /** Owner only. */
  async editOrder(id: string, input: OrderEditInput): Promise<Order> {
    // Only this answer says whether a kitchen printer prints a ticket for the change (DAN-211, text 38).
    const data = await this.run<{ editOrder: Order }>(`mutation EditOrder($id: ID!, $input: OrderEditInput!) { editOrder(id: $id, input: $input) { ${orderFields()} newTicketPrinting } }`, { id, input });
    return data.editOrder;
  }

  /** Owner only. */
  async moveOrderTo(id: string, column: string, key?: string): Promise<Order> {
    // The press's own key (DAN-211, text 38): the same key again answers with the order as it stands.
    const data = await this.run<{ moveOrderTo: Order }>(`mutation MoveOrderTo($id: ID!, $column: ID!, $key: String) { moveOrderTo(id: $id, column: $column, key: $key) { ${orderFields()} } }`, { id, column, key: key ?? null });
    return data.moveOrderTo;
  }

  /** Owner only. Final. */
  cancelOrder(id: string): Promise<Order> {
    return this.courierAction("cancelOrder", id);
  }

  /**
   * Owner only (DAN-273): the difference on a changed, paid order was given
   * back or collected, outside Dan. `differencePence` as the page showed it:
   * refused (`difference_changed`) when it is another by now.
   */
  async settleDifference(id: string, differencePence: number): Promise<Order> {
    const data = await this.run<{ settleDifference: Order }>(`mutation Settle($id: ID!, $differencePence: Int!) { settleDifference(id: $id, differencePence: $differencePence) { ${orderFields()} } }`, { id, differencePence });
    return data.settleDifference;
  }

  /** Owner only (DAN-131). Final: refused (`order_moved_on`) once the order has left New. */
  async rejectOrder(id: string): Promise<Order> {
    const data = await this.run<{ result: Order }>(`mutation Reject($id: ID!) { result: rejectOrder(id: $id) { ${orderFields()} } }`, { id });
    return data.result;
  }

  /** Owner only. */
  async getOrderEdits(orderId: string): Promise<OrderEdit[]> {
    const ask = async (detail: boolean, settled: boolean) =>
      (await this.run<{ orderEdits: OrderEdit[] }>(`query OrderEdits($id: ID!) { orderEdits(orderId: $id) { ${orderEditFields(detail, settled)} } }`, { id: orderId })).orderEdits;
    // A cloud from before settled sums (DAN-273), then one from before item options, which keeps the record without each line's detail.
    for (const settled of [true, false]) {
      try {
        return await ask(true, settled);
      } catch (error) {
        if (!(error instanceof NotKnownError)) throw error;
      }
    }
    return ask(false, false);
  }

  /**
   * The order list. A shop server from before the list answers `bad_response`:
   * then the list is made from the orders the board has (`fallback`).
   */
  async getOrderHistory(filter: OrderHistoryFilter = {}, before?: string | null, limit: number = HISTORY_PAGE, fallback?: Order[]): Promise<OrderPage> {
    try {
      const data = await this.run<{ orderHistory: OrderPage }>(
        `query OrderHistory($filter: OrderHistoryFilter, $before: String, $limit: Int) { orderHistory(filter: $filter, before: $before, limit: $limit) { orders { ${orderFields()} } next } }`,
        { filter: { search: filter.search ?? null, day: filter.day || null, status: filter.status?.length ? filter.status : null, toPay: filter.toPay ? true : null }, before: before ?? null, limit },
      );
      return data.orderHistory;
    } catch (error) {
      if (fallback && error instanceof NotKnownError) return historyPage(fallback, filter, before, limit);
      throw error;
    }
  }

  /** How the shop takes orders and payment. */
  async getOrderingSettings(): Promise<OrderingSetup> {
    // With who runs the shop still to say (DAN-312), when a table pays (DAN-239), the ways customers can order by now (DAN-220), the kind of shop (DAN-143), whether customers see the estimated wait (DAN-58), and whether the shop is open (DAN-88).
    // Then as a cloud from before the phone number a shop needs to open (DAN-273), and one from before when a table pays: no choice to show, and every order to pay is paid first.
    // First with the limits that are reached now (DAN-265); a cloud from before them is asked without.
    for (const [tablePays, ready, opening] of [["tablePaysAtEnd", WAYS_READY_BUSINESS, OPENING_FULL], ["tablePaysAtEnd", WAYS_READY_STRIPE, OPENING_FULL], ["tablePaysAtEnd", WAYS_READY, OPENING_FULL], ["tablePaysAtEnd", WAYS_READY, OPENING], ["tablePaysAtEnd", WAYS_READY_BEFORE, OPENING], ["", WAYS_READY_BEFORE, OPENING]]) {
      try {
        const data = await this.run<{ orderingSettings: OrderingSetup; opening: Opening; shopType: string | null; waysReady: WaysReady }>(
          `query Ordering { orderingSettings { ${ORDERING_AREA} showWait ${tablePays} } opening { ${opening} } shopType waysReady { ${ready} } }`,
        );
        return { ...withWays(data.orderingSettings), opening: data.opening, shopType: isShopType(data.shopType) ? data.shopType : null, waysReady: data.waysReady };
      } catch (error) {
        if (!(error instanceof NotKnownError)) throw error;
      }
    }
    // A cloud from before the ways customers can order by now: the dashboard does not say whether they can.
    try {
      const data = await this.run<{ orderingSettings: OrderingSetup; opening: Opening; shopType: string | null }>(`query Ordering { orderingSettings { ${ORDERING} showWait } opening { ${OPENING} } shopType }`);
      return { ...withWays(data.orderingSettings), opening: data.opening, shopType: isShopType(data.shopType) ? data.shopType : null };
    } catch (error) {
      if (!(error instanceof NotKnownError)) throw error;
    }
    // A cloud from before the kind of shop: it is counted by what the shop offers.
    try {
      const data = await this.run<{ orderingSettings: OrderingSetup; opening: Opening }>(`query Ordering { orderingSettings { ${ORDERING} showWait } opening { ${OPENING} } }`);
      return { ...withWays(data.orderingSettings), opening: data.opening };
    } catch (error) {
      if (!(error instanceof NotKnownError)) throw error;
    }
    // A cloud from before the estimated wait: no switch to show.
    try {
      const data = await this.run<{ orderingSettings: OrderingSetup; opening: Opening }>(`query Ordering { orderingSettings { ${ORDERING} } opening { ${OPENING} } }`);
      return { ...withWays(data.orderingSettings), opening: data.opening };
    } catch (error) {
      if (!(error instanceof NotKnownError)) throw error;
    }
    try {
      const data = await this.run<{ orderingSettings: OrderingSetup }>(`query Ordering { orderingSettings { ${ORDERING} } }`);
      return withWays(data.orderingSettings);
    } catch (error) {
      if (!(error instanceof NotKnownError)) throw error;
    }
    // A shop server from before payment per way: every way takes what its switches say.
    try {
      const data = await this.run<{ orderingSettings: OrderingSetup }>(`query Ordering { orderingSettings { ${ORDERING_BEFORE} } }`);
      return withWays(data.orderingSettings);
    } catch (error) {
      // Settings that could not be loaded are never Dan's starting settings: a Save would switch the shop's own off (DAN-211, text 49).
      throw error;
    }
  }

  /** The ways customers can order by now (DAN-220), asked again after the settings are saved. */
  async getWaysReady(): Promise<WaysReady> {
    const ask = async (fields: string) => (await this.run<{ waysReady: WaysReady }>(`query WaysReady { waysReady { ${fields} } }`)).waysReady;
    for (const fields of [WAYS_READY_BUSINESS, WAYS_READY_STRIPE, WAYS_READY]) {
      try {
        return await ask(fields);
      } catch (error) {
        if (!(error instanceof NotKnownError)) throw error;
      }
    }
    return ask(WAYS_READY_BEFORE);
  }

  /** Owner only. Whether customers see the estimated wait on their order's page (DAN-58). */
  async setShowWait(show: boolean): Promise<boolean> {
    const data = await this.run<{ setShowWait: { showWait: boolean } }>("mutation SetShowWait($show: Boolean!) { setShowWait(show: $show) { showWait } }", { show });
    return data.setShowWait.showWait;
  }

  /** Owner only. Whether a table that pays at the counter pays at the end, or before the shop starts (DAN-239). */
  async setTablePaysAtEnd(atEnd: boolean): Promise<boolean> {
    const data = await this.run<{ setTablePaysAtEnd: { tablePaysAtEnd: boolean } }>("mutation SetTablePaysAtEnd($atEnd: Boolean!) { setTablePaysAtEnd(atEnd: $atEnd) { tablePaysAtEnd } }", { atEnd });
    return data.setTablePaysAtEnd.tablePaysAtEnd;
  }

  /** Owner only. Opens or closes the shop (DAN-88). */
  async setOpen(open: boolean): Promise<Opening> {
    const ask = (fields: string) => this.run<{ setOpen: Opening }>(`mutation SetOpen($open: Boolean!) { setOpen(open: $open) { ${fields} } }`, { open });
    try {
      return (await ask(OPENING_FULL)).setOpen;
    } catch (error) {
      // A cloud from before the limits (DAN-265) refuses the whole request: nothing was done, so it is asked again without them.
      if (!(error instanceof NotKnownError)) throw error;
      return (await ask(OPENING)).setOpen;
    }
  }

  /** Owner only. `bank` replaces the bank details (all empty clears them); left out, they stay. */
  /** Owner only. The kind of shop, and nothing else (RK, 6 Dec 2026, DAN-143): what the shop offers stays as it is. */
  async setShopType(type: ShopType): Promise<ShopType> {
    const data = await this.run<{ setShopType: string }>(`mutation SetShopType($t: ShopType!) { setShopType(type: $t) }`, { t: type });
    if (!isShopType(data.setShopType)) throw new DanError("bad_response", "The cloud answered with a kind of shop this dashboard does not know.");
    return data.setShopType;
  }

  async updateOrderingSettings(settings: OrderingSettings, bank?: BankDetails | null): Promise<OrderingSetup> {
    const save = (fields: string, sent: OrderingSettings) =>
      this.run<{ updateOrderingSettings: OrderingSetup }>(
        `mutation SaveOrdering($settings: OrderingSettingsInput!, $bank: BankDetailsInput) { updateOrderingSettings(settings: $settings, bank: $bank) { ${fields} } }`,
        { settings: sent, bank: bank ?? null },
      );
    try {
      return withWays((await save(ORDERING_AREA, settings)).updateOrderingSettings);
    } catch (error) {
      if (!(error instanceof NotKnownError)) throw error;
    }
    // A cloud from before a shop said how far it delivers (DAN-211, text 33).
    const before = { ...settings };
    delete before.deliveryAreaEn;
    delete before.deliveryAreaZh;
    try {
      return withWays((await save(ORDERING, before)).updateOrderingSettings);
    } catch (error) {
      if (!(error instanceof NotKnownError)) throw error;
    }
    // A shop server from before payment per way takes the shop-wide switches only.
    delete before.payments;
    return withWays((await save(ORDERING_BEFORE, before)).updateOrderingSettings);
  }

  /**
   * The shop's board: the same four columns for every shop (DAN-118). The
   * preset is no longer asked for. A cloud from before columns: the defaults.
   */
  async getBoard(): Promise<Board> {
    try {
      const data = await this.run<{ board: Board }>(`query Board { board { columns { ${BOARD_COLUMN} } } }`);
      return data.board;
    } catch (error) {
      if (error instanceof NotKnownError) return DEFAULT_BOARD;
      throw error;
    }
  }

  /** Moves a ticket to the next column. A shop server from before columns: by status. */
  async moveOrder(id: string, column: string, status: OrderStatus, key?: string): Promise<Order> {
    try {
      // The press's own key (DAN-211, text 38): the same key again answers with the order as it stands.
      const data = await this.run<{ moveOrder: Order }>(
        `mutation MoveOrder($id: ID!, $column: ID!, $key: String) { moveOrder(id: $id, column: $column, key: $key) { ${orderFields()} } }`,
        { id, column, key: key ?? null },
      );
      return data.moveOrder;
    } catch (error) {
      if (error instanceof NotKnownError) return this.updateOrder(id, { status });
      throw error;
    }
  }

  /** The shop's Uber Direct options. A shop server from before them: not connected. */
  async getUberOptions(): Promise<UberOptions> {
    try {
      const data = await this.run<{ uberOptions: UberOptions }>(`query Uber { uberOptions { ${UBER_FIELDS} } }`);
      return data.uberOptions;
    } catch (error) {
      if (error instanceof NotKnownError) return DEFAULT_UBER;
      throw error;
    }
  }

  /** Owner only. */
  async updateUberOptions(input: UberOptionsInput): Promise<UberOptions> {
    const data = await this.run<{ updateUberOptions: UberOptions }>(
      `mutation SaveUber($input: UberOptionsInput!) { updateUberOptions(input: $input) { ${UBER_FIELDS} } }`,
      { input },
    );
    return data.updateUberOptions;
  }

  /** Owner only, on the Dan cloud. */
  async connectUber(keys: UberKeys): Promise<UberOptions> {
    const data = await this.run<{ connectUber: UberOptions }>(
      `mutation ConnectUber($keys: UberKeysInput!) { connectUber(keys: $keys) { ${UBER_FIELDS} } }`,
      { keys },
      SLOW_LIMIT_MS,
    );
    return data.connectUber;
  }

  /** Owner only, on the Dan cloud. */
  async disconnectUber(): Promise<UberOptions> {
    const data = await this.run<{ disconnectUber: UberOptions }>(`mutation DisconnectUber { disconnectUber { ${UBER_FIELDS} } }`);
    return data.disconnectUber;
  }

  /** A courier request or a change to a delivery: book, cancel the courier, collect, cancel the order, or who delivers. */
  async courierAction(action: CourierAction, id: string): Promise<Order> {
    const call = {
      book: "bookCourier(id: $id)",
      cancelCourier: "cancelCourier(id: $id)",
      toCollection: "changeToCollection(id: $id)",
      cancelOrder: "cancelOrder(id: $id)",
      byShop: "setDeliveryBy(id: $id, by: shop)",
      byUber: "setDeliveryBy(id: $id, by: uber_direct)",
    }[action];
    const data = await this.run<Record<string, Order>>(`mutation Courier($id: ID!) { result: ${call} { ${orderFields()} } }`, { id }, SLOW_LIMIT_MS);
    return data.result;
  }

  /** Bank transfers waiting for the shop to see the money arrive, then the late ones, which ended since the start of yesterday (DAN-272). A cloud from before gives those that wait. */
  async getAwaitingPayments(): Promise<AwaitingPayment[]> {
    const fields = "id reference customerName phone fulfilment table address totalPence createdAt expiresAt lines { number nameEn nameZh qty unitPricePence }";
    const ask = async (query: string) => (await this.run<{ awaitingPayments: AwaitingPayment[] }>(query)).awaitingPayments;
    try {
      return await ask(`query Awaiting { awaitingPayments(late: true) { ${fields} state endedAt } }`);
    } catch (error) {
      if (!(error instanceof NotKnownError)) throw error;
      return (await ask(`query Awaiting { awaitingPayments { ${fields} } }`)).map((entry) => ({ ...entry, state: "awaiting", endedAt: null }));
    }
  }

  async markBankTransferPaid(id: string): Promise<void> {
    await this.run("mutation Paid($id: ID!) { markBankTransferPaid(id: $id) { id } }", { id });
  }

  async rejectBankTransfer(id: string): Promise<void> {
    await this.run("mutation Reject($id: ID!) { rejectBankTransfer(id: $id) }", { id });
  }

  async createOrder(input: CreateOrderInput): Promise<Order> {
    const send = async (sent: CreateOrderInput) =>
      (await this.run<{ createOrder: Order }>(`mutation CreateOrder($input: CreateOrderInput!) { createOrder(input: $input) { ${orderFields()} } }`, { input: sent })).createOrder;
    // What an older cloud is asked instead, one from before each in turn. Only after a refusal that did nothing: an order whose answer
    // was lost or could not be read may be on the board, and is sent again only by the shop's own press, with the same key (DAN-257).
    const before: CreateOrderInput[] = [];
    // From before send keys (DAN-257).
    const keyless = { ...input };
    delete keyless.sendKey;
    if (input.sendKey !== undefined) before.push(keyless);
    // From before Paid only (DAN-91): it knows Paid as cash, and reads Paid all the same.
    if (input.pay === "paid") before.push({ ...keyless, pay: "cash" as unknown as CreateOrderInput["pay"] });
    // From before paying in person (DAN-75): it does not know `pay`, and the order carries no payment record.
    const payless = { ...keyless };
    delete payless.pay;
    if (input.pay !== undefined) before.push(payless);
    let sent = input;
    for (;;) {
      try {
        return await send(sent);
      } catch (error) {
        const next = error instanceof NotKnownError ? before.shift() : undefined;
        if (!next) throw error;
        sent = next;
      }
    }
  }

  /** Paid, with one tap (DAN-91). A cloud from before asks how: it is told cash, and reads Paid all the same. */
  async markOrderPaid(id: string): Promise<Order> {
    try {
      const data = await this.run<{ markOrderPaid: Order }>(`mutation MarkPaid($id: ID!) { markOrderPaid(id: $id) { ${orderFields()} } }`, { id });
      return data.markOrderPaid;
    } catch (error) {
      if (!(error instanceof NotKnownError)) throw error;
    }
    const data = await this.run<{ markOrderPaid: Order }>(`mutation MarkPaid($id: ID!) { markOrderPaid(id: $id, with: cash) { ${orderFields()} } }`, { id });
    return data.markOrderPaid;
  }

  async markOrderUnpaid(id: string): Promise<Order> {
    const data = await this.run<{ markOrderUnpaid: Order }>(`mutation MarkUnpaid($id: ID!) { markOrderUnpaid(id: $id) { ${orderFields()} } }`, { id });
    return data.markOrderUnpaid;
  }

  async updateOrder(id: string, patch: { status: OrderStatus }): Promise<Order> {
    const data = await this.run<{ updateOrder: Order }>(
      `mutation UpdateOrder($id: ID!, $status: OrderStatus!) { updateOrder(id: $id, status: $status) { ${orderFields()} } }`,
      { id, status: patch.status },
    );
    return data.updateOrder;
  }

  async getCustomers(query?: { phone?: string }): Promise<{ customers: Customer[] }> {
    return this.run<{ customers: Customer[] }>(
      `query Customers($phone: String) { customers(phone: $phone) { ${CUSTOMER} } }`,
      { phone: query?.phone ?? null },
    );
  }

  async createCustomer(input: { phone: string; name: string }): Promise<Customer> {
    const data = await this.run<{ createCustomer: Customer }>(
      `mutation CreateCustomer($phone: String!, $name: String!) { createCustomer(phone: $phone, name: $name) { ${CUSTOMER} } }`,
      input,
    );
    return data.createCustomer;
  }

  async addStamp(phone: string): Promise<Customer> {
    const data = await this.run<{ addStamp: Customer }>(
      `mutation AddStamp($phone: String!) { addStamp(phone: $phone) { ${CUSTOMER} } }`,
      { phone },
    );
    return data.addStamp;
  }

  async redeemReward(phone: string): Promise<Customer> {
    const data = await this.run<{ redeemReward: Customer }>(
      `mutation RedeemReward($phone: String!) { redeemReward(phone: $phone) { ${CUSTOMER} } }`,
      { phone },
    );
    return data.redeemReward;
  }

  /** Who runs the shop, as its owner said (DAN-312). Null until the owner has, and for a demo. */
  async getBusiness(): Promise<Business | null> {
    return (await this.run<{ business: Business | null }>(`query Business { business { ${BUSINESS} } }`)).business;
  }

  /** Owner only: all of it at once. The cloud checks what is typed, and says the field in the code of a refusal. */
  async saveBusiness(input: BusinessInput): Promise<Business> {
    return (await this.run<{ saveBusiness: Business }>(`mutation SaveBusiness($input: BusinessInput!) { saveBusiness(input: $input) { ${BUSINESS} } }`, { input })).saveBusiness;
  }

  /** The shop's colour and logo for its ordering site (DAN-92). A cloud from before: null. */
  async getBrand(): Promise<Brand | null> {
    try {
      return (await this.run<{ brand: Brand }>("query Brand { brand { colour logo } }")).brand;
    } catch (error) {
      if (error instanceof NotKnownError) return null;
      throw error;
    }
  }

  /**
   * The shop's plan (DAN-109), with what Dan's last change of it means for the
   * shop. An answer that cannot be read leaves the plan unknown: it is asked
   * for again, never taken for Dan Basic (DAN-211, text 47).
   */
  async getPlan(): Promise<ShopPlan> {
    const ask = async (notice: string) => readPlan((await this.run<{ plan: unknown }>(`query Plan { plan { ${PLAN}${notice} } }`)).plan);
    try {
      return await ask(PLAN_NOTICE);
    } catch (error) {
      // A cloud from before the notice still knows the plan.
      if (error instanceof NotKnownError) return ask("");
      throw error;
    }
  }

  /** The notice about a change of plan is closed, on every device (DAN-211, text 47). */
  async closePlanNotice(): Promise<ShopPlan> {
    const data = await this.run<{ closePlanNotice: unknown }>(`mutation ClosePlanNotice { closePlanNotice { ${PLAN}${PLAN_NOTICE} } }`);
    return readPlan(data.closePlanNotice);
  }

  /** Owner only. Null: back to Dan's vermilion. */
  async setBrandColour(colour: string | null): Promise<Brand> {
    const data = await this.run<{ setBrandColour: Brand }>("mutation SetBrandColour($colour: String) { setBrandColour(colour: $colour) { colour logo } }", { colour });
    return data.setBrandColour;
  }

  /** Owner only. */
  async removeBrandLogo(): Promise<Brand> {
    const data = await this.run<{ removeBrandLogo: Brand }>("mutation RemoveBrandLogo { removeBrandLogo { colour logo } }");
    return data.removeBrandLogo;
  }

  async getSales(range: SalesRange): Promise<SalesSummary> {
    const ask = (fields: string) => this.run<{ sales: SalesSummary }>(`query Sales($range: SalesRange!) { sales(range: $range) { ${fields} } }`, { range });
    const older = (error: unknown) => error instanceof NotKnownError;
    try {
      return (await ask(SALES_PAID)).sales;
    } catch (error) {
      if (!older(error)) throw error;
    }
    try {
      // A cloud from before Paid only (DAN-91): its two sums are paid in person.
      const { cashPence, cardMachinePence, ...rest } = (await this.run<{ sales: SalesSummary & { cashPence: number; cardMachinePence: number } }>(`query Sales($range: SalesRange!) { sales(range: $range) { ${SALES_CASH} } }`, { range })).sales;
      return { ...rest, paidInPersonPence: cashPence + cardMachinePence };
    } catch (error) {
      // A shop server from before paying in person (DAN-75): asked again without the sums.
      if (!older(error)) throw error;
      return (await ask(SALES)).sales;
    }
  }

  /** What last week had taken by this time, for today and for the week in one call (DAN-224). */
  async getLastWeek(): Promise<Record<SalesRange, SalesLastWeek | null>> {
    const { today, week } = await this.run<Record<SalesRange, { lastWeek: SalesLastWeek | null }>>(
      "query LastWeek { today: sales(range: today) { lastWeek { orderCount totalPence } } week: sales(range: week) { lastWeek { orderCount totalPence } } }",
    );
    return { today: today.lastWeek, week: week.lastWeek };
  }
}

/** Sends a picture to the cloud. It ends after 2 minutes without an answer, as `no_answer`: it may have been saved (DAN-211, text 49). */
async function upload<T>(url: string, token: string, picture: Blob, fetchImpl: typeof fetch): Promise<{ response: Response; body: (T & { code?: string; message?: string }) | null }> {
  const limit = limited(SLOW_LIMIT_MS);
  try {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": picture.type || "image/jpeg" },
        body: picture,
        credentials: "omit",
        signal: limit.signal,
      });
    } catch {
      throw limit.late() ? NO_ANSWER() : new DanError("unreachable", "The Dan cloud could not be reached. Check the internet connection.");
    }
    const body = (await response.json().catch(() => null)) as (T & { code?: string; message?: string }) | null;
    if (!body && limit.late()) throw NO_ANSWER();
    return { response, body };
  } finally {
    limit.done();
  }
}

/**
 * Sends the shop's logo to the Dan cloud (owner only, DAN-92), kept as an item
 * photo is. Answers its path, `images/<hash>`.
 */
export async function uploadLogo(base: string, token: string, logo: Blob, fetchImpl: typeof fetch = fetch): Promise<string> {
  const { response, body } = await upload<{ logo?: string }>(`${base}/logo`, token, logo, fetchImpl);
  if (!response.ok || !body?.logo) {
    throw refusal(new DanError(body?.code ?? "photo_failed", body?.message ?? "The logo was not saved. Try again."), token);
  }
  return body.logo;
}

export type CourierAction = "book" | "cancelCourier" | "toCollection" | "cancelOrder" | "byShop" | "byUber";

/** Sends an item photo to the Dan cloud, kept with the shop's menu (owner only). */
export async function uploadMenuPhoto(base: string, token: string, itemId: string, photo: Blob, fetchImpl: typeof fetch = fetch): Promise<string> {
  const { response, body } = await upload<{ photo?: string }>(`${base}/photos/${encodeURIComponent(itemId)}`, token, photo, fetchImpl);
  if (!response.ok || !body?.photo) {
    throw refusal(new DanError(body?.code ?? "photo_failed", body?.message ?? "The photo was not saved. Try again."), token);
  }
  return body.photo;
}
