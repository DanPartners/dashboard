import { allergensGroup, allergensOf, carried, groupsInput, normalizeGroups, type ConstraintGroup, type GroupDraft } from "./constraints";
import { normalizeAddons } from "./addons";
import { asDanError, DanError } from "./errors";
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
  LoginInput,
  LoginResult,
  MenuItem,
  MenuItemPatch,
  MenuPayload,
  NewMenuItem,
  Order,
  OrderStatus,
  Printer,
  PrinterInput,
  PrinterStatus,
  SalesRange,
  SalesSummary,
  SyncStatus,
  ServerPing,
  Shop,
  ShopPatch,
  StaffMember,
  Station,
} from "./types";
import { DAN_PRODUCT, DEFAULT_STATIONS } from "./types";
import { DEFAULT_SETUP, normalised, type BankDetails, type Opening, type OrderingSettings, type OrderingSetup } from "./ordering";
import { DEFAULT_BOARD, type Board, type BoardPreset } from "./board";
import { DEFAULT_TRIGGERS, TRIGGER_FIELDS, type Triggers } from "./triggers";
import { kitchenAndPass, VIEW_FIELDS, type View } from "./views";
import { HISTORY_PAGE, historyPage, type OrderHistoryFilter, type OrderPage } from "./history";
import { orderEditFields, type OrderEdit, type OrderEditInput } from "./order-edit";
import { normalizeWords, wordsForTemplate, type Words, type WordsInput } from "./words";
import type { ShopTemplate } from "./cloud";
import { DEFAULT_UBER, UBER_FIELDS, type UberKeys, type UberOptions, type UberOptionsInput } from "./uber";

/**
 * Talks to a Dan shop server over GraphQL. The wire contract is
 * `schema.graphql` in https://github.com/DanPartners/server; this file asks
 * for exactly the fields the types in ./types.ts declare.
 */

const PING_TIMEOUT_MS = 6000;

const SHOP = "id name nameZh address city phone";
const STAFF = "id name role";
const STAFF_MEMBER = "id name createdAt";
const ACTIVITY_ENTRY = "id at byId byName byRole action orderId orderNumber detail";
const CATEGORY = "id nameEn nameZh sort";
const STATION = "id nameEn nameZh";
const MENU_ITEM_BASE =
  "id number categoryId nameEn nameZh descriptionEn pricePence station allergens soldOut kind includes { number qty }";
const MENU_ITEM_PHOTO = `${MENU_ITEM_BASE} photo`;
/** With a dish's options (DAN-32). */
const MENU_ITEM_OPTIONS = `${MENU_ITEM_PHOTO} options { id nameEn nameZh kind choices { id nameEn nameZh pricePence allergens } }`;
/** With whether the dish is a draft. */
const MENU_ITEM = `${MENU_ITEM_OPTIONS} draft`;
/** With what the dish and each choice carry from the shop's groups of constraints (DAN-69). */
const MENU_ITEM_CONSTRAINTS = MENU_ITEM.replace("station allergens", "station allergens constraints").replace("pricePence allergens }", "pricePence allergens constraints }");
/** What a shop server may know of a dish, newest first: asked in turn until one is read. */
const MENU_ITEM_LEVELS = [MENU_ITEM_CONSTRAINTS, MENU_ITEM, MENU_ITEM_OPTIONS, MENU_ITEM_PHOTO, MENU_ITEM_BASE];
const CONSTRAINT_GROUP = "id nameEn nameZh entries { id nameEn nameZh } confirmEn confirmZh ask on locked";

/**
 * A shop server from before drafts does not say: every dish it has is for
 * sale. One from before constraints sends allergens only: they are what the
 * dish carries.
 */
function withDraft(item: MenuItem): MenuItem {
  return {
    ...item,
    draft: item.draft ?? false,
    constraints: carried(item),
    ...(item.options ? { options: item.options.map((group) => ({ ...group, choices: group.choices.map((choice) => ({ ...choice, constraints: carried(choice) })) })) } : {}),
  };
}

/** A dish as a shop server from before constraints takes it: its allergens, and nothing from other groups. */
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

/** A dish as it is sent now: each choice says what it carries in the one field, so an old list of allergens cannot bring one back. */
function withConstraints<T extends { options?: MenuItem["options"] }>(sent: T): T {
  if (!sent.options) return sent;
  return { ...sent, options: sent.options.map((group) => ({ ...group, choices: group.choices.map((choice) => (choice.constraints ? { ...choice, allergens: allergensOf(choice.constraints) } : choice)) })) };
}
const WORDS = "catalogEn catalogZh itemEn itemZh itemsEn itemsZh preparingEn preparingZh allergenCheck custom";
const ADDON_BEFORE_LEVELS = "id nameEn nameZh scope kind value auto required channels";
// What each is on, and which items or categories (DAN-86).
const ADDON = `${ADDON_BEFORE_LEVELS} level targets`;
const APPLIED_ADDON = "id nameEn nameZh kind value amountPence";
const PRINTER = "id name host port paper stations copies enabled";
/** A shop server from before payment per way (DAN-63): the shop-wide switches only. */
const ORDERING_BEFORE =
  "settings { till table collection delivery uberDirect payInPerson stripe bankTransfer deliveryFeePence deliveryMinimumPence } bank { accountName sortCode accountNumber referencePrefix } uberReady";
