import { isPaidInPerson, openBills, staffPayment, type PaidWith } from "./paying";
import { ALLERGENS_GROUP, allergensGroup, allergensOf, carried, checkGroups, known, normalizeGroups, type ConstraintGroup, type GroupDraft } from "./constraints";
import { applyEdit, cancelPlan, courierBooked, type Applied, type OrderEdit, type OrderEditInput } from "./order-edit";
import { historyPage, type OrderHistoryFilter, type OrderPage } from "./history";
import { checkPlaces, checkTriggers, DEFAULT_TRIGGERS, normalizeTriggers, onlyOn, type Triggers } from "./triggers";
import { checkViews, followBoard, normalizeViews, restaurantViews, type View } from "./views";
import { checkBoard, columnOf, DEFAULT_BOARD, nextAfter, normalizeBoard, planMoves, roleOf, startFor, statusAfter, statusOf, summarise, type Board, type BoardPreview, type PlannedMove } from "./board";
import { bankIsEmpty, checkedBank, checkOrdering, normalizeSetup, type BankDetails, type Opening, type OrderingSettings, type OrderingSetup } from "./ordering";
import { checkAddons, checkOptions, checkTargets, normalizeAddons, pruneAddons } from "./addons";
import { DanError } from "./errors";
import { phoneDigits } from "./format";
import { price } from "./pricing";
import { summarizeSales } from "./sales";
import {
  API_VERSION,
  createSeedState,
  DEMO_EMAIL,
  DEMO_PASSWORD,
  type DemoMember,
  type DemoState,
  demoTeam,
  STAMP_GOAL,
} from "./seed";
import type {
  ActivityEntry,
  ActivityPage,
  ActivityQuery,
  Addon,
  Category,
  CategoryNames,
  CreateOrderInput,
  Customer,
  DanClient,
  LoginInput,
  LoginResult,
  MenuItem,
  MenuItemPatch,
  NewMenuItem,
  Order,
  OrderStatus,
  SalesRange,
  ServerPing,
  Shop,
  ShopPatch,
  StaffMember,
  Station,
} from "./types";
import { ALLERGENS, DEFAULT_STATIONS, FULFILMENTS, ORDER_SOURCES, ORDER_STATUSES } from "./types";
import { checkRemovals, checkStations, normalizeStations } from "./stations";
import { MAX_WORD, normalizeWords, RESTAURANT_WORDS, WORD_FIELDS, type Words, type WordsInput } from "./words";
import { normalizeTheme, type ThemeChoice } from "./theme";

const NEXT_STATUS: Record<OrderStatus, OrderStatus | null> = {
  new: "preparing",
  preparing: "ready",
  ready: "completed",
  completed: null,
  cancelled: null,
};

function clone<T>(value: T): T {
  return structuredClone(value);
}

/** One name for both languages when only one was given. */
function bothNames(nameEn: string, nameZh: string): [string, string] {
  const en = nameEn.trim();
  const zh = nameZh.trim();
  if (en && !zh) return [en, en];
  if (zh && !en) return [zh, zh];
  return [en, zh];
}

export class MockDanServer implements DanClient {
  private state: DemoState;
  private readonly now: () => Date;

  constructor(options?: { state?: DemoState; now?: () => Date }) {
    this.now = options?.now ?? (() => new Date());
    this.state = options?.state ? clone(options.state) : createSeedState(this.now());
  }

  getState(): DemoState {
    return clone(this.state);
  }

  demoSession(): LoginResult {
    return {
      token: "dan-demo-token",
      staff: clone(this.state.staff),
      shop: clone(this.state.shop),
    };
  }

  ping(): Promise<ServerPing> {
    return Promise.resolve({
      ok: true,
      product: "dan",
      version: API_VERSION,
      shop: clone(this.state.shop),
      auth: { password: true, pin: true },
    });
  }

  login(input: LoginInput): Promise<LoginResult> {
    // A staff member's name (any capitals) and their PIN (DAN-44).
    const pinOk =
      "pin" in input &&
      this.team().some((member) => member.name.toLowerCase() === input.name?.trim().toLowerCase() && member.pin === input.pin);
    const passwordOk =
      "email" in input &&
      input.email?.trim().toLowerCase() === DEMO_EMAIL &&
      input.password === DEMO_PASSWORD;
    if (!pinOk && !passwordOk) {
      return Promise.reject(new DanError("unauthorized", "Those details were not recognised."));
    }
    return Promise.resolve(this.demoSession());
  }

  logout(): Promise<void> {
    return Promise.resolve();
  }

  getMenu() {
    return Promise.resolve({
      categories: clone(this.state.categories),
      items: clone(this.state.items),
    });
  }

