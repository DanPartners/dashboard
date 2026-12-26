import type { StaffPay } from "./paying";
import type { ConstraintEntry, ConstraintGroup, GroupDraft } from "./constraints";
import type { OrderHistoryFilter, OrderPage } from "./history";
import type { OrderEdit, OrderEditInput } from "./order-edit";
import type { Board } from "./board";
import type { OrderingSetup } from "./ordering";
/**
 * The shop's contract.
 *
 * Every shop runs in the Dan cloud (RK, 1 Dec 2026, DAN-94), which answers
 * these shapes with the shop's rules (the dan-server crate). The dashboard
 * never invents a second protocol: both the browser demo and
 * {@link import("./graphql-client").GraphQLDanClient} speak this interface.
 * The wire contract is the shop's schema (`dan-server schema`).
 */


export const DAN_PRODUCT = "dan" as const;

export const ALLERGENS = [
  "celery",
  "gluten",
  "crustaceans",
  "eggs",
  "fish",
  "lupin",
  "milk",
  "molluscs",
  "mustard",
  "nuts",
  "peanuts",
  "sesame",
  "soya",
  "sulphites",
] as const;

export type Allergen = (typeof ALLERGENS)[number];

export const ORDER_STATUSES = ["new", "preparing", "ready", "completed"] as const;
/** The board's four steps, and `cancelled`: called off by the shop, final, off the board. */
export type OrderStatus = (typeof ORDER_STATUSES)[number] | "cancelled";

export const ORDER_SOURCES = ["counter", "phone", "online"] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number];

/** `eat_in` orders come from a table's link on the customer site and are brought to that table. */
export const FULFILMENTS = ["collection", "delivery", "eat_in"] as const;
export type Fulfilment = (typeof FULFILMENTS)[number];

export type Shop = {
  id: string;
  name: string;
  nameZh: string;
  address: string;
  city: string;
  phone: string;
};

/**
 * Who is signed in: the owner, the only person who signs in (DAN-94). A Dan
 * support session is the owner too, named "Dan support".
 */
export type Staff = {
  id: string;
  name: string;
  /**
   * The owner (Dan's support sessions sign in as the owner), or `demo`: a
   * visitor to a demo shop (DAN-111), who looks around, moves orders along
   * and marks them paid. The cloud refuses everything else (`demo_read_only`).
   */
  role: "owner" | "demo";
};

/** The Dan cloud's answer to the shop's ping: it is there, and this is the shop. */
export type ServerPing = {
  ok: true;
  product: typeof DAN_PRODUCT;
  version: string;
  shop: Shop;
};

/** One line of the shop's activity log: who did what, when. Owner only. */
export type ActivityEntry = {
  id: string;
  at: string;
  byId: string;
  byName: string;
  /** owner, support, online, or staff on lines from before DAN-94. */
  byRole: string;
  action: string;
  orderId: string | null;
  orderNumber: number | null;
  detail: string;
};

export type ActivityPage = { entries: ActivityEntry[]; more: boolean };

/** By one person (their id), between two times (ISO), older than `before` for the next page. */
export type ActivityQuery = { by?: string | null; from?: string | null; to?: string | null; before?: string | null; limit?: number };

export type LoginResult = {
  token: string;
  staff: Staff;
  shop: Shop;
};

export type Category = {
  id: string;
  nameEn: string;
  nameZh: string;
  sort: number;
};

export type MenuInclude = {
  number: number;
  qty: number;
};

/** How many choices are made in a group of an item's options: exactly one (a size), or any number (extras). */
export type OptionKind = "one" | "any";

/** One choice in a group of an item's options. */
export type OptionChoice = {
  /** Its own within the item: a-z, 0-9, - and _. Orders name choices by it. */
  id: string;
  nameEn: string;
  nameZh: string;
  /** What it adds to the item's price, in pence. A minus takes off; 0 changes nothing. */
  pricePence: number;
  /** Allergens this choice brings that the item itself may not have. */
  allergens: Allergen[];
  /** The owner says this choice has none of the 14 allergens (DAN-211, text 55). False or missing with an empty list: not filled in. */
  noAllergens?: boolean;
  /** Everything it brings, from any of the shop's groups of constraints (DAN-69), as `group/entry`. Missing from a server from before them. */
  constraints?: string[];
};