const WAY_PAY = "inPerson card bankTransfer";
const ORDERING = ORDERING_BEFORE.replace(
  "deliveryMinimumPence }",
  `deliveryMinimumPence payments { table { ${WAY_PAY} } collection { ${WAY_PAY} } delivery { ${WAY_PAY} } } }`,
);
/** What the server sent, with each way's payments always there. */
const withWays = (setup: OrderingSetup): OrderingSetup => ({ ...setup, settings: normalised(setup.settings) });
const OPENING = "open reason since";
/** The order fields a shop server from before delivery and bank transfer knows. */
const ORDER_HEAD = "id number createdAt source fulfilment status customerName phone address notes table totalPence payment { method status }";
const LINE_FIELDS = "itemId number nameEn nameZh qty unitPricePence station kind components { number nameEn nameZh qty station }";
const ORDER_FIELDS_BASE = `${ORDER_HEAD}
  lines { ${LINE_FIELDS} }`;
/** With the options chosen for each dish, and the add-ons on dishes and on the bill (DAN-32). */
const ORDER_FIELDS_PRICED = `${ORDER_HEAD}
  lines { ${LINE_FIELDS} options { groupId choiceId groupEn groupZh nameEn nameZh pricePence } addons { ${APPLIED_ADDON} } } addons { ${APPLIED_ADDON} }`;
const BOARD_COLUMN = "id nameEn nameZh role colour";
const COURIER = "courier { deliveryId status trackingUrl feePence pickupEta dropoffEta courierName problem } refund";
/**
 * What the shop server knows: 6 with who took it (DAN-44), 5 with options and add-ons (DAN-32), 4 with the owner's changes (DAN-31),
 * 3 with board columns (DAN-25), 2 with couriers (DAN-23), 1 with delivery fees, 0 before them. How an order was paid in person
 * (`paidWith`, DAN-75) is no longer asked: an order is Paid or Not paid yet (DAN-91).
 */
let orderLevel = 6;
/** The order fields the dashboard uses, for queries and the live channel alike. */
export function orderFields(): string {
  if (orderLevel >= 6) return `${ORDER_FIELDS_PRICED} deliveryFeePence deliveryBy ${COURIER} column columnAt columnRemap editCount paidPence takenBy { id name }`;
  if (orderLevel === 5) return `${ORDER_FIELDS_PRICED} deliveryFeePence deliveryBy ${COURIER} column columnAt columnRemap editCount paidPence`;
  if (orderLevel === 4) return `${ORDER_FIELDS_BASE} deliveryFeePence deliveryBy ${COURIER} column columnAt columnRemap editCount paidPence`;
  if (orderLevel === 3) return `${ORDER_FIELDS_BASE} deliveryFeePence deliveryBy ${COURIER} column columnAt columnRemap`;
  if (orderLevel === 2) return `${ORDER_FIELDS_BASE} deliveryFeePence deliveryBy ${COURIER}`;
  return orderLevel === 1 ? `${ORDER_FIELDS_BASE} deliveryFeePence deliveryBy` : ORDER_FIELDS_BASE;
}
const CUSTOMER = "id phone name stamps rewardsRedeemed createdAt";
const SALES =
  "range orderCount totalPence averagePence collectionCount deliveryCount eatInCount openCount topItems { number nameEn nameZh qty totalPence }";
/** With what was paid in person by cash and by card machine, and what is still to pay (DAN-75). */
const SALES_PAID = `${SALES} paidInPersonPence toPayPence`;
/** A cloud from before Paid only (DAN-91): paid in person was split into cash and card machine. */
const SALES_CASH = `${SALES} cashPence cardMachinePence toPayPence`;

type GraphQLError = { message?: string; extensions?: { code?: unknown } };
type GraphQLBody<T> = { data?: T | null; errors?: GraphQLError[] };

export function endpoint(baseUrl: string): string {
  return `${normalizeServerUrl(baseUrl)}/graphql`;
}

function errorFrom(error: GraphQLError | undefined, status: number): DanError {
  const code = typeof error?.extensions?.code === "string" ? error.extensions.code : undefined;
  if (code) return new DanError(code, error?.message || "The server could not do that.");
  if (status === 401) return new DanError("unauthorized", "Those details were not recognised.");
  return new DanError("bad_response", "The server answered in a way Dan could not read.");
}