  updateMenuItem(id: string, patch: MenuItemPatch): Promise<MenuItem> {
    const index = this.state.items.findIndex((item) => item.id === id);
    if (index < 0) return Promise.reject(new DanError("not_found", "That dish is not on the menu."));
    const current = this.state.items[index];
    const next: MenuItem = { ...current, ...patch, id: current.id, includes: current.includes, kind: current.kind };
    // A dish with one name for both languages keeps one name when it is renamed.
    next.nameEn = next.nameEn.trim();
    next.nameZh = next.nameZh.trim();
    const mirrored = current.nameEn === current.nameZh;
    if (!next.nameZh || (mirrored && next.nameEn !== current.nameEn && next.nameZh === current.nameZh)) next.nameZh = next.nameEn;
    if (!next.nameEn) next.nameEn = next.nameZh;

    if (!Number.isInteger(next.number) || next.number < 1 || next.number > 999) {
      return Promise.reject(new DanError("invalid", "Dish numbers run from 1 to 999."));
    }
    if (this.state.items.some((item) => item.id !== id && item.number === next.number)) {
      return Promise.reject(new DanError("duplicate_number", "That number is already on the menu."));
    }
    if (!next.nameEn) {
      return Promise.reject(new DanError("invalid", "A dish needs a name."));
    }
    if (!Number.isInteger(next.pricePence) || next.pricePence < 0 || next.pricePence > 100_000) {
      return Promise.reject(new DanError("invalid", "Check the price."));
    }
    next.station = (next.station ?? "").trim();
    if (next.station !== current.station && next.station && !this.stations().some((station) => station.id === next.station)) {
      return Promise.reject(new DanError("invalid", "Choose one of the shop's stations."));
    }
    if (!this.state.categories.some((category) => category.id === next.categoryId)) {
      return Promise.reject(new DanError("invalid", "Choose a category."));
    }
    if (next.allergens.some((allergen) => !ALLERGENS.includes(allergen))) {
      return Promise.reject(new DanError("invalid", "Unknown allergen."));
    }
    // What it carries (DAN-69), by the shop server's rule: `constraints` sets
    // everything; `allergens` alone leaves what it carries from other groups.
    const wanted = patch.constraints ?? (patch.allergens ? [...carried({ allergens: patch.allergens }), ...carried(current).filter((ref) => !ref.startsWith(`${ALLERGENS_GROUP}/`))] : carried(current));
    if (patch.constraints && known(wanted, this.constraintGroups()).length !== wanted.length) {
      return Promise.reject(new DanError("unknown_constraint", "That is not one of the shop's constraints."));
    }
    next.constraints = [...new Set(wanted)];
    next.allergens = allergensOf(next.constraints);

    next.descriptionEn = next.descriptionEn.trim();
    try {
      // Checked against the price as it will be: no way of choosing may take the dish below nothing.
      next.options = checkOptions(next, next.options ?? []);
    } catch (error) {
      return Promise.reject(error);
    }
    this.state.items[index] = next;
    const soldOutOnly = Object.keys(patch).every((key) => key === "soldOut");
    this.log(soldOutOnly ? (next.soldOut ? "sold_out_on" : "sold_out_off") : "dish_changed", null, `${next.number} ${next.nameEn}`);
    return Promise.resolve(clone(next));
  }

  createMenuItem(input: NewMenuItem): Promise<MenuItem> {
    const [nameEn, nameZh] = bothNames(input.nameEn, input.nameZh);
    const item: MenuItem = {
      id: `item-${crypto.randomUUID().replaceAll("-", "")}`,
      number: input.number,
      categoryId: input.categoryId,
      nameEn,
      nameZh,
      descriptionEn: (input.descriptionEn ?? "").trim(),
      pricePence: input.pricePence,
      station: input.station?.trim() ?? (this.stations().some((station) => station.id === "counter") ? "counter" : ""),
      allergens: [...new Set(input.allergens ?? [])],
      constraints: [...new Set(input.constraints ?? carried({ allergens: input.allergens ?? [] }))],
      soldOut: false,
      draft: input.draft ?? false,
      kind: "item",
      includes: [],
    };
    if (!Number.isInteger(item.number) || item.number < 1 || item.number > 999) {
      return Promise.reject(new DanError("invalid", "Dish numbers run from 1 to 999."));
    }
    if (this.state.items.some((other) => other.number === item.number)) {
      return Promise.reject(new DanError("duplicate_number", "That number is already on the menu."));
    }
    if (!item.nameEn) return Promise.reject(new DanError("invalid", "A dish needs a name."));
    if (!Number.isInteger(item.pricePence) || item.pricePence < 0 || item.pricePence > 100_000) {
      return Promise.reject(new DanError("invalid", "Check the price."));
    }
    if ((item.station && !this.stations().some((station) => station.id === item.station)) || item.allergens.some((allergen) => !ALLERGENS.includes(allergen))) {
      return Promise.reject(new DanError("invalid", "Check the station and allergens."));
    }
    if (!this.state.categories.some((category) => category.id === item.categoryId)) {
      return Promise.reject(new DanError("invalid", "Choose a category."));
    }
    if (known(item.constraints ?? [], this.constraintGroups()).length !== (item.constraints ?? []).length) {
      return Promise.reject(new DanError("unknown_constraint", "That is not one of the shop's constraints."));
    }
    item.allergens = allergensOf(item.constraints ?? []);
    try {
      item.options = checkOptions(item, input.options ?? []);
    } catch (error) {
      return Promise.reject(error);
    }
    this.state.items.push(item);
    return Promise.resolve(clone(item));
  }

  deleteMenuItem(id: string): Promise<void> {
    const item = this.state.items.find((entry) => entry.id === id);
    if (!item) return Promise.reject(new DanError("not_found", "That dish is not on the menu."));
    const set = this.state.items.find((other) => other.id !== id && other.includes.some((part) => part.number === item.number));
    if (set) {
      return Promise.reject(
        new DanError("in_a_set", `Dish ${item.number} is part of set meal ${set.number} (${set.nameEn}). Change the set meal first.`),
      );
    }
    this.state.items = this.state.items.filter((entry) => entry.id !== id);
    // Its extras go with it.
    this.state.addons = pruneAddons(this.addons(), this.state.categories, this.state.items);
    return Promise.resolve();
  }