/** A group of an item's options: "Size", "Extras". */
export type OptionGroup = {
  id: string;
  nameEn: string;
  nameZh: string;
  kind: OptionKind;
  choices: OptionChoice[];
};

/** An option chosen for an item on an order, as it was when the order was taken. */
export type ChosenOption = {
  groupId: string;
  choiceId: string;
  groupEn: string;
  groupZh: string;
  nameEn: string;
  nameZh: string;
  pricePence: number;
};

export type AmountKind = "fixed" | "percent";
export type AddonLevel = "bill" | "category" | "item";

/**
 * One of the shop's add-ons: a named amount, plus or minus. The dashboard
 * calls one on items or categories an "extra", and one on the whole bill a
 * "charge" or a "discount" (DAN-86).
 */
export type Addon = {
  /** Stable: a-z, 0-9, - and _. Orders name add-ons by it. */
  id: string;
  nameEn: string;
  nameZh: string;
  /** `bill`, or `item` for anything on items. What a client older than `level` reads; `level` decides. */
  scope: "bill" | "item";
  /** What it is on: the whole bill, every item in the categories named, or the items named. */
  level: AddonLevel;
  /** The ids of the categories (level `category`; none means every category) or the items (level `item`; at least one). */
  targets: string[];
  kind: AmountKind;
  /** Pence for a fixed amount; hundredths of a percent for a percentage (1000 is 10%). A minus takes off. Never 0. */
  value: number;
  /** Ticked by default. */
  auto: boolean;
  /** Always applied: whoever creates the order cannot take it off. */
  required: boolean;
  /** Orders customers place online, the shop's own orders, or both. */
  channels: "online" | "local" | "both";
  /**
   * What it brings to an item, from the shop's groups of constraints, its
   * allergens among it (DAN-310). Not there in a cloud from before.
   */
  constraints?: string[];
  allergens?: Allergen[];
  /** The owner says it has none of the 14 allergens. Nothing filled in is not that. */
  noAllergens?: boolean;
};

/** An add-on as it was applied to an order or to one of its lines. */
export type AppliedAddon = {
  id: string;
  nameEn: string;
  nameZh: string;
  kind: AmountKind;
  /** The add-on's own amount when it was applied. */
  value: number;
  /** What it came to on this bill or line, in pence. A minus takes off. */
  amountPence: number;
};

/**
 * The promo code the customer typed at checkout (RK, 10 Dec 2026, DAN-67),
 * as the order keeps it: what the code was then, and what it took off.
 */
export type AppliedPromo = {
  /** The code's id, for its list of orders. */
  codeId: string;
  code: string;
  kind: AmountKind;
  /** The code's own amount then: pence, or hundredths of a percent. */
  value: number;
  /** What it took off this bill, in pence: 0 or below. Already in `totalPence`. */
  amountPence: number;
};

export type MenuItem = {
  id: string;
  number: number;
  categoryId: string;
  nameEn: string;
  nameZh: string;
  descriptionEn: string;
  pricePence: number;
  allergens: Allergen[];
  /**
   * The owner says the item has none of the 14 allergens (DAN-211, text 55).
   * With an empty list and this false or missing, the allergens are not
   * filled in: nothing turns into "none" by itself.
   */
  noAllergens?: boolean;
  /** Everything it carries, from any of the shop's groups of constraints (DAN-69), as `group/entry`: its allergens too. Missing from a server from before them. */
  constraints?: string[];
  soldOut: boolean;
  /**
   * How many are left (DAN-138, Dan Pro): each one sent in an order takes
   * one, and at 0 the cloud marks it sold out. Null or missing: not counted.
   * Below 0 only when a late payment took more than was left (shown as 0).
   * On Basic a count set earlier is kept but not used.
   */
  remaining?: number | null;
  /** A draft is on the owner's menu only: customers never see it and no order can take it. */
  draft: boolean;
  kind: "item" | "set";
  includes: MenuInclude[];
  /** The item's photo, `images/<hash>`, served by the Dan cloud at the shop's address. */
  photo?: string | null;
  /** The item's options, in the order they are asked. Missing or empty for most items. */
  options?: OptionGroup[];
  /** It is food or drink its maker packed, such as a carton of juice (DAN-311). Missing from an older cloud. */
  readyPacked?: boolean;
  /** What its label says, which customers can read before they order it. Empty until the owner has typed it. */
  labelText?: string;
};