/** Sends one GraphQL operation and returns its data, or throws a DanError with the server's code. */
export async function graphql<T>(
  baseUrl: string,
  query: string,
  variables: Record<string, unknown> = {},
  options: { token?: string | null; fetchImpl?: typeof fetch; signal?: AbortSignal } = {},
): Promise<T> {
  let response: Response;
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
      signal: options.signal,
    });
  } catch (error) {
    throw asDanError(error);
  }
  let body: GraphQLBody<T> | null = null;
  try {
    const text = await response.text();
    body = text ? (JSON.parse(text) as GraphQLBody<T>) : null;
  } catch {
    body = null;
  }
  if (body?.errors?.length) throw errorFrom(body.errors[0], response.status);
  if (!response.ok || !body || body.data == null) throw errorFrom(undefined, response.status);
  return body.data;
}

export async function pingServer(input: string, fetchImpl: typeof fetch = fetch, token?: string | null): Promise<ServerPing> {
  const base = normalizeServerUrl(input);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
  try {
    const ask = (extra: string) =>
      graphql<{ ping: ServerPing }>(
        base,
        `query Ping { ping { ok product version shop { ${SHOP} } auth { password pin }${extra} } }`,
        {},
        { fetchImpl, signal: controller.signal, token },
      );
    // A shop server from before DAN-43 does not know `cloudAddressName`, and
    // one from before DAN-34 not `cloudUrl`: asked again without them.
    const data = await ask(" cloudUrl cloudAddressName")
      .catch((error: unknown) => {
        if (error instanceof DanError && error.code === "bad_response") return ask(" cloudUrl");
        throw error;
      })
      .catch((error: unknown) => {
        if (error instanceof DanError && error.code === "bad_response") return ask("");
        throw error;
      });
    const ping = data.ping;
    if (!ping || ping.ok !== true || ping.product !== DAN_PRODUCT || !ping.shop?.name) {
      throw new DanError("not_dan", "That address answered, but it is not a Dan server.");
    }
    return ping;
  } catch (error) {
    if (error instanceof DanError) {
      // A Dan server that is not set up yet says so. Anything else that answered is not Dan.
      if (["unreachable", "timeout", "not_set_up", "not_dan"].includes(error.code)) throw error;
      throw new DanError("not_dan", "That address answered, but it is not a Dan server.");
    }
    throw asDanError(error);
  } finally {
    clearTimeout(timer);
  }
}