  createCategory(names: CategoryNames): Promise<Category> {
    const [nameEn, nameZh] = bothNames(names.nameEn, names.nameZh);
    if (!nameEn) return Promise.reject(new DanError("invalid", "A category needs a name."));
    if (this.state.categories.length >= 40) return Promise.reject(new DanError("invalid", "A menu holds up to 40 categories."));
    const category: Category = {
      id: `cat-${crypto.randomUUID().replaceAll("-", "")}`,
      nameEn,
      nameZh,
      sort: Math.max(0, ...this.state.categories.map((entry) => entry.sort)) + 1,
    };
    this.state.categories.push(category);
    return Promise.resolve(clone(category));
  }

  updateCategory(id: string, names: CategoryNames): Promise<Category> {
    const category = this.state.categories.find((entry) => entry.id === id);
    if (!category) return Promise.reject(new DanError("not_found", "That category is not on the menu."));
    const [nameEn, nameZh] = bothNames(names.nameEn, names.nameZh);
    if (!nameEn) return Promise.reject(new DanError("invalid", "A category needs a name."));
    category.nameEn = nameEn;
    category.nameZh = nameZh;
    return Promise.resolve(clone(category));
  }

  deleteCategory(id: string): Promise<void> {
    if (!this.state.categories.some((entry) => entry.id === id)) {
      return Promise.reject(new DanError("not_found", "That category is not on the menu."));
    }
    const holds = this.state.items.filter((item) => item.categoryId === id).length;
    if (holds > 0) return Promise.reject(new DanError("category_not_empty", `Move or remove its ${holds} dishes first.`));
    this.state.categories = this.state.categories.filter((entry) => entry.id !== id);
    this.state.addons = pruneAddons(this.addons(), this.state.categories, this.state.items);
    return Promise.resolve();
  }

  reorderCategories(ids: string[]): Promise<Category[]> {
    const known = new Set(this.state.categories.map((entry) => entry.id));
    if (new Set(ids).size !== ids.length || ids.length !== known.size || !ids.every((id) => known.has(id))) {
      return Promise.reject(new DanError("invalid", "List every category once."));
    }
    for (const category of this.state.categories) category.sort = ids.indexOf(category.id) + 1;
    this.state.categories.sort((a, b) => a.sort - b.sort);
    return Promise.resolve(clone(this.state.categories));
  }

  updateShop(patch: ShopPatch): Promise<Shop> {
    const tidy = (value: string) => value.trim().replace(/\s+/g, " ");
    const next: Shop = { ...this.state.shop };
    for (const key of ["name", "nameZh", "address", "city", "phone"] as const) {
      const value = patch[key];
      if (typeof value === "string") next[key] = tidy(value);
    }
    if (!next.name) return Promise.reject(new DanError("invalid", "A shop needs a name."));
    this.state.shop = next;
    return Promise.resolve(clone(next));
  }

  private stations(): Station[] {
    return normalizeStations(this.state.stations, DEFAULT_STATIONS);
  }

  getStations(): Promise<Station[]> {
    return Promise.resolve(clone(this.stations()));
  }