/** A new item. A name given in one language only is used for both. */
export type NewMenuItem = {
  number: number;
  categoryId: string;
  nameEn: string;
  nameZh: string;
  descriptionEn?: string;
  pricePence: number;
  allergens?: Allergen[];
  noAllergens?: boolean;
  /** Everything it carries, from every group. Sent, `allergens` is not read. */
  constraints?: string[];
  options?: OptionGroup[];
  /** Starts as a draft when true. Left out, the item is for sale. */
  draft?: boolean;
  readyPacked?: boolean;
  labelText?: string;
};

/** A category's names. A name given in one language only is used for both. */
export type CategoryNames = { nameEn: string; nameZh: string };

/** The shop's details, as the customer site shows them. */
export type ShopPatch = Partial<Pick<Shop, "name" | "nameZh" | "address" | "city" | "phone">>;

export type MenuItemPatch = Partial<
  Pick<
    MenuItem,
    | "number"
    | "categoryId"
    | "nameEn"
    | "nameZh"
    | "descriptionEn"
    | "pricePence"
    | "allergens"
    | "noAllergens"
    | "constraints"
    | "soldOut"
    | "draft"
    | "options"
    | "readyPacked"
    | "labelText"
  >
>;

/** A set that cannot be made now: its number, the first dish it is short of, and whether that is sold out or off the menu (DAN-261). */
export type ShortSet = { number: number; short: number; reason: "SOLD_OUT" | "OFF_MENU" };

export type MenuPayload = {
  categories: Category[];
  items: MenuItem[];
  /** Every set that cannot be made now. Its own `soldOut` does not say so: that is the owner's switch. */
  shortSets?: ShortSet[];
};

/** One of a set meal's parts, as the order holds it. */
export type TicketComponent = {
  number: number;
  nameEn: string;
  nameZh: string;
  qty: number;
};

/**
 * The allergens of a line, as the order kept them when it was put on
 * (DAN-308). Both lists empty: the shop checked everything on it, and there
 * is none of the 14 to declare.
 */
export type KeptAllergens = {
  /** Every allergen listed for something on the line, in the order of the shop's group. */
  listed: ConstraintEntry[];
  /** What on the line has nothing filled in, by its name: the item, an item of a set, a choice or an extra. */
  notGivenFor: { nameEn: string; nameZh: string }[];
};

export type OrderLine = {
  itemId: string;
  number: number;
  nameEn: string;
  nameZh: string;
  qty: number;
  unitPricePence: number;
  kind: "item" | "set";
  components: TicketComponent[];
  /** The options chosen for this item. Their prices are already in `unitPricePence`. */
  options?: ChosenOption[];
  /** Add-ons on this item, with what each came to for the whole line. */
  addons?: AppliedAddon[];
  /** Null on an order from before the cloud kept them, and in a shop that sells no food: then nothing is said of them (DAN-308). */
  allergens?: KeptAllergens | null;
};