/** Is the Dan cloud there? Its one address answers `/healthz` as the Dan cloud (DAN-43). */
export async function checkCloud(base: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
  try {
    const response = await fetchImpl(`${normalizeServerUrl(base)}/healthz`, { cache: "no-store", signal: controller.signal });
    const body = (await response.json().catch(() => null)) as { product?: string } | null;
    return response.ok && body?.product === "dan-cloud";
  } catch {
    return false;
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

  private run<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    return graphql<T>(this.baseUrl, query, variables, { token: this.token, fetchImpl: this.fetchImpl });
  }

  ping() {
    return pingServer(this.baseUrl, this.fetchImpl, this.token);
  }

  async login(input: LoginInput): Promise<LoginResult> {
    const variables = input.pin ? { input: { name: input.name, pin: input.pin } } : { input: { email: input.email, password: input.password } };
    const data = await this.run<{ login: LoginResult }>(
      `mutation Login($input: LoginInput!) { login(input: $input) { token staff { ${STAFF} } shop { ${SHOP} } } }`,
      variables,
    );
    return data.login;
  }

  async logout(): Promise<void> {
    await this.run<{ logout: boolean }>("mutation Logout { logout }");
  }

  /**
   * Runs a query that asks for dish photos. A shop server from before them
   * does not know the field and says so without a code (a query it cannot
   * read), so the query is asked once more without it.
   */
  private async withPhotos<T>(query: (fields: string) => string, variables: Record<string, unknown> = {}, from = 0): Promise<T> {
    for (const fields of MENU_ITEM_LEVELS.slice(from, -1)) {
      try {
        return await this.run<T>(query(fields), variables);
      } catch (error) {
        if (!(error instanceof DanError && error.code === "bad_response")) throw error;
      }
    }
    return this.run<T>(query(MENU_ITEM_BASE), variables);
  }

  async getMenu(): Promise<MenuPayload> {
    const data = await this.withPhotos<{ catalog: MenuPayload }>(
      (fields) => `query Catalog { catalog { categories { id nameEn nameZh sort } items { ${fields} } } }`,
    );
    return { ...data.catalog, items: data.catalog.items.map(withDraft) };
  }

  // ------------------------------------------------------------ printers (the shop server's)

  async getPrinters(): Promise<Printer[]> {
    const data = await this.run<{ printers: Printer[] }>(`query Printers { printers { ${PRINTER} } }`);
    return data.printers;
  }

  /** How each printer is doing. A shop server from before printing has none. */
  async getPrintStatus(): Promise<PrinterStatus[]> {
    const data = await this.run<{ printStatus: PrinterStatus[] }>(
      "query PrintStatus { printStatus { printerId name waiting failed failing lastError } }",
    );
    return data.printStatus;
  }

  /** Owner only. */
  async savePrinter(input: PrinterInput): Promise<Printer> {
    const data = await this.run<{ savePrinter: Printer }>(
      `mutation SavePrinter($input: PrinterInput!) { savePrinter(input: $input) { ${PRINTER} } }`,
      { input },
    );
    return data.savePrinter;
  }

  /** Owner only. */
  async removePrinter(id: string): Promise<void> {
    await this.run("mutation RemovePrinter($id: ID!) { removePrinter(id: $id) }", { id });
  }

  async testPrint(printerId: string): Promise<void> {
    await this.run("mutation TestPrint($id: ID!) { testPrint(printerId: $id) }", { id: printerId });
  }

  /** Prints an order again on every printer that takes it. Says how many. */
  async reprintOrder(orderId: string): Promise<number> {
    const data = await this.run<{ reprintOrder: number }>("mutation Reprint($id: ID!) { reprintOrder(orderId: $id) }", { id: orderId });
    return data.reprintOrder;
  }

  async retryPrinting(): Promise<void> {
    await this.run("mutation { retryPrinting }");
  }

  async dismissPrintFailures(): Promise<void> {
    await this.run("mutation { dismissPrintFailures }");
  }

  /** Owner only. Takes a dish's photo off (any server). */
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
      return withDraft((await create(MENU_ITEM_CONSTRAINTS, withConstraints(input))).createItem);
    } catch (error) {
      if (!(error instanceof DanError && error.code === "bad_response")) throw error;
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

  /** The owner's views. A server from before views has the kitchen and the pass. */
  async getViews(board: Board = DEFAULT_BOARD): Promise<View[]> {
    try {
      const data = await this.run<{ views: View[] }>(`query Views { views { ${VIEW_FIELDS} } }`);
      return data.views;
    } catch (error) {
      if (error instanceof DanError && error.code === "bad_response") return kitchenAndPass(board);
      throw error;
    }
  }

  /** Owner only. */
  async updateViews(views: View[]): Promise<View[]> {
    const data = await this.run<{ updateViews: View[] }>(
      `mutation UpdateViews($views: [ViewInput!]!) { updateViews(views: $views) { ${VIEW_FIELDS} } }`,
      { views: views.map(({ id, nameEn, nameZh, look, columns }) => ({ id, nameEn, nameZh, look, columns })) },
    );
    return data.updateViews;
  }

  /** Owner only. */
  async resetViews(): Promise<View[]> {
    const data = await this.run<{ resetViews: View[] }>(`mutation ResetViews { resetViews { ${VIEW_FIELDS} } }`);
    return data.resetViews;
  }

  /** The shop's stations. A server from before stations could be named has the four fixed ones. */
  async getStations(): Promise<Station[]> {
    try {
      const data = await this.run<{ stations: Station[] }>(`query Stations { stations { ${STATION} } }`);
      return data.stations;
    } catch (error) {
      if (error instanceof DanError && error.code === "bad_response") return DEFAULT_STATIONS;
      throw error;
    }
  }

  /** Owner only. */
  async updateStations(stations: Station[]): Promise<Station[]> {
    const data = await this.run<{ updateStations: Station[] }>(
      `mutation UpdateStations($stations: [StationInput!]!) { updateStations(stations: $stations) { ${STATION} } }`,
      { stations: stations.map(({ id, nameEn, nameZh }) => ({ id, nameEn, nameZh })) },
    );
    return data.updateStations;
  }

  /**
   * The words the shop shows (DAN-56). A shop server from before them does
   * not know the field and says so without a code, so its business type's own
   * words are used: the restaurant's for a `restaurant`, the online shop's for an
   * `online_shop`, and the restaurant's when the server cannot say which it is.
   */
  async getWords(): Promise<Words> {
    try {
      const data = await this.run<{ words: Words }>(`query Words { words { ${WORDS} } }`);
      return normalizeWords(data.words);
    } catch (error) {
      if (!(error instanceof DanError && error.code === "bad_response")) throw error;
      return wordsForTemplate(await this.shopTemplate());
    }
  }

  /** The business type, where the server knows it; null when it does not say. */
  private async shopTemplate(): Promise<ShopTemplate | null> {
    try {
      return (await this.run<{ shopTemplate: ShopTemplate }>("query ShopTemplate { shopTemplate }")).shopTemplate;
    } catch (error) {
      if (error instanceof DanError && error.code === "bad_response") return null;
      throw error;
    }
  }

  /** Owner only. A word left out is unchanged; an empty one goes back to the business type's. */
  async updateWords(input: WordsInput): Promise<Words> {
    const data = await this.run<{ updateWords: Words }>(
      `mutation UpdateWords($i: WordsInput!) { updateWords(input: $i) { ${WORDS} } }`,
      { i: input },
    );
    return normalizeWords(data.updateWords);
  }

  /** Owner only. Back to the business type's words and allergen check. */
  async resetWords(): Promise<Words> {
    const data = await this.run<{ resetWords: Words }>(`mutation ResetWords { resetWords { ${WORDS} } }`);
    return normalizeWords(data.resetWords);
  }

  /** The shop's add-ons. A server from before add-ons has none. */
  /**
   * The shop's groups of constraints (DAN-69). A shop server from before them
   * does not know the field: it has the allergens alone, asked when its
   * allergen check is on.
   */
  async getConstraintGroups(): Promise<ConstraintGroup[]> {
    try {
      const data = await this.run<{ constraintGroups: ConstraintGroup[] }>(`query ConstraintGroups { constraintGroups { ${CONSTRAINT_GROUP} } }`);
      return normalizeGroups(data.constraintGroups, true);
    } catch (error) {
      if (!(error instanceof DanError && error.code === "bad_response")) throw error;
      return [allergensGroup((await this.getWords()).allergenCheck)];
    }
  }

  async saveConstraintGroups(groups: GroupDraft[]): Promise<ConstraintGroup[]> {
    const data = await this.run<{ saveConstraintGroups: ConstraintGroup[] }>(
      `mutation SaveConstraintGroups($groups: [ConstraintGroupInput!]!) { saveConstraintGroups(groups: $groups) { ${CONSTRAINT_GROUP} } }`,
      { groups: groupsInput(groups) },
    );
    return normalizeGroups(data.saveConstraintGroups, true);
  }

  async getAddons(): Promise<Addon[]> {
    try {
      const data = await this.run<{ addons: Addon[] }>(`query Addons { addons { ${ADDON} } }`);
      return data.addons;
    } catch (error) {
      if (!(error instanceof DanError && error.code === "bad_response")) throw error;
    }
    // A shop server from before levels: an add-on on items is on every one of them.
    try {
      const data = await this.run<{ addons: Addon[] }>(`query Addons { addons { ${ADDON_BEFORE_LEVELS} } }`);
      return normalizeAddons(data.addons);
    } catch (error) {
      if (error instanceof DanError && error.code === "bad_response") return [];
      throw error;
    }
  }

  /** Owner only. */
  async updateAddons(addons: Addon[]): Promise<Addon[]> {
    try {
      const data = await this.run<{ updateAddons: Addon[] }>(`mutation UpdateAddons($addons: [AddonInput!]!) { updateAddons(addons: $addons) { ${ADDON} } }`, {
        addons: addons.map(({ id, nameEn, nameZh, scope, level, targets, kind, value, auto, required, channels }) => ({ id, nameEn, nameZh, scope, level, targets, kind, value, auto, required, channels })),
      });
      return data.updateAddons;
    } catch (error) {
      if (!(error instanceof DanError && error.code === "bad_response")) throw error;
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

  async getStaff(): Promise<StaffMember[]> {
    return (await this.run<{ staff: StaffMember[] }>(`query Staff { staff { ${STAFF_MEMBER} } }`)).staff;
  }

  async addStaff(name: string, pin: string): Promise<StaffMember> {
    return (await this.run<{ addStaff: StaffMember }>(`mutation AddStaff($name: String!, $pin: String!) { addStaff(name: $name, pin: $pin) { ${STAFF_MEMBER} } }`, { name, pin })).addStaff;
  }

  async renameStaff(id: string, name: string): Promise<StaffMember> {
    return (await this.run<{ renameStaff: StaffMember }>(`mutation RenameStaff($id: String!, $name: String!) { renameStaff(id: $id, name: $name) { ${STAFF_MEMBER} } }`, { id, name })).renameStaff;
  }

  async setStaffPin(id: string, pin: string): Promise<StaffMember> {
    return (await this.run<{ setStaffPin: StaffMember }>(`mutation SetStaffPin($id: String!, $pin: String!) { setStaffPin(id: $id, pin: $pin) { ${STAFF_MEMBER} } }`, { id, pin })).setStaffPin;
  }

  async removeStaff(id: string): Promise<void> {
    await this.run<{ removeStaff: boolean }>(`mutation RemoveStaff($id: String!) { removeStaff(id: $id) }`, { id });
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
    try {
      return withDraft((await this.run<{ updateItem: MenuItem }>(update(MENU_ITEM_CONSTRAINTS), { id, patch: withConstraints(patch) })).updateItem);
    } catch (error) {
      if (!(error instanceof DanError && error.code === "bad_response")) throw error;
    }
    // A query the server cannot read is refused before it runs: asking again saves once.
    // A shop server from before constraints takes the allergens alone.
    const data = await this.withPhotos<{ updateItem: MenuItem }>(update, { id, patch: beforeConstraints(patch) }, 1);
    return withDraft(data.updateItem);
  }

  async getOrders(): Promise<{ orders: Order[] }> {
    try {
      return await this.run<{ orders: Order[] }>(`query Orders { orders { ${orderFields()} } }`);
    } catch (error) {
      // A shop server from before couriers (or delivery fees): ask for less from now on.
      if (orderLevel > 0 && error instanceof DanError && error.code === "bad_response") {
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
    const data = await this.run<{ editOrder: Order }>(`mutation EditOrder($id: ID!, $input: OrderEditInput!) { editOrder(id: $id, input: $input) { ${orderFields()} } }`, { id, input });
    return data.editOrder;
  }

  /** Owner only. */
  async moveOrderTo(id: string, column: string): Promise<Order> {
    const data = await this.run<{ moveOrderTo: Order }>(`mutation MoveOrderTo($id: ID!, $column: ID!) { moveOrderTo(id: $id, column: $column) { ${orderFields()} } }`, { id, column });
    return data.moveOrderTo;
  }

  /** Owner only. Final. */
  cancelOrder(id: string): Promise<Order> {
    return this.courierAction("cancelOrder", id);
  }

  /** Owner only. */
  async getOrderEdits(orderId: string): Promise<OrderEdit[]> {
    const ask = (detail: boolean) => this.run<{ orderEdits: OrderEdit[] }>(`query OrderEdits($id: ID!) { orderEdits(orderId: $id) { ${orderEditFields(detail)} } }`, { id: orderId });
    try {
      return (await ask(true)).orderEdits;
    } catch (error) {
      // A shop server from before dish options keeps the record without each line's detail.
      if (error instanceof DanError && error.code === "bad_response") return (await ask(false)).orderEdits;
      throw error;
    }
  }

  /**
   * The order list. A shop server from before the list answers `bad_response`:
   * then the list is made from the orders the board has (`fallback`).
   */
  async getOrderHistory(filter: OrderHistoryFilter = {}, before?: string | null, limit: number = HISTORY_PAGE, fallback?: Order[]): Promise<OrderPage> {
    try {
      const data = await this.run<{ orderHistory: OrderPage }>(
        `query OrderHistory($filter: OrderHistoryFilter, $before: String, $limit: Int) { orderHistory(filter: $filter, before: $before, limit: $limit) { orders { ${orderFields()} } next } }`,
        { filter: { search: filter.search ?? null, day: filter.day || null, status: filter.status?.length ? filter.status : null }, before: before ?? null, limit },
      );
      return data.orderHistory;
    } catch (error) {
      if (fallback && error instanceof DanError && error.code === "bad_response") return historyPage(fallback, filter, before, limit);
      throw error;
    }
  }

  /** How the shop takes orders and payment. A shop server from before them: v0.1's defaults. */
  async getOrderingSettings(): Promise<OrderingSetup> {
    // With whether the shop is open (DAN-88), asked in the same request.
    try {
      const data = await this.run<{ orderingSettings: OrderingSetup; opening: Opening }>(`query Ordering { orderingSettings { ${ORDERING} } opening { ${OPENING} } }`);
      return { ...withWays(data.orderingSettings), opening: data.opening };
    } catch (error) {
      if (!(error instanceof DanError && error.code === "bad_response")) throw error;
    }
    try {
      const data = await this.run<{ orderingSettings: OrderingSetup }>(`query Ordering { orderingSettings { ${ORDERING} } }`);
      return withWays(data.orderingSettings);
    } catch (error) {
      if (!(error instanceof DanError && error.code === "bad_response")) throw error;
    }
    // A shop server from before payment per way: every way takes what its switches say.
    try {
      const data = await this.run<{ orderingSettings: OrderingSetup }>(`query Ordering { orderingSettings { ${ORDERING_BEFORE} } }`);
      return withWays(data.orderingSettings);
    } catch (error) {
      if (error instanceof DanError && error.code === "bad_response") return DEFAULT_SETUP;
      throw error;
    }
  }

  /** Owner only. Opens or closes the shop (DAN-88). */
  async setOpen(open: boolean): Promise<Opening> {
    const data = await this.run<{ setOpen: Opening }>(`mutation SetOpen($open: Boolean!) { setOpen(open: $open) { ${OPENING} } }`, { open });
    return data.setOpen;
  }

  /** Owner only. `bank` replaces the bank details (all empty clears them); left out, they stay. */
  async updateOrderingSettings(settings: OrderingSettings, bank?: BankDetails | null): Promise<OrderingSetup> {
    const save = (fields: string, sent: OrderingSettings) =>
      this.run<{ updateOrderingSettings: OrderingSetup }>(
        `mutation SaveOrdering($settings: OrderingSettingsInput!, $bank: BankDetailsInput) { updateOrderingSettings(settings: $settings, bank: $bank) { ${fields} } }`,
        { settings: sent, bank: bank ?? null },
      );
    try {
      return withWays((await save(ORDERING, settings)).updateOrderingSettings);
    } catch (error) {
      if (!(error instanceof DanError && error.code === "bad_response")) throw error;
    }
    // A shop server from before payment per way takes the shop-wide switches only.
    const before = { ...settings };
    delete before.payments;
    return withWays((await save(ORDERING_BEFORE, before)).updateOrderingSettings);
  }

  /** The ticket sounds. A shop server from before them: the kitchen 叮. */
  async getTriggers(): Promise<Triggers> {
    try {
      const data = await this.run<{ triggers: Triggers }>(`query Triggers { triggers { triggers { ${TRIGGER_FIELDS} } } }`);
      return data.triggers;
    } catch (error) {
      if (error instanceof DanError && error.code === "bad_response") return DEFAULT_TRIGGERS;
      throw error;
    }
  }

  /** Owner only. */
  async updateTriggers(triggers: Triggers): Promise<Triggers> {
    const data = await this.run<{ updateTriggers: Triggers }>(
      `mutation SaveTriggers($triggers: [TriggerInput!]!) { updateTriggers(triggers: $triggers) { triggers { ${TRIGGER_FIELDS} } } }`,
      { triggers: triggers.triggers },
    );
    return data.updateTriggers;
  }

  /** Owner only: back to the kitchen 叮. */
  async resetTriggers(): Promise<Triggers> {
    const data = await this.run<{ resetTriggers: Triggers }>(`mutation ResetTriggers { resetTriggers { triggers { ${TRIGGER_FIELDS} } } }`);
    return data.resetTriggers;
  }

  /**
   * The shop's board: its column preset and the preset's columns (DAN-90).
   * A cloud from before presets: the columns alone; from before columns: the defaults.
   */
  async getBoard(): Promise<Board> {
    try {
      const data = await this.run<{ board: Board }>(`query Board { board { preset columns { ${BOARD_COLUMN} } } }`);
      return data.board;
    } catch (error) {
      if (!(error instanceof DanError && error.code === "bad_response")) throw error;
    }
    try {
      const data = await this.run<{ board: Board }>(`query Board { board { columns { ${BOARD_COLUMN} } } }`);
      return data.board;
    } catch (error) {
      if (error instanceof DanError && error.code === "bad_response") return DEFAULT_BOARD;
      throw error;
    }
  }

  /** Owner only. Picks the board's column preset; tickets in the second column move to the new one's (DAN-90). */
  async setBoardPreset(preset: BoardPreset): Promise<Board> {
    const data = await this.run<{ setBoardPreset: Board }>(`mutation SetBoardPreset($preset: BoardPreset!) { setBoardPreset(preset: $preset) { preset columns { ${BOARD_COLUMN} } } }`, { preset });
    return data.setBoardPreset;
  }

  /** Moves a ticket to the next column. A shop server from before columns: by status. */
  async moveOrder(id: string, column: string, status: OrderStatus): Promise<Order> {
    try {
      const data = await this.run<{ moveOrder: Order }>(
        `mutation MoveOrder($id: ID!, $column: ID!) { moveOrder(id: $id, column: $column) { ${orderFields()} } }`,
        { id, column },
      );
      return data.moveOrder;
    } catch (error) {
      if (error instanceof DanError && error.code === "bad_response") return this.updateOrder(id, { status });
      throw error;
    }
  }

  /** The shop's Uber Direct options. A shop server from before them: not connected. */
  async getUberOptions(): Promise<UberOptions> {
    try {
      const data = await this.run<{ uberOptions: UberOptions }>(`query Uber { uberOptions { ${UBER_FIELDS} } }`);
      return data.uberOptions;
    } catch (error) {
      if (error instanceof DanError && error.code === "bad_response") return DEFAULT_UBER;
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
    const data = await this.run<Record<string, Order>>(`mutation Courier($id: ID!) { result: ${call} { ${orderFields()} } }`, { id });
    return data.result;
  }

  /** Bank transfers waiting for staff (on the Dan cloud, where customers' orders are taken). */
  async getAwaitingPayments(): Promise<AwaitingPayment[]> {
    const data = await this.run<{ awaitingPayments: AwaitingPayment[] }>(
      "query Awaiting { awaitingPayments { id reference customerName phone fulfilment table address totalPence createdAt expiresAt lines { number nameEn nameZh qty unitPricePence } } }",
    );
    return data.awaitingPayments;
  }

  async markBankTransferPaid(id: string): Promise<void> {
    await this.run("mutation Paid($id: ID!) { markBankTransferPaid(id: $id) { id } }", { id });
  }

  async rejectBankTransfer(id: string): Promise<void> {
    await this.run("mutation Reject($id: ID!) { rejectBankTransfer(id: $id) }", { id });
  }

  async createOrder(input: CreateOrderInput): Promise<Order> {
    const send = (sent: CreateOrderInput) =>
      this.run<{ createOrder: Order }>(`mutation CreateOrder($input: CreateOrderInput!) { createOrder(input: $input) { ${orderFields()} } }`, { input: sent });
    const older = (error: unknown) => error instanceof DanError && error.code === "bad_response";
    try {
      return (await send(input)).createOrder;
    } catch (error) {
      if (input.pay === undefined || !older(error)) throw error;
    }
    if (input.pay === "paid") {
      // A cloud from before Paid only (DAN-91) knows Paid as cash; it reads Paid all the same.
      try {
        return (await send({ ...input, pay: "cash" as unknown as CreateOrderInput["pay"] })).createOrder;
      } catch (error) {
        if (!older(error)) throw error;
      }
    }
    // A shop server from before paying in person (DAN-75) does not know `pay`: sent again without it, and the order carries no payment record.
    const before = { ...input };
    delete before.pay;
    return (await send(before)).createOrder;
  }

  /** Paid, with one tap (DAN-91). A cloud from before asks how: it is told cash, and reads Paid all the same. */
  async markOrderPaid(id: string): Promise<Order> {
    try {
      const data = await this.run<{ markOrderPaid: Order }>(`mutation MarkPaid($id: ID!) { markOrderPaid(id: $id) { ${orderFields()} } }`, { id });
      return data.markOrderPaid;
    } catch (error) {
      if (!(error instanceof DanError && error.code === "bad_response")) throw error;
    }
    const data = await this.run<{ markOrderPaid: Order }>(`mutation MarkPaid($id: ID!) { markOrderPaid(id: $id, with: cash) { ${orderFields()} } }`, { id });
    return data.markOrderPaid;
  }

  async markOrderUnpaid(id: string): Promise<Order> {
    const data = await this.run<{ markOrderUnpaid: Order }>(`mutation MarkUnpaid($id: ID!) { markOrderUnpaid(id: $id) { ${orderFields()} } }`, { id });
    return data.markOrderUnpaid;
  }

  /** The bills still open. A shop server from before paying in person (DAN-75) has none to list. */
  async getOrdersToPay(): Promise<Order[]> {
    try {
      return (await this.run<{ ordersToPay: Order[] }>(`query OrdersToPay { ordersToPay { ${orderFields()} } }`)).ordersToPay;
    } catch (error) {
      if (error instanceof DanError && error.code === "bad_response") return [];
      throw error;
    }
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

  /** Any signed-in staff. For the status corner; not part of DanClient. */
  async getSyncStatus(): Promise<SyncStatus> {
    // The versions are new with DAN-49 and `connected` with DAN-34: an older shop server is asked without them.
    const ask = (fields: string) => this.run<{ syncStatus: SyncStatus }>(`query SyncStatus { syncStatus { ${fields} } }`);
    const older = (error: unknown) => error instanceof DanError && error.code === "bad_response";
    const data = await ask("mode pending lastSyncedAt connected version latestVersion updateAvailable updateRequired").catch((error: unknown) => {
      if (!older(error)) throw error;
      return ask("mode pending lastSyncedAt connected").catch((again: unknown) => {
        if (older(again)) return ask("mode pending lastSyncedAt");
        throw again;
      });
    });
    return data.syncStatus;
  }

  /** The shop's colour and logo for its ordering site (DAN-92). A cloud from before: null. */
  async getBrand(): Promise<Brand | null> {
    try {
      return (await this.run<{ brand: Brand }>("query Brand { brand { colour logo } }")).brand;
    } catch (error) {
      if (error instanceof DanError && error.code === "bad_response") return null;
      throw error;
    }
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
    const older = (error: unknown) => error instanceof DanError && error.code === "bad_response";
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
}

/**
 * Sends the shop's logo to the Dan cloud (owner only, DAN-92), kept as a dish
 * photo is. Answers its path, `images/<hash>`.
 */
export async function uploadLogo(base: string, token: string, logo: Blob, fetchImpl: typeof fetch = fetch): Promise<string> {
  let response: Response;
  try {
    response = await fetchImpl(`${base}/logo`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": logo.type || "image/jpeg" },
      body: logo,
      credentials: "omit",
    });
  } catch {
    throw new DanError("unreachable", "The Dan cloud could not be reached. Check the internet connection.");
  }
  const body = (await response.json().catch(() => null)) as { logo?: string; code?: string; message?: string } | null;
  if (!response.ok || !body?.logo) {
    throw new DanError(body?.code ?? "photo_failed", body?.message ?? "The logo was not saved. Try again.");
  }
  return body.logo;
}

/**
 * Sends a dish photo to the shop's staff API on the Dan cloud (owner only).
 * Photos are added only there: a shop's own server answers photos_cloud_only.
 */
export type CourierAction = "book" | "cancelCourier" | "toCollection" | "cancelOrder" | "byShop" | "byUber";

export async function uploadMenuPhoto(base: string, token: string, itemId: string, photo: Blob, fetchImpl: typeof fetch = fetch): Promise<string> {
  let response: Response;
  try {
    response = await fetchImpl(`${base}/photos/${encodeURIComponent(itemId)}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": photo.type || "image/jpeg" },
      body: photo,
      credentials: "omit",
    });
  } catch {
    throw new DanError("unreachable", "The Dan cloud could not be reached. Check the internet connection.");
  }
  const body = (await response.json().catch(() => null)) as { photo?: string; code?: string; message?: string } | null;
  if (!response.ok || !body?.photo) {
    throw new DanError(body?.code ?? "photo_failed", body?.message ?? "The photo was not saved. Try again.");
  }
  return body.photo;
}