  /** The whole list, in order. A station still on dishes cannot go. */
  updateStations(stations: Station[]): Promise<Station[]> {
    try {
      const next = checkStations(stations);
      checkRemovals(this.stations(), next, this.state.items);
      this.state.stations = next;
      return Promise.resolve(clone(next));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  /** The restaurant's words with what the owner changed. */
  private words(): Words {
    const changes = this.state.words ?? {};
    return { ...normalizeWords({ ...RESTAURANT_WORDS, ...changes }), custom: Object.keys(changes).length > 0 };
  }

  getWords(): Promise<Words> {
    return Promise.resolve(clone(this.words()));
  }

  /** A word left out is unchanged; an empty one goes back to the restaurant's. */
  updateWords(input: WordsInput): Promise<Words> {
    const changes: NonNullable<DemoState["words"]> = { ...(this.state.words ?? {}) };
    for (const field of WORD_FIELDS) {
      const value = input[field];
      if (value === undefined) continue;
      const word = value.trim().replace(/\s+/g, " ");
      if ([...word].length > MAX_WORD) return Promise.reject(new DanError("word_too_long", `A word is at most ${MAX_WORD} characters.`));
      if (!word || word === RESTAURANT_WORDS[field]) delete changes[field];
      else changes[field] = word;
    }
    if (typeof input.allergenCheck === "boolean") {
      if (input.allergenCheck === RESTAURANT_WORDS.allergenCheck) delete changes.allergenCheck;
      else changes.allergenCheck = input.allergenCheck;
    }
    this.state.words = changes;
    return Promise.resolve(clone(this.words()));
  }

  resetWords(): Promise<Words> {
    this.state.words = {};
    return Promise.resolve(clone(this.words()));
  }

  private addons(): Addon[] {
    return normalizeAddons(this.state.addons);
  }

  /** The shop's groups of constraints (DAN-69): allergens, asked while the allergen check is on, then its own. */
  private constraintGroups(): ConstraintGroup[] {
    const kept = this.state.constraints;
    return [allergensGroup(this.words().allergenCheck, kept?.allergensAsk), ...normalizeGroups(kept?.groups, true).filter((group) => !group.locked)];
  }

  getConstraintGroups(): Promise<ConstraintGroup[]> {
    return Promise.resolve(clone(this.constraintGroups()));
  }

  /** The whole list of the shop's own groups. A group or entry left out is gone from every dish and choice. */
  saveConstraintGroups(drafts: GroupDraft[]): Promise<ConstraintGroup[]> {
    try {
      const before = this.constraintGroups();
      const { own, allergens } = checkGroups(drafts, before);
      this.state.constraints = { groups: own, allergensAsk: allergens?.ask ?? before[0].ask };
      if (allergens && allergens.on !== before[0].on) {
        const changes = { ...(this.state.words ?? {}) };
        if (allergens.on === RESTAURANT_WORDS.allergenCheck) delete changes.allergenCheck;
        else changes.allergenCheck = allergens.on;
        this.state.words = changes;
      }
      const now = this.constraintGroups();
      const keep = <T extends { constraints?: string[]; allergens: MenuItem["allergens"] }>(thing: T): T => {
        const constraints = known(carried(thing), now);
        return { ...thing, constraints, allergens: allergensOf(constraints) };
      };
      this.state.items = this.state.items.map((item) => ({
        ...keep(item),
        ...(item.options ? { options: item.options.map((group) => ({ ...group, choices: group.choices.map(keep) })) } : {}),
      }));
      this.log("settings_changed", null, "constraints");
      return Promise.resolve(clone(now));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  getAddons(): Promise<Addon[]> {
    return Promise.resolve(clone(this.addons()));
  }

  /** The whole list, in order. Orders already taken keep the add-ons they were placed with. */
  updateAddons(addons: Addon[]): Promise<Addon[]> {
    try {
      const next = checkAddons(addons);
      checkTargets(next, this.state.categories, this.state.items);
      this.state.addons = next;
      return Promise.resolve(clone(next));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  // ------------------------------------------------------------ staff and the activity log (DAN-44)

  private team(): DemoMember[] {
    if (!this.state.team) this.state.team = demoTeam(this.now());
    return this.state.team;
  }

  private static shown(member: DemoMember): StaffMember {
    return { id: member.id, name: member.name, createdAt: member.createdAt };
  }

  private checkStaff(name: string, pin: string | null, except: string | null): string {
    const clean = name.split(/\s+/).filter(Boolean).join(" ");
    if (!clean || clean.length > 40) throw new DanError("staff_name", "A name is 1 to 40 characters.");
    if (pin !== null && !/^\d{4,6}$/.test(pin)) throw new DanError("staff_pin", "A PIN is 4 to 6 digits.");
    if (this.team().some((member) => member.id !== except && member.name.toLowerCase() === clean.toLowerCase())) {
      throw new DanError("staff_name_taken", "Someone on the staff already has that name.");
    }
    return clean;
  }

  /** Writes one line of the demo's activity log, as the demo's owner. */
  private log(action: string, order: Order | null = null, detail = "") {
    const entry: ActivityEntry = {
      id: `act-${this.now().getTime().toString(36)}-${(this.state.activity ?? []).length}`,
      at: this.now().toISOString(),
      byId: this.state.staff.id,
      byName: this.state.staff.name,
      byRole: this.state.staff.role === "owner" ? "owner" : "staff",
      action,
      orderId: order?.id ?? null,
      orderNumber: order?.number ?? null,
      detail,
    };
    this.state.activity = [...(this.state.activity ?? []), entry].slice(-500);
  }

  getStaff(): Promise<StaffMember[]> {
    return Promise.resolve(this.team().map(MockDanServer.shown));
  }

  addStaff(name: string, pin: string): Promise<StaffMember> {
    try {
      const clean = this.checkStaff(name, pin, null);
      const member: DemoMember = { id: `staff_${this.now().getTime().toString(36)}`, name: clean, pin, createdAt: this.now().toISOString() };
      this.team().push(member);
      this.log("addStaff", null, clean);
      return Promise.resolve(MockDanServer.shown(member));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  renameStaff(id: string, name: string): Promise<StaffMember> {
    try {
      const member = this.team().find((entry) => entry.id === id);
      if (!member) throw new DanError("not_found", "No such staff member.");
      member.name = this.checkStaff(name, null, id);
      this.log("renameStaff", null, member.name);
      return Promise.resolve(MockDanServer.shown(member));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  setStaffPin(id: string, pin: string): Promise<StaffMember> {
    const member = this.team().find((entry) => entry.id === id);
    if (!member) return Promise.reject(new DanError("not_found", "No such staff member."));
    if (!/^\d{4,6}$/.test(pin)) return Promise.reject(new DanError("staff_pin", "A PIN is 4 to 6 digits."));
    member.pin = pin;
    this.log("setStaffPin", null, member.name);
    return Promise.resolve(MockDanServer.shown(member));
  }

  removeStaff(id: string): Promise<void> {
    const member = this.team().find((entry) => entry.id === id);
    if (!member) return Promise.reject(new DanError("not_found", "No such staff member."));
    this.state.team = this.team().filter((entry) => entry.id !== id);
    this.log("removeStaff", null, member.name);
    return Promise.resolve();
  }

  getActivity(query: ActivityQuery = {}): Promise<ActivityPage> {
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 100);
    const matching = [...(this.state.activity ?? [])]
      .reverse()
      .filter((entry) => !query.by || entry.byId === query.by)
      .filter((entry) => !query.from || entry.at >= query.from)
      .filter((entry) => !query.to || entry.at < query.to)
      .filter((entry) => !query.before || entry.at < query.before);
    return Promise.resolve(clone({ entries: matching.slice(0, limit), more: matching.length > limit }));
  }

  getOrders() {
    const orders = clone(this.state.orders).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    return Promise.resolve({ orders });
  }

  getOrderHistory(filter?: OrderHistoryFilter, before?: string | null, limit?: number): Promise<OrderPage> {
    try {
      return Promise.resolve(clone(historyPage(this.state.orders, filter, before, limit)));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  getOrderingSettings(): Promise<OrderingSetup> {
    return Promise.resolve(clone({ ...normalizeSetup(this.state.ordering), opening: this.opening() }));
  }

  /** Open when nothing was saved (DAN-88). The demo never closes by itself: nobody watches it from elsewhere. */
  private opening(): Opening {
    const saved = this.state.opening;
    return saved && typeof saved.open === "boolean" ? { open: saved.open, reason: saved.reason === "no_dashboard" ? "no_dashboard" : "owner", since: typeof saved.since === "string" ? saved.since : null } : { open: true, reason: "owner", since: null };
  }

  /** The demo signs in as the owner, so it may open and close the shop, as the cloud allows. */
  setOpen(open: boolean): Promise<Opening> {
    const current = this.opening();
    if (current.open === open && current.since) return Promise.resolve(clone(current));
    this.state.opening = { open, reason: "owner", since: new Date().toISOString() };
    return Promise.resolve(clone(this.state.opening));
  }

  /** The demo signs in as the owner, so it may change them; the same checks as the shop server. */
  updateOrderingSettings(settings: OrderingSettings, bank?: BankDetails | null): Promise<OrderingSetup> {
    try {
      const current = normalizeSetup(this.state.ordering);
      const nextBank = bank === undefined ? current.bank : bankIsEmpty(bank) ? null : checkedBank(bank!);
      checkOrdering(settings, nextBank, false);
      this.state.ordering = { settings: clone(settings), bank: nextBank, uberReady: false };
      return Promise.resolve(clone(this.state.ordering));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  createOrder(input: CreateOrderInput): Promise<Order> {
    if (!ORDER_SOURCES.includes(input.source) || !FULFILMENTS.includes(input.fulfilment)) {
      return Promise.reject(new DanError("invalid", "Choose collection or delivery."));
    }
    const rules = normalizeSetup(this.state.ordering).settings;
    if (input.source !== "online" && !rules.till) {
      return Promise.reject(new DanError("till_off", "The till is switched off for this shop."));
    }
    // The demo's own online orders follow the owner's methods, as the cloud would; a closed shop takes none (DAN-88).
    if (input.source === "online" && !this.opening().open) {
      return Promise.reject(new DanError("not_taking_orders", "This shop is closed for now. Please try again later."));
    }
    if (input.source === "online") {
      const allowed = input.table ? rules.table : input.fulfilment === "delivery" ? rules.delivery : rules.collection;
      if (!allowed) return Promise.reject(new DanError("method_off", "This shop is not taking that kind of order."));
    }
    const table = input.table?.split(/\s+/).filter(Boolean).join(" ") || null;
    if (table && ([...table].length > 10 || !/^[\p{L}\p{N} -]+$/u.test(table))) {
      return Promise.reject(new DanError("bad_table", "A table name is up to 10 letters, numbers, spaces or hyphens."));
    }
    // How it is paid, by the shop's rule for this way of ordering (DAN-75), as the shop server checks it.
    let payment: Order["payment"] = null;
    if (input.source !== "online" && input.pay) {
      try {
        payment = staffPayment(rules, input.fulfilment, input.pay);
      } catch (error) {
        return Promise.reject(error);
      }
    }
    // Priced by the one rule, as the shop server does: options, then add-ons on dishes, then on the bill.
    let priced;
    try {
      priced = price(input.lines, input.addons, this.state.items, this.addons(), input.source === "online" ? "online" : "local");
    } catch (error) {
      return Promise.reject(error);
    }

    const number = this.state.nextOrderNumber;
    this.state.nextOrderNumber += 1;
    const order: Order = {
      id: `ord-${number}`,
      number,
      createdAt: this.now().toISOString(),
      source: input.source,
      fulfilment: input.fulfilment,
      status: input.source === "online" ? "new" : "preparing",
      customerName: input.customerName?.trim() ?? "",
      phone: input.phone?.trim() ?? "",
      address: input.address?.trim() ?? "",
      notes: input.notes?.trim() ?? "",
      table,
      lines: priced.lines,
      totalPence: priced.totalPence,
      addons: priced.addons,
      // Online orders in the demo alternate between the ways the shop takes payment.
      payment: input.source === "online" ? demoPayment(rules, number) : payment,
      column: startFor(normalizeBoard(this.state.board), input.source).id,
      columnAt: this.now().toISOString(),
    };
    order.takenBy = input.source === "online" ? null : { id: this.state.staff.id, name: this.state.staff.name };
    this.state.orders.unshift(order);
    this.log(input.source === "online" ? "order_placed_online" : "order_taken", order);
    return Promise.resolve(clone(order));
  }

  /** Only where they can still play: a view that has gone takes its sounds with it. */
  getTriggers(): Promise<Triggers> {
    return Promise.resolve(clone(onlyOn(normalizeTriggers(this.state.triggers), this.views().map((view) => view.id))));
  }

  /** The demo signs in as the owner; the same checks as the shop server. */
  updateTriggers(triggers: Triggers): Promise<Triggers> {
    try {
      const next = checkTriggers(triggers);
      checkPlaces(next, this.views().map((view) => view.id));
      this.state.triggers = next;
      return Promise.resolve(clone(next));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  resetTriggers(): Promise<Triggers> {
    const next = onlyOn(DEFAULT_TRIGGERS, this.views().map((view) => view.id));
    this.state.triggers = clone(next);
    return Promise.resolve(clone(next));
  }

  private views(): View[] {
    return normalizeViews(this.state.views, normalizeBoard(this.state.board));
  }

  getViews(): Promise<View[]> {
    return Promise.resolve(clone(this.views()));
  }

  /** The demo signs in as the owner; the same checks as the shop server. */
  updateViews(views: View[]): Promise<View[]> {
    try {
      const next = checkViews(views, normalizeBoard(this.state.board));
      this.state.views = next;
      return Promise.resolve(clone(next));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  /** The demo is a restaurant: back to the kitchen, the pass and the checkout. */
  resetViews(): Promise<View[]> {
    const next = restaurantViews(normalizeBoard(this.state.board));
    this.state.views = next;
    return Promise.resolve(clone(next));
  }

  getBoard(): Promise<Board> {
    return Promise.resolve(clone(normalizeBoard(this.state.board)));
  }

  /** The demo signs in as the owner; the same checks and ticket moves as the shop server. */
  previewBoard(board: Board): Promise<BoardPreview> {
    try {
      const next = checkBoard(board);
      const { moves, stuck } = planMoves(normalizeBoard(this.state.board), next, this.state.orders);
      return Promise.resolve({ moves: summarise(moves), stuckTickets: stuck });
    } catch (error) {
      return Promise.reject(error);
    }
  }

  updateBoard(board: Board, moveTickets: boolean): Promise<Board> {
    try {
      const next = checkBoard(board);
      const { moves, stuck } = planMoves(normalizeBoard(this.state.board), next, this.state.orders);
      if (stuck > 0) throw new DanError("board_tickets_stuck", `${stuck} tickets are in a column being removed and cannot go back a step. Move them on first.`);
      if (moves.length && !moveTickets) throw new DanError("board_has_tickets", `${moves.length} tickets are in columns being removed.`);
      // Saved views keep up with the board; ones never saved are worked out from it each time.
      if (this.state.views) this.state.views = followBoard(this.views(), normalizeBoard(this.state.board), next);
      this.state.board = next;
      this.remap(moves);
      return Promise.resolve(clone(next));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  resetBoard(): Promise<Board> {
    const current = normalizeBoard(this.state.board);
    const moves: PlannedMove[] = [];
    for (const order of this.state.orders) {
      if (!["new", "preparing", "ready"].includes(order.status)) continue;
      const at = columnOf(current, order);
      const target = at ? DEFAULT_BOARD.columns.find((column) => column.role === at.role) : undefined;
      if (at && target && order.column !== target.id) moves.push({ orderId: order.id, from: at.id, to: target.id });
    }
    if (this.state.views) this.state.views = followBoard(this.views(), current, DEFAULT_BOARD);
    this.state.board = clone(DEFAULT_BOARD);
    this.remap(moves);
    return Promise.resolve(clone(DEFAULT_BOARD));
  }

  private remap(moves: PlannedMove[]) {
    const at = this.now().toISOString();
    for (const move of moves) {
      const order = this.state.orders.find((entry) => entry.id === move.orderId);
      if (order) Object.assign(order, { column: move.to, columnAt: at, columnRemap: true });
    }
  }

  /** Moves a ticket to the next column, one step at a time. */
  moveOrder(id: string, to: string): Promise<Order> {
    const order = this.state.orders.find((entry) => entry.id === id);
    if (!order) return Promise.reject(new DanError("not_found", "That order is not on the board."));
    const board = normalizeBoard(this.state.board);
    const here = columnOf(board, order);
    if (!here || order.status === "completed") return Promise.reject(new DanError("order_finished", "That order is finished."));
    const forward = nextAfter(board, here.id);
    const at = board.columns.findIndex((column) => column.id === here.id);
    const before = at > 0 && board.columns[at - 1].role === here.role ? board.columns[at - 1] : null;
    const next = forward?.id === to ? forward : before?.id === to ? before : null;
    if (!next) return Promise.reject(new DanError("bad_status", "Move the order one step at a time; back only within the same stage."));
    Object.assign(order, { column: next.id, columnAt: this.now().toISOString(), columnRemap: false, status: statusAfter(order, next) });
    this.log("order_moved", order, next.id);
    return Promise.resolve(clone(order));
  }

  getOrder(id: string): Promise<Order> {
    const order = this.state.orders.find((entry) => entry.id === id);
    return order ? Promise.resolve(clone(order)) : Promise.reject(new DanError("not_found", "That order is not here."));
  }

  getOrderEdits(orderId: string): Promise<OrderEdit[]> {
    return Promise.resolve(clone((this.state.orderEdits ?? []).filter((edit) => edit.orderId === orderId)));
  }

  /** The record is added to, never rewritten: the demo keeps it as the shop server does. */
  private record(order: Order, kind: OrderEdit["kind"], applied: Pick<Applied, "changes" | "lines">, totalAfterPence: number) {
    this.state.orderEdits = [
      ...(this.state.orderEdits ?? []),
      {
        id: `edit-${this.now().getTime().toString(36)}-${(this.state.orderEdits ?? []).length}`,
        orderId: order.id,
        at: this.now().toISOString(),
        byId: this.state.staff.id,
        byName: this.state.staff.name,
        kind,
        changes: applied.changes,
        lines: applied.lines,
        totalBeforePence: order.totalPence,
        totalAfterPence,
      },
    ];
  }

  /** The demo signs in as the owner. The same rules as the shop server's `editOrder`. */
  editOrder(id: string, input: OrderEditInput): Promise<Order> {
    const at = this.state.orders.findIndex((entry) => entry.id === id);
    if (at < 0) return Promise.reject(new DanError("not_found", "That order is not here."));
    try {
      const order = this.state.orders[at];
      const applied = applyEdit(order, input, this.state.items, this.addons(), courierBooked(order));
      if (applied.changes.length === 0 && applied.lines.length === 0) return Promise.resolve(clone(order));
      this.record(order, "edit", applied, applied.order.totalPence);
      this.state.orders[at] = applied.order;
      return Promise.resolve(clone(applied.order));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  /** The owner's own move: to any column of the board, back included. */
  moveOrderTo(id: string, to: string): Promise<Order> {
    const order = this.state.orders.find((entry) => entry.id === id);
    if (!order) return Promise.reject(new DanError("not_found", "That order is not here."));
    if (order.status === "cancelled") return Promise.reject(new DanError("order_cancelled", "A cancelled order cannot be changed."));
    const board = normalizeBoard(this.state.board);
    const target = board.columns.find((column) => column.id === to);
    if (!target) return Promise.reject(new DanError("not_found", "That column is not on the board."));
    const here = columnOf(board, order);
    if (here?.id === target.id) return Promise.resolve(clone(order));
    this.record(order, "move", { changes: [{ field: "column", before: here?.nameEn ?? "", after: target.nameEn }], lines: [] }, order.totalPence);
    Object.assign(order, { column: target.id, columnAt: this.now().toISOString(), columnRemap: false, status: statusOf(target.role) });
    return Promise.resolve(clone(order));
  }

  /** The owner's cancel: any order not already cancelled, a completed one included. The demo "refunds" a card at once. */
  /** The customer paid in person (DAN-75), with the shop server's refusals. */
  markOrderPaid(id: string, paidWith: PaidWith): Promise<Order> {
    const order = this.state.orders.find((entry) => entry.id === id);
    if (!order) return Promise.reject(new DanError("not_found", "That order is not here."));
    if (order.status === "cancelled") return Promise.reject(new DanError("order_cancelled", "That order was cancelled. There is nothing to pay."));
    if (order.payment?.status === "paid") return Promise.reject(new DanError("already_paid", "That order is already marked as paid."));
    if (order.payment && order.payment.method !== "at_shop") return Promise.reject(new DanError("not_in_person", "That order is not paid in person."));
    order.payment = { method: "at_shop", status: "paid", paidWith };
    this.log("order_paid", order, paidWith === "cash" ? "cash" : "card machine");
    return Promise.resolve(clone(order));
  }

  /** The owner's correction: not paid after all. */
  markOrderUnpaid(id: string): Promise<Order> {
    const order = this.state.orders.find((entry) => entry.id === id);
    if (!order) return Promise.reject(new DanError("not_found", "That order is not here."));
    if (order.payment && order.payment.method !== "at_shop") return Promise.reject(new DanError("not_in_person", "That order was not paid in person."));
    if (!isPaidInPerson(order)) return Promise.reject(new DanError("not_paid", "That order is not marked as paid."));
    order.payment = { method: "at_shop", status: "due", paidWith: null };
    this.log("order_unpaid", order);
    return Promise.resolve(clone(order));
  }

  getOrdersToPay(): Promise<Order[]> {
    return Promise.resolve(clone(openBills(this.state.orders)));
  }

  cancelOrder(id: string): Promise<Order> {
    const order = this.state.orders.find((entry) => entry.id === id);
    if (!order) return Promise.reject(new DanError("not_found", "That order is not here."));
    if (order.status === "cancelled") return Promise.reject(new DanError("order_cancelled", "That order is already cancelled."));
    const here = columnOf(normalizeBoard(this.state.board), order);
    const plan = cancelPlan(order);
    this.record(
      order,
      "cancel",
      { changes: [{ field: "status", before: here?.nameEn ?? "", after: "Cancelled" }, ...(plan.kind === "card" ? [{ field: "refund", before: "", after: String(plan.pence) }] : [])], lines: [] },
      order.totalPence,
    );
    order.status = "cancelled";
    if (plan.kind === "card") order.refund = "refunded";
    return Promise.resolve(clone(order));
  }

  /** The demo has no Uber account: it can only change a delivery to collection, or cancel an order. */
  courierAction(action: "book" | "cancelCourier" | "toCollection" | "cancelOrder" | "byShop" | "byUber", id: string): Promise<Order> {
    const order = this.state.orders.find((entry) => entry.id === id);
    if (!order) return Promise.reject(new DanError("not_found", "That order is not on the board."));
    if (action === "cancelOrder") return this.cancelOrder(id);
    if (order.status === "completed" || order.status === "cancelled") {
      return Promise.reject(new DanError("order_finished", "That order is finished."));
    }
    if (action === "toCollection" && order.fulfilment === "delivery") {
      order.fulfilment = "collection";
    } else if (action === "byShop" && order.fulfilment === "delivery") {
      order.deliveryBy = "shop";
    } else {
      return Promise.reject(new DanError("uber_demo", "Uber Direct is not in the demo."));
    }
    return Promise.resolve(clone(order));
  }

  updateOrder(id: string, patch: { status: OrderStatus }): Promise<Order> {
    const order = this.state.orders.find((entry) => entry.id === id);
    if (!order) return Promise.reject(new DanError("not_found", "That order is not on the board."));
    if (!(ORDER_STATUSES as readonly string[]).includes(patch.status)) {
      return Promise.reject(new DanError("invalid", "Unknown status."));
    }
    if (NEXT_STATUS[order.status] !== patch.status) {
      return Promise.reject(new DanError("bad_status", "Move the order on one step at a time."));
    }
    order.status = patch.status;
    const column = normalizeBoard(this.state.board).columns.find((entry) => entry.role === roleOf(patch.status));
    if (column) Object.assign(order, { column: column.id, columnAt: this.now().toISOString(), columnRemap: false });
    return Promise.resolve(clone(order));
  }

  getCustomers(query?: { phone?: string }) {
    const digits = query?.phone ? phoneDigits(query.phone) : "";
    const customers = this.state.customers.filter((customer) =>
      digits ? customer.id.includes(digits) : true,
    );
    return Promise.resolve({ customers: clone(customers) });
  }

  createCustomer(input: { phone: string; name: string }): Promise<Customer> {
    const digits = phoneDigits(input.phone);
    if (digits.length < 7) {
      return Promise.reject(new DanError("invalid", "Enter a phone number."));
    }
    const name = input.name.trim();
    if (!name) return Promise.reject(new DanError("invalid", "Enter a name to open a card."));
    const existing = this.state.customers.find((customer) => customer.id === digits);
    if (existing) {
      existing.name = name;
      existing.phone = input.phone.trim();
      return Promise.resolve(clone(existing));
    }
    const customer: Customer = {
      id: digits,
      phone: input.phone.trim(),
      name,
      stamps: 0,
      rewardsRedeemed: 0,
      createdAt: this.now().toISOString(),
    };
    this.state.customers.unshift(customer);
    return Promise.resolve(clone(customer));
  }

  addStamp(phone: string): Promise<Customer> {
    const customer = this.findOrCreate(phone);
    if (!customer) return Promise.reject(new DanError("invalid", "Enter a phone number."));
    if (customer.stamps >= STAMP_GOAL) {
      return Promise.reject(
        new DanError("reward_pending", "This card is full. Redeem it before adding another stamp."),
      );
    }
    customer.stamps += 1;
    return Promise.resolve(clone(customer));
  }

  redeemReward(phone: string): Promise<Customer> {
    const customer = this.state.customers.find((entry) => entry.id === phoneDigits(phone));
    if (!customer) return Promise.reject(new DanError("not_found", "No card for that number."));
    if (customer.stamps < STAMP_GOAL) {
      return Promise.reject(new DanError("no_reward", "This card is not full yet."));
    }
    customer.stamps = 0;
    customer.rewardsRedeemed += 1;
    return Promise.resolve(clone(customer));
  }

  getTheme(): Promise<ThemeChoice> {
    return Promise.resolve(normalizeTheme(this.state.theme));
  }

  updateTheme(theme: ThemeChoice): Promise<ThemeChoice> {
    this.state.theme = normalizeTheme(theme);
    return Promise.resolve(clone(this.state.theme));
  }

  getSales(range: SalesRange) {
    return Promise.resolve(summarizeSales(this.state.orders, range, this.now()));
  }

  private findOrCreate(phone: string): Customer | null {
    const digits = phoneDigits(phone);
    if (digits.length < 7) return null;
    const existing = this.state.customers.find((customer) => customer.id === digits);
    if (existing) return existing;
    const created: Customer = {
      id: digits,
      phone: phone.trim(),
      name: "Regular",
      stamps: 0,
      rewardsRedeemed: 0,
      createdAt: this.now().toISOString(),
    };
    this.state.customers.unshift(created);
    return created;
  }
}

function demoPayment(rules: OrderingSettings, number: number): Order["payment"] {
  const ways: NonNullable<Order["payment"]>[] = [];
  if (rules.stripe) ways.push({ method: "card", status: "paid" });
  if (rules.payInPerson) ways.push({ method: "at_shop", status: "due" });
  if (rules.bankTransfer) ways.push({ method: "bank_transfer", status: "paid" });
  return ways.length ? ways[number % ways.length] : { method: "at_shop", status: "due" };
}