export type Order = {
  id: string;
  number: number;
  createdAt: string;
  source: OrderSource;
  fulfilment: Fulfilment;
  status: OrderStatus;
  customerName: string;
  phone: string;
  address: string;
  notes: string;
  /** The table an eat-in order is brought to, as the customer's link named it. */
  table?: string | null;
  lines: OrderLine[];
  totalPence: number;
  /** Add-ons on the whole bill, with what each came to. Already in `totalPence`. */
  addons?: AppliedAddon[];
  /** The promo code typed at checkout (DAN-67): after the add-ons, before any delivery fee. */
  promo?: AppliedPromo | null;
  /** Orders from the customer site say how they are paid. Counter and phone orders have none. */
  payment?: OrderPayment | null;
  /** A delivery's fee, already in the total. */
  deliveryFeePence?: number | null;
  /** Who carries a delivery: the shop's own driver, or Uber Direct. Empty: the shop chooses. */
  deliveryBy?: "shop" | "uber_direct" | null;
  /** The Uber courier, as the Dan cloud last heard. */
  courier?: Courier | null;
  /**
   * For a cancelled card order: "refunded"; "pending" while Stripe holds the
   * refund (DAN-131), often for a Stripe balance too low; or "failed" (refund it in Stripe).
   */
  refund?: string | null;
  /** The card payment was taken on the shop's Square account, not Stripe (DAN-243). Missing from an older cloud. */
  paidOnSquare?: boolean | null;
  /** The items changed after it was paid on Square, which still shows the first ones (DAN-253). Missing from an older cloud. */
  squareShowsFirst?: boolean | null;
  /** The reference a bank transfer was paid with (DAN-272). Null for any other order, and for one from before it was kept. */
  bankReference?: string | null;
  /** Turned down while it was still new (DAN-131): the customer hears the shop could not take it. */
  rejected?: boolean | null;
  /** Something on it is only for people aged 18 or over (DAN-296): whoever hands it over checks their ID. Missing from an older cloud. */
  ageCheck?: boolean;
  /** The board column it sits in. Empty: the first column for its status. */
  column?: string | null;
  /** When it entered that column. */
  columnAt?: string | null;
  /** True when a change to the board moved it there, not someone in the shop (no sound). */
  columnRemap?: boolean | null;
  /** How many times the owner has changed its details or items. Each change is recorded for good. */
  editCount?: number | null;
  /** Only in the answer to a change (DAN-211, text 38): a kitchen printer prints a new ticket for it. */
  newTicketPrinting?: boolean;
  /** What was taken when it was paid, once a change has made the bill differ from it. */
  paidPence?: number | null;
  /** What was settled since on a changed, paid order (DAN-273): plus collected, minus given back. Missing, as the two below, from an older cloud. */
  settledPence?: number | null;
  /** On a changed, paid order: above 0 to collect, below 0 to give back. Null when there is nothing, and once it is cancelled. */
  differencePence?: number | null;
  /** What goes back if the order is cancelled: the way it was paid, and by hand at the counter. Null when nothing was paid, and for a demo's pretend card. */
  giveBack?: { paymentPence: number; counterPence: number } | null;
  /** Who took it at the counter or by phone (DAN-44): the owner, Dan support, or on an old order a member of staff. Null for an online order. */
  takenBy?: { id: string; name: string } | null;
};

export type Courier = {
  /** Uber's delivery id; empty until booked. */
  deliveryId: string;
  /** pending, pickup, pickup_complete, dropoff, delivered, canceled, returned; "failed" when booking failed. */
  status: string;
  trackingUrl: string;
  feePence: number;
  pickupEta: string;
  dropoffEta: string;
  courierName: string;
  /** Set when the shop must decide what next. */
  problem: string;
};

export type OrderPayment = {
  method: "card" | "at_shop" | "bank_transfer";
  status: "due" | "paid";
  /** A free order (DAN-67): a promo code took the bill to £0, so nothing was paid. Shown as at the shop, paid. */
  free?: boolean;
  /**
   * Which way it was paid online (DAN-244), where the method is `card` for all of them: a card
   * (Apple Pay and Google Pay too), the customer's bank app, Stripe's Link, or another. Missing
   * or null for an order from before it was kept, which was by card.
   */
  onlineWay?: "card" | "pay_by_bank" | "link" | "other" | null;
};

export type CreateOrderLine = {
  number: number;
  /** The dish's own id, sent beside its number (DAN-211, text 81): when the two no longer belong together the cloud refuses with `menu_changed`. */
  itemId?: string;
  qty: number;
  /** The ids of the option choices taken. A "choose one" group with none named takes its first choice. */
  options?: string[];
  /** The ids of the item add-ons ticked. Left out: the ones ticked by default. Required ones apply either way. */
  addons?: string[];
};

export type CreateOrderInput = {
  source: OrderSource;
  fulfilment: Fulfilment;
  customerName?: string;
  phone?: string;
  address?: string;
  notes?: string;
  table?: string | null;
  lines: CreateOrderLine[];
  /** The ids of the bill add-ons ticked. Left out: the ones ticked by default. Required ones apply either way. */
  addons?: string[];
  /**
   * How the order is paid (DAN-75): in person afterwards, or already by cash
   * or card machine. "later" is refused (`payment_required`) where the shop's
   * rule for this way of ordering is to pay first.
   */
  pay?: StaffPay;
  /**
   * The same key again answers with the order it already placed, not a second
   * one (DAN-257; see send-key.ts). As private as the order: never in a log
   * or an error.
   */
  sendKey?: string;
};

export type Customer = {
  id: string;
  phone: string;
  name: string;
  stamps: number;
  rewardsRedeemed: number;
  createdAt: string;
};

export type SalesRange = "today" | "week";

export type SalesTopItem = {
  number: number;
  nameEn: string;
  nameZh: string;
  qty: number;
  totalPence: number;
};

export type SalesSummary = {
  range: SalesRange;
  orderCount: number;
  totalPence: number;
  averagePence: number;
  collectionCount: number;
  deliveryCount: number;
  eatInCount: number;
  openCount: number;
  topItems: SalesTopItem[];
  /** Paid in person by cash, on the shop's own card machine, and still to pay (DAN-75). A shop server from before them says nothing. */
  /** Paid in person (DAN-91). A cloud from before: its cash and card machine sums added together. */
  paidInPersonPence?: number;
  /** Still to pay in person. */
  toPayPence?: number;
};

/** What the same stretch of last week took, up to this time of the day (DAN-224). Cancelled orders are not counted. */
export type SalesLastWeek = { orderCount: number; totalPence: number };

/**
 * What the shop answers, and what the dashboard calls. Each method is one
 * GraphQL operation; see graphql-client.ts.
 */
export interface DanClient {
  logout(): Promise<void>;
  getMenu(): Promise<MenuPayload>;
  updateMenuItem(id: string, patch: MenuItemPatch): Promise<MenuItem>;
  /**
   * Owner only, Dan Pro (DAN-138): how many of an item are left. Above 0 puts
   * it on sale, 0 marks it sold out, null takes the count off.
   */
  setItemRemaining(id: string, remaining: number | null): Promise<MenuItem>;
  /** Owner only: building the menu. */
  createMenuItem(input: NewMenuItem): Promise<MenuItem>;
  /** Refused (`in_a_set`) while a set meal includes the item. */
  deleteMenuItem(id: string): Promise<void>;
  createCategory(names: CategoryNames): Promise<Category>;
  updateCategory(id: string, names: CategoryNames): Promise<Category>;
  /** Refused (`category_not_empty`) while it holds items. */
  deleteCategory(id: string): Promise<void>;
  /** Every category id, in the new order. */
  reorderCategories(ids: string[]): Promise<Category[]>;
  /** Owner only: the shop's name, address and phone. */
  updateShop(patch: ShopPatch): Promise<Shop>;
  /** Owner only: everything people did in the shop, newest first. */
  getActivity(query?: ActivityQuery): Promise<ActivityPage>;
  /** The shop's groups of constraints (DAN-69): allergens first, then its own. A shop server from before them has the allergens alone. */
  getConstraintGroups(): Promise<ConstraintGroup[]>;
  /** Owner only: the whole list of the shop's own groups, and whether and when allergens are asked. A group or entry left out is gone from every item. */
  saveConstraintGroups(groups: GroupDraft[]): Promise<ConstraintGroup[]>;
  /** The shop's add-ons, in the owner's order. */
  getAddons(): Promise<Addon[]>;
  /** Owner only: the whole list. Orders already taken keep the add-ons they were placed with. */
  updateAddons(addons: Addon[]): Promise<Addon[]>;
  getOrders(): Promise<{ orders: Order[] }>;
  /** The order list: newest first, a page at a time, back through every order. */
  getOrderHistory(filter?: OrderHistoryFilter, before?: string | null, limit?: number): Promise<OrderPage>;
  createOrder(input: CreateOrderInput): Promise<Order>;
  /** The customer paid in person, by cash or on the shop's own card machine (DAN-75). */
  markOrderPaid(id: string): Promise<Order>;
  /** Owner only: an order marked as paid in person was not paid after all. */
  markOrderUnpaid(id: string): Promise<Order>;
  /** One order, wherever it is: on the board, finished long ago, or cancelled. */
  getOrder(id: string): Promise<Order>;
  /** Owner only: changes an order's details or items. Recorded for good. */
  editOrder(id: string, input: OrderEditInput): Promise<Order>;
  /** Owner only: moves a ticket to any column, back included. Recorded for good. */
  moveOrderTo(id: string, column: string): Promise<Order>;
  /** Owner only: the record of the owner's changes to one order, oldest first. */
  getOrderEdits(orderId: string): Promise<OrderEdit[]>;
  /** Owner only: calls an order off for good, a completed one included. A card payment is refunded in full. */
  cancelOrder(id: string): Promise<Order>;
  /** Owner only (DAN-131): turns down an order still new, cancelled and a card payment refunded in full. */
  rejectOrder(id: string): Promise<Order>;
  updateOrder(id: string, patch: { status: OrderStatus }): Promise<Order>;
  getCustomers(query?: { phone?: string }): Promise<{ customers: Customer[] }>;
  createCustomer(input: { phone: string; name: string }): Promise<Customer>;
  addStamp(phone: string): Promise<Customer>;
  redeemReward(phone: string): Promise<Customer>;
  getSales(range: SalesRange): Promise<SalesSummary>;
  /** Last week's side of the comparison, for each range (DAN-224). Null: the shop had taken no order by then. */
  getLastWeek(): Promise<Record<SalesRange, SalesLastWeek | null>>;
}

/**
 * Every sign-in is at the Dan cloud. The demo in this browser (`demo`) is
 * gone (DAN-111): a demo shop is a shop in the cloud, and a sign-in a device
 * saved for the old one reads as signed out.
 */
export type SessionMode = "remote";

/**
 * A sign-in at the Dan cloud: the owner's, Dan support's, or a demo shop's
 * visitor's (`staff.role` "demo", DAN-111). It has `home` "cloud", and
 * `serverUrl` and `cloudUrl` are both the cloud's one address with the one
 * token (the names stay, so a sign-in a device saved still reads).
 */
export type Session = {
  mode: SessionMode;
  /** The Dan cloud's one address (https://cloud.dan.partners). */
  serverUrl: string | null;
  token: string | null;
  /** The same address as `serverUrl`. */
  cloudUrl?: string | null;
  /** The same token as `token`. */
  cloudToken?: string | null;
  /** Every shop lives in the Dan cloud (DAN-94). */
  home?: "cloud";
  /** The shop's address name in the cloud (goldendragon), when known. */
  addressName?: string | null;
  /**
   * The shop's own address (https://goldendragon.dan.partners): its ordering
   * site, item photos and Uber's notices. From the cloud's sign-in (DAN-43).
   */
  shopAddress?: string | null;
  shop: Shop;
  staff: Staff;
  /**
   * A support session Dan opened from the admin app (DAN-62): the shop's owner
   * in everything but the owner's own money and legal acts, until `endsAt`.
   * Kept for this browser tab only; never a person's own sign-in.
   */
  support?: { endsAt: string } | null;
};

export type ShopSnapshot = {
  shop: Shop;
  /** The owner's board columns. */
  board: Board;
  /** How the shop takes orders and payment. */
  ordering: OrderingSetup;
  /** The shop's add-ons, in the owner's order. May be empty. */
  addons: Addon[];
  /** The shop's groups of constraints (DAN-69): allergens first, then its own. */
  constraints: ConstraintGroup[];
  categories: Category[];
  items: MenuItem[];
  /** The sets that cannot be made now (DAN-261). */
  shortSets?: ShortSet[];
  orders: Order[];
  customers: Customer[];
};

/** A bank transfer waiting for the shop to see it arrive (held in the Dan cloud). */
export type AwaitingPayment = {
  id: string;
  reference: string;
  customerName: string;
  phone: string;
  fulfilment: Fulfilment;
  table: string | null;
  address: string;
  lines: { number: number; nameEn: string; nameZh: string; qty: number; unitPricePence: number }[];
  totalPence: number;
  createdAt: string;
  expiresAt: string;
  /** Still waiting; its time ran out; or marked not received (DAN-272). Missing from an older cloud, which lists only those that wait. */
  state?: "awaiting" | "expired" | "rejected";
  /** When it ended. Null while it waits. */
  endedAt?: string | null;
};

/**
 * The shop's colour and logo, for its ordering site only (RK, 1 Dec 2026,
 * DAN-92). The dashboard is always in Dan's look. `colour` is `#rrggbb`, or
 * null for Dan's vermilion; `logo` is a path the cloud keeps (`images/<hash>`).
 */
export type Brand = { colour: string | null; logo: string | null };
