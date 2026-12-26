"use client";

import { BASIC_PLAN, type ShopPlan } from "./plans";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { READING_STANDARD, readingScale } from "./reading-size";
import { useRouter } from "next/navigation";
import { DanError, isDanError } from "./errors";
import { pressOnce } from "./press-again";
import { settle, soldOutOn, type GaveBack } from "./back-on-sale";
import { formatPence, fulfilmentLabel, orderLabel } from "./format";
import { copyFor, english, type CopyKey } from "./i18n";
import { historyPage, tellOrderChanged, type OrderHistoryFilter, type OrderPage } from "./history";
import type { OrderEdit, OrderEditInput } from "./order-edit";
import { GraphQLDanClient, orderFields, pingServer, uploadLogo, uploadMenuPhoto, type CourierAction } from "./graphql-client";
import { same } from "./own-changes";
import { shrinkPhoto } from "./photos";
import { expectMine, missedKey, noteBoard, seeOrder, signedInAgain, tellMissed, unseenNew } from "./arrivals";
import { backStep, columnOf, DEFAULT_BOARD, nextAfter, statusAfter, type Board } from "./board";
import type { BankDetails, Opening, OrderingSettings, OrderingSetup, ShopType } from "./ordering";
import { live, type LiveHandle, type LiveStatus } from "./live";
import { onShopStopped, onSignInEnded, tellSignInEnded } from "./sign-in-ended";
import { SUPPORT_END } from "./support";
import { CHECK_SOON_MS, useCloudPing, useLink, type Link } from "./cloud-light";
import { adoptLinkLanguage,
  getServerSnapshot,
  getSnapshot,
  startSupport,
  subscribe,
  writePersisted,
  type Persisted,
} from "./storage";
import type {
  ActivityPage,
  ActivityQuery,
  AwaitingPayment,
  Brand,
  Addon,
  CreateOrderInput,
  Customer,
  DanClient,
  MenuItem,
  MenuItemPatch,
  Order,
  OrderStatus,
  Session,
  ShopPatch,
  SalesLastWeek,
  SalesRange,
  ShopSnapshot,
} from "./types";
import type { Business, BusinessInput } from "./business";
import type { ConstraintGroup, GroupDraft } from "./constraints";
import { afterFetch, newLiveOrders, tellOrder } from "./live-orders";
import { demoSignIn, type CloudSession } from "./cloud";
import { demoInLink, isVisitor, withoutDemo } from "./visitor";
import { queueSound } from "./sound-queue";
import { ensureSamples, getSamples, getServerSamples, isSample, moveSample, paySample, subscribeSamples, updateSample, writeSamples } from "./samples";
import { tellBookings, tellBookingSettings } from "./bookings";
import { tellTimedMenus } from "./timed-menus";
import { tellFloorPlan } from "./floor";
import { exitFullscreen } from "./focus";
import { tellKitchen } from "./kitchen";
import { tellPlan } from "./plan-store";
import { tellPrinting } from "./printers";
import { reloadFor, type ShopEventKind } from "./shop-events";
import { tellTransfers } from "./transfers";
import { followMainAddress, getAddresses } from "./domain";

/** The banner across the top: a new online order, or a bank transfer that has started to wait (DAN-272), worded where it is shown. */
export type Notice = { id: string; href?: string } & (
  | { title: string; detail: string; transfer?: undefined; missed?: undefined }
  | { transfer: Pick<AwaitingPayment, "reference" | "totalPence" | "expiresAt">; missed?: undefined }
  /** How many new orders came while the connection was down (DAN-267). */
  | { missed: number; transfer?: undefined }
);

type ShopContextValue = {
  ready: boolean;
  persisted: Persisted;
  snapshot: ShopSnapshot | null;
  /** The shop's last load failed, with why. The light in the corner counts it as not connected. */
  remoteError: string | null;
  /** Dan has stopped the shop (DAN-211, text 64): the device stays signed in and says so in place of the shop, until the cloud answers it again. */
  stopped: boolean;
  /** Ordinary calls work but the live connection has not been open for 30 seconds: this network blocks live updates (DAN-266). */
  liveBlocked: boolean;
  /** The Dan cloud light (DAN-94, DAN-154): connected, or for how long it has not been. */
  cloud: Link;
  notice: Notice | null;
  /** Shows the banner, for the usual few seconds. */
  tellNotice: (notice: Notice) => void;
  dismissNotice: () => void;
  /** Opens a sign-in the Dan cloud gave (email and password, an invite, a reset link). */
  adoptCloudSession: (cloud: CloudSession) => Promise<void>;
  /** Opens a support session Dan started from the admin app, in this tab only (DAN-62). */
  adoptSupportSession: (cloud: CloudSession, endsAt: string) => Promise<void>;
  /** Owner only: adds, removes and arranges items and categories. */
  editMenu: <T>(work: (client: DanClient) => Promise<T>) => Promise<T>;
  /** The shop's activity log (DAN-44), newest first, a page at a time. Not a demo's visitor's. */
  loadActivity: (query: ActivityQuery) => Promise<ActivityPage>;
  /** Owner only: the shop's name, address and phone. */
  saveShop: (patch: ShopPatch) => Promise<void>;
  /** Owner only: the shop's add-ons, the whole list in order. */
  saveAddons: (addons: Addon[]) => Promise<Addon[]>;
  /** Owner only: the shop's groups of constraints (DAN-69), the whole list of its own, and whether and when allergens are asked. */
  saveConstraintGroups: (groups: GroupDraft[]) => Promise<ConstraintGroup[]>;
  /** Signs in to a demo shop's dashboard as a visitor, by its address name (DAN-111). */
  openDemo: (address: string) => Promise<void>;
  /** Signs out; for a demo's visitor, leaves the demo. */
  logout: () => void;
  updateItem: (id: string, patch: MenuItemPatch) => Promise<void>;
  /** The sold out dishes that orders rejected or cancelled here have given back (DAN-211, text 39): `backOnSale` says which are on sale again. */
  gaveBack: GaveBack[];
  /** The owner has read that a dish is on sale again. */
  forgetGaveBack: (id: string) => void;
  /** Owner only, Dan Pro (DAN-138): how many of an item are left. Null takes the count off. */
  setItemRemaining: (id: string, remaining: number | null) => Promise<void>;
  /** Owner only, through the Dan cloud. */
  addItemPhoto: (id: string, file: Blob) => Promise<void>;
  /** The shop's colour and logo for its ordering site (DAN-92). Null: a cloud from before them. */
  loadBrand: () => Promise<Brand | null>;
  /** Who runs the shop (DAN-312). Null until the owner has said, and for a demo. */
  loadBusiness: () => Promise<Business | null>;
  /** Owner only: all of it at once. */
  saveBusiness: (input: BusinessInput) => Promise<Business>;
  /** The shop's plan, Dan Basic or Dan Pro (DAN-109). */
  loadPlan: () => Promise<ShopPlan>;
  /** Closes the notice about a change of plan, on every device (DAN-211, text 47). */
  closePlanNotice: () => Promise<ShopPlan>;
  /** Owner only. Null: back to Dan's vermilion. */
  setBrandColour: (colour: string | null) => Promise<Brand>;
  /** Owner only, through the Dan cloud: the logo, kept as an item photo is. */
  uploadLogo: (file: Blob) => Promise<Brand>;
  /** Owner only. */
  removeLogo: () => Promise<Brand>;
  /** Owner only: how the shop takes orders and payment (and its bank details). */
  saveOrdering: (settings: OrderingSettings, bank?: BankDetails | null) => Promise<OrderingSetup>;
  /** Owner only. The kind of shop, and nothing else (DAN-143). */
  setShopType: (type: ShopType) => Promise<ShopType>;
  /** The set-up chose the kind of shop, and the cloud answered with the settings it starts with: held here at once, before the shop is read again (DAN-211, text 36). */
  shopTypeApplied: (type: ShopType, settings: OrderingSettings) => void;
  /** Owner only: opens or closes the shop (DAN-88). */
  setOpen: (open: boolean) => Promise<Opening>;
  /** Owner only: whether customers see the estimated wait on their order's page (DAN-58). Saved at once. */
  setShowWait: (show: boolean) => Promise<boolean>;
  /** Owner only: whether a table that pays at the counter pays at the end, or before the shop starts (DAN-239). Saved at once. */
  setTablePaysAtEnd: (atEnd: boolean) => Promise<boolean>;
  removeItemPhoto: (id: string) => Promise<void>;
  placeOrder: (input: CreateOrderInput) => Promise<Order>;
  /** One order, wherever it is (the board has only the latest). */
  loadOrder: (id: string) => Promise<Order>;
  /** Owner only: changes an order's details or items. Recorded for good. */
  editOrder: (id: string, input: OrderEditInput) => Promise<Order>;
  /** Owner only: the difference on a changed, paid order was given back or collected (DAN-273). `differencePence` as it was shown. */
  settleDifference: (id: string, differencePence: number) => Promise<Order>;
  /** Owner only: moves a ticket to any column, back included. Recorded for good. */
  moveOrderTo: (order: Order, column: string) => Promise<Order>;
  /** Owner only: the record of the owner's changes to one order, oldest first. */
  loadOrderEdits: (orderId: string) => Promise<OrderEdit[]>;
  /** Owner only: calls an order off for good. A card payment is refunded in full by the Dan cloud. */
  cancelOrder: (id: string) => Promise<Order>;
  /** Owner only (DAN-131): turns a new order down, a card payment refunded in full. */
  rejectOrder: (id: string) => Promise<Order>;
  /** The customer paid in person, by cash or on the shop's own card machine (DAN-75). */
  /** Paid, with one tap: nothing asks how (DAN-91). */
  markOrderPaid: (id: string) => Promise<Order>;
  /** Owner only: an order marked as paid in person was not paid after all. */
  markOrderUnpaid: (id: string) => Promise<Order>;
  /** The order list: a page of the shop's orders, newest first. */
  loadOrderHistory: (filter: OrderHistoryFilter, before?: string | null) => Promise<OrderPage>;
  /** What last week had taken by this time, for the Sales page to compare with (DAN-224). */
  loadLastWeek: () => Promise<Record<SalesRange, SalesLastWeek | null>>;
  setOrderStatus: (id: string, status: OrderStatus) => Promise<void>;
  /** Moves a ticket to the next column on the owner's board. */
  /** Answers the order as it stands after the move, where the cloud moved it. */
  advanceOrder: (order: Order) => Promise<Order | void>;
  /** Sends a ticket back one column, within the same stage. */
  sendBack: (order: Order) => Promise<void>;
  /** Courier requests and changes to a delivery; cancelling an order. */
  courierAction: (action: CourierAction, id: string) => Promise<void>;
  createCustomer: (input: { phone: string; name: string }) => Promise<Customer>;
  addStamp: (phone: string) => Promise<Customer>;
  redeemReward: (phone: string) => Promise<Customer>;
  /** Tries the cloud again now: its ping, the live channel and the shop's load. */
  retryRemote: () => Promise<void>;
};

const ShopContext = createContext<ShopContextValue | null>(null);

function useReady() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

/**
 * Everything the dashboard shows of the shop, in one go. A demo's visitor
 * gets no stamp cards: the cloud keeps customers from visitors (DAN-105).
 */
async function pullRemote(baseUrl: string, token: string, visitor: boolean): Promise<Omit<ShopSnapshot, "shop">> {
  const client = new GraphQLDanClient(baseUrl, token);
  const [menu, orders, customers, ordering, board, addons, constraints] = await Promise.all([
    client.getMenu(),
    client.getOrders(),
    visitor ? Promise.resolve({ customers: [] }) : client.getCustomers(),
    client.getOrderingSettings(),
    client.getBoard(),
    client.getAddons(),
    client.getConstraintGroups(),
  ]);
  return {
    categories: menu.categories,
    items: menu.items,
    shortSets: menu.shortSets,
    orders: orders.orders,
    customers: customers.customers,
    ordering,
    board,
    addons,
    constraints,
  };
}

/** Where a sign-in's requests go: the Dan cloud's one address, with its token. */
function endpointFor(session: Session | null | undefined): { url: string; token: string } | null {
  if (session?.mode !== "remote" || !session.serverUrl || !session.token) return null;
  return { url: session.serverUrl, token: session.token };
}

/** How often a shop that Dan has stopped is asked for again. */
const STOPPED_ASK_MS = 20_000;

/** How long ordinary calls may work without the live channel before the board says that the network blocks it (DAN-266). */
const LIVE_BLOCKED_AFTER_MS = 30_000;

/** What the Dan cloud's live channel sends about the shop. */
type ShopEvent = { kind: ShopEventKind; order: Order | null };

/** Asked when the live channel opens, with the order fields the cloud knows. */
const shopEvents = () => `subscription ShopEvents { shopEvents { kind order { ${orderFields()} } } }`;

/** What the live channel has told of, so a full fetch does not put an older copy of an order back. */
const liveOrders = newLiveOrders();

/** The board in use, for telling which column a live order entered. */
let boardNow: Board = DEFAULT_BOARD;

/** The orders currently on the board, read outside React. */
let remoteOrders: Order[] = [];
function getRemoteOrders() {
  return remoteOrders;
}

/**
 * The session for a sign-in at the Dan cloud, where every shop lives: the
 * cloud's one address, with one token.
 */
function cloudHome(cloud: CloudSession): Session {
  return {
    mode: "remote",
    home: "cloud",
    addressName: cloud.addressName,
    shopAddress: cloud.shopAddress || null,
    serverUrl: cloud.cloudUrl,
    token: cloud.token,
    cloudUrl: cloud.cloudUrl,
    cloudToken: cloud.token,
    shop: cloud.shop,
    staff: cloud.staff,
  };
}

/** Which demo a visitor's samples are for: the shop's address name. */
function sampleKey(session: Session): string {
  return session.addressName || session.shop.id;
}

export function ShopProvider({ children }: { children: React.ReactNode }) {
  const persisted = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const ready = useReady();
  // The language a link from the website brought is kept, and its mark goes out of the address (DAN-231).
  useEffect(() => adoptLinkLanguage(), []);
  const [remote, setRemote] = useState<ShopSnapshot | null>(null);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [gaveBack, setGaveBack] = useState<GaveBack[]>([]);
  // The menu has changed since: a dish that is sold out again is not told of any more.
  const settled = remote ? settle(gaveBack, remote.items) : gaveBack;
  if (settled !== gaveBack) setGaveBack(settled);

  const session = ready ? persisted.session : null;

  /*
   * The corner's light (DAN-94, DAN-154): connected while the cloud answers
   * its ping, the live channel is open and the last load worked. A tap on
   * Disconnected asks all three again at once.
   */
  const [pingAgain, setPingAgain] = useState(0);
  const ping = useCloudPing(session, pingAgain);
  const signInKey = session?.mode === "remote" && session.serverUrl && session.token ? `${session.serverUrl} ${session.token}` : null;
  const [liveNow, setLiveNow] = useState<{ key: string; status: LiveStatus } | null>(null);
  const liveOpen = signInKey !== null && liveNow?.key === signInKey && liveNow.status === "live";
  const cloud = useLink(signInKey, ping === true && liveOpen && remoteError === null);
  const liveChannel = useRef<LiveHandle | null>(null);

  /** The shop leaves this page with its sign-in, and what was told of its dishes too: the next sign-in starts without it (DAN-211, text 39). */
  const dropShop = useCallback(() => {
    setRemote(null);
    setGaveBack([]);
  }, []);

  /** Saves a sign-in and loads the shop it is for. */
  const openSession = useCallback(async (next: Session) => {
    if (!next.serverUrl || !next.token) throw new Error("Sign in first.");
    // Back in the shop whose sign-in had ended here: the orders that came meanwhile are to be heard (DAN-256).
    if (getSnapshot().signedOut === next.shop.id) signedInAgain();
    writePersisted({ session: next, signedOut: null });
    setGaveBack([]);
    const loaded = await pullRemote(next.serverUrl, next.token, isVisitor(next));
    boardNow = loaded.board;
    noteBoard(loaded.orders, loaded.board);
    // A demo's visitor finds three sample orders on the board, in this tab only (DAN-111).
    if (isVisitor(next)) ensureSamples(sampleKey(next), loaded.items, loaded.board);
    setRemote({ ...loaded, shop: next.shop });
    setRemoteError(null);
  }, []);

  /** Opens a sign-in at the cloud's one address. */
  const openCloudSession = useCallback((signedIn: CloudSession) => openSession(cloudHome(signedIn)), [openSession]);

  /*
   * The cloud no longer takes a sign-in (DAN-256): a new password, its 30
   * days, or signed out elsewhere. Whatever was asked, the staff are told at
   * once: this device leaves the shop, and the sign-in page says why. Dan's
   * support session ends on its own page. A demo's visitor has no password to
   * give, so they are signed in to the demo again where they are.
   */
  const router = useRouter();
  useEffect(
    () =>
      onSignInEnded((token) => {
        const ended = getSnapshot().session;
        // An answer about an earlier sign-in says nothing of this one.
        if (!ended || ended.token !== token) return;
        if (isVisitor(ended)) {
          void visitAgain(ended, openCloudSession, () => {
            writePersisted({ session: null });
            dropShop();
          });
          return;
        }
        if (ended.support) {
          router.replace(SUPPORT_END);
          return;
        }
        writePersisted({ session: null, signedOut: ended.shop.id });
        dropShop();
        // Heard as it leaves (DAN-211, text 73): everybody is cooking, and the shop closes by itself five minutes on. Once for the device, and not where the sound is muted or not allowed yet.
        if (!getSnapshot().soundMuted) queueSound(`signed-out ${token}`);
      }),
    [dropShop, openCloudSession, router],
  );

  /*
   * A break in the line, for telling what came in it (DAN-267): `loaded` once this sign-in's shop has been loaded here, since
   * the first load of a page tells nothing; `gap` from when the live channel closes or a load fails until a load has worked
   * with the channel open again.
   */
  const line = useRef({ key: "", loaded: false, gap: false, live: false });
  // Dan has stopped the shop of this sign-in (DAN-211, text 64). Whatever was asked says so; a load that works again takes it back.
  const [stoppedFor, setStoppedFor] = useState<string | null>(null);
  useEffect(
    () =>
      onShopStopped((token) => {
        const now = getSnapshot().session;
        if (now?.token === token && now.serverUrl) setStoppedFor(`${now.serverUrl} ${token}`);
      }),
    [],
  );
  const stopped = signInKey !== null && stoppedFor === signInKey;

  /*
   * The shop's name, address and phone as the cloud has them now (DAN-211,
   * text 35): read with every load and at every change of the settings, not
   * kept from the sign-in, so a device signed in weeks ago does not show, or
   * save back, what another device has since changed.
   */
  const loadShop = useCallback(async () => {
    const asked = getSnapshot().session;
    const end = endpointFor(asked);
    if (!asked || !end) return;
    const ping = await pingServer(end.url, fetch, end.token).catch(() => null);
    const now = getSnapshot().session;
    if (!ping || !now || now.token !== asked.token || same(now.shop, ping.shop)) return;
    writePersisted({ session: { ...now, shop: ping.shop } });
    setRemote((snapshot) => (snapshot ? { ...snapshot, shop: ping.shop } : snapshot));
  }, []);

  const refreshRemote = useCallback(async () => {
    const current = getSnapshot().session;
    const end = endpointFor(current);
    if (!current || !end) return;
    void loadShop();
    const key = `${end.url} ${end.token}`;
    if (line.current.key !== key) line.current = { key, loaded: false, gap: false, live: false };
    const tale = line.current;
    try {
      const startedAt = liveOrders.tick;
      const visitor = isVisitor(current);
      const next = await pullRemote(end.url, end.token, visitor);
      if (visitor) ensureSamples(sampleKey(current), next.items, next.board);
      // A change the live channel brought while this was on its way is newer than what it fetched.
      next.orders = afterFetch(liveOrders, next.orders, startedAt);
      remoteOrders = next.orders;
      boardNow = next.board;
      // After a break in the line, the orders in New that this device has never shown are news: one banner and one sound for all of them (DAN-267).
      const missed = tale.loaded && tale.gap ? unseenNew(next.orders, next.board) : [];
      // Anything else a load brings is noted, never sounded: a refresh replays nothing.
      noteBoard(next.orders, next.board);
      tale.loaded = true;
      if (tale.live) tale.gap = false;
      if (missed.length > 0) {
        setNotice({ id: missedKey(missed), missed: missed.length, href: "/shop/orders" });
        tellMissed(missed);
      }
      setRemote({ ...next, shop: getSnapshot().session?.shop ?? current.shop });
      setRemoteError(null);
      setStoppedFor(null);
    } catch (error) {
      tale.gap = true;
      // The sign-in has ended, and whoever is here has been told (onSignInEnded).
      if (isDanError(error) && error.code === "unauthorized") return;
      setRemoteError(error instanceof Error ? error.message : english("serverDown"));
      throw error;
    }
  }, [loadShop]);

  /*
   * The shop's live channel at the Dan cloud. Each (re)connection fetches
   * everything once, so nothing is missed while it was down. After that, an
   * order change arrives in full and is put on the board; a menu, stamp card
   * or settings notice fetches just that part, and a floor plan or table
   * notice only tells the Floor plan pages, and a booking notice what shows
   * bookings (`reloadFor`). Nothing polls. The cloud ending the channel is
   * never the end of it: it is opened again, or the sign-in has ended (DAN-256).
   */
  const liveMode = session?.mode;
  const liveServer = session?.serverUrl;
  const liveToken = session?.token;
  useEffect(() => {
    if (!ready || liveMode !== "remote" || !liveServer || !liveToken) return;
    const serverUrl = liveServer;
    const token = liveToken;
    const client = new GraphQLDanClient(serverUrl, token);
    const key = `${serverUrl} ${token}`;
    const seen = new Set<string>();
    let first = true;
    /** The groups of constraints: what an item can carry, and what customers confirm. */
    const loadConstraints = () =>
      void client
        .getConstraintGroups()
        .then((constraints) => setRemote((current) => (current ? { ...current, constraints } : current)))
        .catch(() => undefined);
    /**
     * The shop's main address, from the cloud (DAN-258): the one kept with the
     * sign-in is only a copy, and the cards, the side menu's code and the links
     * on every open device follow it. Owners only: a demo's visitor and staff
     * keep the address they signed in with.
     */
    const followAddresses = () => {
      const now = getSnapshot().session;
      if (!now?.cloudUrl || !now.cloudToken || isVisitor(now)) return;
      void getAddresses(now.cloudUrl, now.cloudToken)
        .then((addresses) => {
          const kept = getSnapshot();
          // Another shop signed in meanwhile: its address is not this one's.
          if (kept.session?.cloudToken !== now.cloudToken) return;
          const patch = followMainAddress(kept, addresses);
          if (patch) writePersisted(patch);
        })
        .catch(() => undefined);
    };
    const stop = live<{ shopEvents: ShopEvent }>({
      base: serverUrl,
      payload: { token },
      query: shopEvents(),
      endless: true,
      onOpen: () => {
        followAddresses();
        // The floor plan and the kitchen's stations may have changed while the channel was closed (DAN-81, DAN-133).
        tellFloorPlan();
        tellKitchen();
        tellBookings();
        tellBookingSettings();
        void refreshRemote()
          .then(() => {
            // Orders already on the board when the channel opens are not news.
            if (first) for (const order of getRemoteOrders()) seen.add(order.id);
            first = false;
          })
          .catch(() => undefined);
      },
      // Told by the light in the corner, not a notice across the top (RK, 14 Dec 2026, DAN-154).
      onStatus: (status) => {
        // The channel has closed: what comes until it is open again and the shop is loaded came in a gap (DAN-267).
        if (line.current.key !== key) line.current = { key, loaded: false, gap: false, live: false };
        if (status !== "live" && line.current.live) line.current.gap = true;
        line.current.live = status === "live";
        setLiveNow({ key, status });
      },
      onRefused: (code) => {
        if (code === "unauthorized") tellSignInEnded(token);
      },
      onData: ({ shopEvents: event }) => {
        const what = reloadFor(event.kind);
        if (what === "order" && event.order) {
          const order = event.order;
          tellOrder(liveOrders, order);
          seeOrder(order, boardNow);
          setRemote((current) => {
            if (!current) return current;
            const others = current.orders.filter((entry) => entry.id !== order.id);
            return { ...current, orders: [order, ...others] };
          });
          const say = (key: CopyKey) => copyFor(getSnapshot().locale === "zh-Hant" ? "zh-Hant" : "en", key);
          if (order.source === "online" && order.status === "new" && !seen.has(order.id)) {
            setNotice({
              id: order.id,
              // In the language on the screen (DAN-211, text 56): 自取, 外送, 堂食.
              title: orderLabel(order.number, say("numberWaiting")),
              detail: `${fulfilmentLabel(order, say)} · ${formatPence(order.totalPence)}`,
              href: `/shop/orders/${order.id}`,
            });
          }
          // One paid by bank transfer has left the list of those that wait, wherever Paid was pressed (DAN-272).
          if (!seen.has(order.id) && order.payment?.method === "bank_transfer") tellTransfers();
          seen.add(order.id);
        } else if (what === "menu") {
          // The menus by time of day are told with the menu (DAN-166): what is served is read again.
          tellTimedMenus();
          void client.getMenu().then((menu) => setRemote((current) => (current ? { ...current, ...menu } : current))).catch(() => undefined);
          // Add-ons are told with the menu: every tablet follows the owner's change at once.
          void client
            .getAddons()
            .then((addons) => setRemote((current) => (current ? { ...current, addons } : current)))
            .catch(() => undefined);
          // What an e-commerce shop has on sale decides whether its customers check allergens (DAN-199).
          loadConstraints();
        } else if (what === "customers") {
          // Stamp cards are the owner's: a demo's visitor has none (DAN-105).
          if (isVisitor(getSnapshot().session)) return;
          void client
            .getCustomers()
            .then(({ customers }) => setRemote((current) => (current ? { ...current, customers } : current)))
            .catch(() => undefined);
        } else if (what === "settings") {
          // The kitchen's stations or its delay (DAN-133): every kitchen screen and the board's progress load again.
          tellKitchen();
          // Table bookings and the shop's own details follow every device's change (DAN-211, text 35).
          tellBookingSettings();
          void loadShop();
          // The addresses, the plan or an own domain changed, or an own main address stopped or came back (DAN-258).
          followAddresses();
          // Dan changed the plan, or its notice was closed on another device: every page reads it again (DAN-211, text 47).
          tellPlan();
          void client
            .getOrderingSettings()
            .then((ordering) => setRemote((current) => (current ? { ...current, ordering } : current)))
            .catch(() => undefined);
          void client
            .getBoard()
            .then((board) => {
              boardNow = board;
              setRemote((current) => (current ? { ...current, board } : current));
            })
            .catch(() => undefined);
          loadConstraints();
        } else if (what === "printing") {
          // A printer came or went, or a ticket printed or did not (DAN-129): the strip and the Printers page load again.
          tellPrinting();
        } else if (what === "floor") {
          // The floor plan or one of its tables changed (DAN-81, DAN-130): every Floor plan page loads it again, and nothing else.
          tellFloorPlan();
        } else if (what === "bookings") {
          // A booking was made, changed, seated, cancelled or seen (DAN-157): the Bookings page, the floor plan and the unseen count load again.
          tellBookings();
        } else if (what === "transfers") {
          // A bank transfer has started to wait, or has ended (DAN-272): the list, the number beside Orders and the floor plan read it again.
          tellTransfers();
        } else {
          tellFloorPlan();
          tellBookings();
          tellTimedMenus();
          void refreshRemote().catch(() => undefined);
        }
      },
    });
    liveChannel.current = stop;
    return () => {
      stop();
      if (liveChannel.current === stop) liveChannel.current = null;
    };
  }, [ready, liveMode, liveServer, liveToken, refreshRemote, loadShop]);

  // A stopped shop is asked for again every 20 seconds: when Dan restores it, the board is back without signing in anew (DAN-211, text 64).
  useEffect(() => {
    if (!stopped) return;
    const timer = window.setInterval(() => void refreshRemote().catch(() => undefined), STOPPED_ASK_MS);
    return () => window.clearInterval(timer);
  }, [stopped, refreshRemote]);

  // The shop loads once at the start without waiting for the live channel: a network that blocks live connections still shows the board (DAN-266).
  useEffect(() => {
    if (!ready || !signInKey) return;
    const timer = window.setTimeout(() => void refreshRemote().catch(() => undefined), 0);
    return () => window.clearTimeout(timer);
  }, [ready, signInKey, refreshRemote]);

  // Back in view after sleep: a live connection that went silent meanwhile is dropped and opened again (DAN-266).
  useEffect(() => {
    const seen = () => {
      if (document.visibilityState === "visible") liveChannel.current?.check();
    };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, []);

  // The cloud answers ordinary calls and the live channel is not open: once that has lasted 30 seconds, the board says so (DAN-266).
  const blockedNow = signInKey !== null && ping === true && !liveOpen;
  const [blockedFor, setBlockedFor] = useState<string | null>(null);
  useEffect(() => {
    if (!blockedNow) return;
    const timer = window.setTimeout(() => setBlockedFor(signInKey), LIVE_BLOCKED_AFTER_MS);
    return () => {
      window.clearTimeout(timer);
      setBlockedFor(null);
    };
  }, [blockedNow, signInKey]);
  const liveBlocked = blockedNow && blockedFor === signInKey;

  // A load that failed while the cloud is otherwise there is tried again every few seconds: while the live channel is open, or the ordinary ping answers (DAN-266).
  useEffect(() => {
    if (!remoteError || !(liveOpen || ping === true)) return;
    const timer = window.setInterval(() => void refreshRemote().catch(() => undefined), CHECK_SOON_MS);
    return () => window.clearInterval(timer);
  }, [remoteError, liveOpen, ping, refreshRemote]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    document.documentElement.dataset.dan = "ready";
    return () => {
      delete document.documentElement.dataset.dan;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    document.documentElement.lang = persisted.locale === "zh-Hant" ? "zh-Hant" : "en";
  }, [ready, persisted.locale]);

  // Reading size (DAN-184): the size every rem in the dashboard is measured from, set on the page's root.
  // Before the browser paints, so a page never shows at one size and then jumps to another.
  useLayoutEffect(() => {
    if (!ready) return;
    document.documentElement.style.fontSize = persisted.readingSize === READING_STANDARD ? "" : `${readingScale(persisted.readingSize)}%`;
  }, [ready, persisted.readingSize]);

  /*
   * A demo's visitor sees the shop's real orders and, in this tab only, three
   * sample orders made from its menu (DAN-111). The cloud never sees them.
   */
  const samples = useSyncExternalStore(subscribeSamples, getSamples, getServerSamples);
  const visitorSamples = session && isVisitor(session) && samples?.address === sampleKey(session) ? samples.orders : null;
  const snapshot = useMemo<ShopSnapshot | null>(() => {
    if (session?.mode !== "remote" || !remote) return null;
    return visitorSamples?.length ? { ...remote, orders: [...remote.orders, ...visitorSamples] } : remote;
  }, [remote, session?.mode, visitorSamples]);

  const value = useMemo<ShopContextValue>(() => {
    /*
     * Once the cloud has answered a change, the change has worked (DAN-211, text 66). The shop is read again, but a read that
     * fails just then is not the change failing: nothing is said in that place, the light in the corner shows the line, and the
     * page reads again by itself every few seconds until it can.
     */
    const reread = () => refreshRemote().catch(() => undefined);
    /** The order as the cloud answered a change with, on the board at once: right even before the next read works. */
    const showOrder = (order: Order) => {
      tellOrder(liveOrders, order);
      setRemote((current) => (current ? { ...current, orders: [order, ...current.orders.filter((entry) => entry.id !== order.id)] } : current));
      return order;
    };
    /** The same for a stamp card. */
    const showCustomer = (customer: Customer) => {
      setRemote((current) => (current ? { ...current, customers: [customer, ...current.customers.filter((entry) => entry.id !== customer.id)] } : current));
      return customer;
    };
    /** And for an item of the menu. */
    const showItem = (item: MenuItem) => {
      setRemote((current) => (current ? { ...current, items: current.items.map((entry) => (entry.id === item.id ? { ...entry, ...item } : entry)) } : current));
      return item;
    };
    /** Turns an order down, and notes what was sold out before that: the cloud puts its portions back. */
    const turnDown = async (work: (client: GraphQLDanClient) => Promise<Order>) => {
      const end = endpointFor(getSnapshot().session);
      if (!end) throw new Error("Sign in first.");
      const before = snapshot?.items ?? [];
      const order = showOrder(await work(new GraphQLDanClient(end.url, end.token)));
      const ids = soldOutOn(order, before);
      if (ids.length > 0) setGaveBack((current) => [...current.filter((entry) => !ids.includes(entry.id)), ...ids.map((id) => ({ id, known: false }))]);
      await reread();
      // The menu has been read since: what is sold out now stayed so.
      if (ids.length > 0) setGaveBack((current) => current.map((entry) => (ids.includes(entry.id) ? { ...entry, known: true } : entry)));
      return order;
    };
    return {
      ready,
      persisted,
      snapshot,
      remoteError,
      stopped,
      liveBlocked,
      cloud,
      notice,
      tellNotice: setNotice,
      dismissNotice: () => setNotice(null),
      gaveBack,
      forgetGaveBack: (id) => setGaveBack((current) => current.filter((entry) => entry.id !== id)),
      async adoptCloudSession(signedIn) {
        await openCloudSession(signedIn);
      },
      async adoptSupportSession(signedIn, endsAt) {
        // From here this tab saves to itself: the device's own sign-in is untouched.
        startSupport(cloudHome(signedIn), endsAt);
        dropShop();
        await openCloudSession(signedIn);
      },
      async editMenu(work) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const result = await work(new GraphQLDanClient(end.url, end.token));
        await reread();
        return result;
      },
      async loadActivity(query) {
        // The activity log is the owner's: the cloud refuses a visitor's (DAN-105).
        if (isVisitor(getSnapshot().session)) return { entries: [], more: false };
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        return new GraphQLDanClient(end.url, end.token).getActivity(query);
      },
      async saveAddons(addons) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const saved = await new GraphQLDanClient(end.url, end.token).updateAddons(addons);
        setRemote((current) => (current ? { ...current, addons: saved } : current));
        return saved;
      },
      async saveConstraintGroups(groups) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const client = new GraphQLDanClient(end.url, end.token);
        const saved = await client.saveConstraintGroups(groups);
        // A group or entry that went is off every item.
        const menu = await client.getMenu();
        setRemote((current) => (current ? { ...current, constraints: saved, ...menu } : current));
        return saved;
      },
      async saveShop(patch) {
        const current = getSnapshot().session;
        const end = endpointFor(current);
        if (!current || !end) throw new Error("Sign in first.");
        const saved = await new GraphQLDanClient(end.url, end.token).updateShop(patch);
        writePersisted({ session: { ...current, shop: saved } });
        // The phone number can be what kept the shop from opening (DAN-273). Saved all the same when that cannot be read now.
        const waysReady = await new GraphQLDanClient(end.url, end.token).getWaysReady().catch(() => null);
        setRemote((snapshot) => (snapshot ? { ...snapshot, shop: saved, ordering: { ...snapshot.ordering, waysReady: waysReady ?? snapshot.ordering.waysReady } } : snapshot));
      },
      async openDemo(address) {
        const signedIn = await demoSignIn(address);
        // A new visit starts with its own samples.
        writeSamples(null);
        dropShop();
        setRemoteError(null);
        setNotice(null);
        await openCloudSession(signedIn);
      },
      logout() {
        const end = endpointFor(getSnapshot().session);
        if (end) void new GraphQLDanClient(end.url, end.token).logout().catch(() => undefined);
        // Signing out also unlocks the tablet (and gives back the screen focus mode filled, DAN-178), and leaving a demo takes its samples away.
        exitFullscreen();
        writePersisted({ session: null, focus: null });
        writeSamples(null);
        dropShop();
      },
      async updateItem(id, patch) {
        const end = endpointFor(getSnapshot().session);
        if (!end) return;
        const saved = await new GraphQLDanClient(end.url, end.token).updateMenuItem(id, patch);
        setRemote((current) => (current ? { ...current, items: current.items.map((item) => (item.id === id ? { ...item, ...saved } : item)) } : current));
        // It is saved: a menu that could not be read again just now does not undo it, and the light in the corner says so (DAN-211, text 39).
        await reread();
      },
      async setItemRemaining(id, remaining) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        showItem(await new GraphQLDanClient(end.url, end.token).setItemRemaining(id, remaining));
        await reread();
      },
      async saveOrdering(settings, bank) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const client = new GraphQLDanClient(end.url, end.token);
        const saved = await client.updateOrderingSettings(settings, bank);
        // What is on, and how it is paid, decides whether customers can order (DAN-220). Saved all the same when it cannot be read now: then nothing is said until it is.
        const waysReady = await client.getWaysReady().catch(() => undefined);
        // Saving the settings says nothing about open or closed, the wait, when a table pays or the kind of shop: keep what is known.
        setRemote((current) =>
          current
            ? {
                ...current,
                ordering: {
                  ...saved,
                  opening: current.ordering.opening,
                  showWait: current.ordering.showWait,
                  tablePaysAtEnd: current.ordering.tablePaysAtEnd,
                  shopType: current.ordering.shopType,
                  waysReady,
                },
              }
            : current,
        );
        return saved;
      },
      async setShopType(type) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const client = new GraphQLDanClient(end.url, end.token);
        const shopType = await client.setShopType(type);
        // Whether the shop needs a phone number to open goes by its kind (DAN-273).
        const waysReady = await client.getWaysReady().catch(() => null);
        // Whether customers check allergens can change with the kind (DAN-199). Saved all the same when they cannot be read now.
        const constraints = await client.getConstraintGroups().catch(() => null);
        setRemote((current) => (current ? { ...current, ordering: { ...current.ordering, shopType, waysReady: waysReady ?? current.ordering.waysReady }, constraints: constraints ?? current.constraints } : current));
        return shopType;
      },
      shopTypeApplied(type, settings) {
        setRemote((current) => (current ? { ...current, ordering: { ...current.ordering, settings, shopType: type } } : current));
      },
      async setOpen(open) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const opening = await new GraphQLDanClient(end.url, end.token).setOpen(open);
        setRemote((current) => (current ? { ...current, ordering: { ...current.ordering, opening } } : current));
        return opening;
      },
      async setShowWait(show) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const showWait = await new GraphQLDanClient(end.url, end.token).setShowWait(show);
        setRemote((current) => (current ? { ...current, ordering: { ...current.ordering, showWait } } : current));
        return showWait;
      },
      async setTablePaysAtEnd(atEnd) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const tablePaysAtEnd = await new GraphQLDanClient(end.url, end.token).setTablePaysAtEnd(atEnd);
        setRemote((current) => (current ? { ...current, ordering: { ...current.ordering, tablePaysAtEnd } } : current));
        return tablePaysAtEnd;
      },
      async addItemPhoto(id, file) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const photo = await uploadMenuPhoto(end.url, end.token, id, await shrinkPhoto(file));
        // Shown at once; every other device has it with the menu notice.
        setRemote((snapshot) =>
          snapshot ? { ...snapshot, items: snapshot.items.map((item) => (item.id === id ? { ...item, photo } : item)) } : snapshot,
        );
      },
      async loadBrand() {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        return new GraphQLDanClient(end.url, end.token).getBrand();
      },
      async loadBusiness() {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        return new GraphQLDanClient(end.url, end.token).getBusiness();
      },
      async saveBusiness(input) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const client = new GraphQLDanClient(end.url, end.token);
        const saved = await client.saveBusiness(input);
        // The list of what is left goes by it. Saved all the same when that cannot be read now.
        const waysReady = await client.getWaysReady().catch(() => null);
        setRemote((current) => (current ? { ...current, ordering: { ...current.ordering, waysReady: waysReady ?? current.ordering.waysReady } } : current));
        return saved;
      },
      async loadPlan() {
        const end = endpointFor(getSnapshot().session);
        // No cloud to ask: Dan Basic, as before plans.
        if (!end) return BASIC_PLAN;
        return new GraphQLDanClient(end.url, end.token).getPlan();
      },
      async closePlanNotice() {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        return new GraphQLDanClient(end.url, end.token).closePlanNotice();
      },
      async setBrandColour(colour) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        return new GraphQLDanClient(end.url, end.token).setBrandColour(colour);
      },
      async uploadLogo(file) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const logo = await uploadLogo(end.url, end.token, await shrinkPhoto(file));
        const now = await new GraphQLDanClient(end.url, end.token).getBrand();
        return now ?? { colour: null, logo };
      },
      async removeLogo() {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        return new GraphQLDanClient(end.url, end.token).removeBrandLogo();
      },
      async removeItemPhoto(id) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        showItem(await new GraphQLDanClient(end.url, end.token).removeMenuItemPhoto(id));
        await reread();
      },
      async placeOrder(input) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const order = showOrder(await new GraphQLDanClient(end.url, end.token).createOrder(input));
        // The order is placed: a board that could not be read again just now does not undo it, and the light in the corner says so (DAN-257).
        await reread();
        return order;
      },
      async loadOrder(id) {
        if (isSample(id)) {
          const found = getSamples()?.orders.find((entry) => entry.id === id);
          if (!found) throw new DanError("not_found", "That order is not here.");
          return found;
        }
        const current = getSnapshot().session;
        const end = endpointFor(current);
        if (!end) throw new Error("Sign in first.");
        return new GraphQLDanClient(end.url, end.token).getOrder(id);
      },
      async editOrder(id, input) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const edited = showOrder(
          await new GraphQLDanClient(end.url, end.token).editOrder(id, input).catch(async (error: unknown) => {
            // This screen was behind (DAN-211, text 87): the order is asked for in the ordinary way, as the live line may be the very thing that is behind.
            if (isDanError(error) && error.code === "edit_conflict") await refreshRemote().catch(() => undefined);
            throw error;
          }),
        );
        await reread();
        return edited;
      },
      async settleDifference(id, differencePence) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        try {
          return await new GraphQLDanClient(end.url, end.token).settleDifference(id, differencePence);
        } finally {
          // Settled, or refused because the order is another by now: either way the page shows it as it stands. A board that cannot be read just now does not undo it.
          await reread();
        }
      },
      async moveOrderTo(order, column) {
        // This tablet's own move is not news to it.
        expectMine(order.id, column);
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        // One press, one key: sent again by itself when the answer was lost (DAN-211, text 38).
        const moved = showOrder(await pressOnce((key) => new GraphQLDanClient(end.url, end.token).moveOrderTo(order.id, column, key)));
        await reread();
        return moved;
      },
      async cancelOrder(id) {
        return turnDown((client) => client.cancelOrder(id));
      },
      async rejectOrder(id) {
        return turnDown((client) => client.rejectOrder(id));
      },
      async markOrderPaid(id) {
        if (isSample(id)) {
          const found = getSamples()?.orders.find((entry) => entry.id === id);
          if (!found) throw new DanError("not_found", "That order is not here.");
          const paid = paySample(found);
          updateSample(paid);
          return paid;
        }
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const paid = showOrder(await new GraphQLDanClient(end.url, end.token).markOrderPaid(id));
        // The list's row takes it, too: an order older than the board's is in no live list (DAN-211, text 67).
        tellOrderChanged(paid);
        await reread();
        return paid;
      },
      async markOrderUnpaid(id) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const due = showOrder(await new GraphQLDanClient(end.url, end.token).markOrderUnpaid(id));
        await reread();
        return due;
      },
      async loadOrderEdits(orderId) {
        const current = getSnapshot().session;
        // The record of changes is the owner's: the cloud refuses a visitor's (DAN-105).
        if (isVisitor(current) || isSample(orderId)) return [];
        const end = endpointFor(current);
        if (!end) throw new Error("Sign in first.");
        return new GraphQLDanClient(end.url, end.token).getOrderEdits(orderId);
      },
      async loadOrderHistory(filter, before) {
        const current = getSnapshot().session;
        // The order list is the owner's (it carries names): a demo's visitor gets the board's orders as a list.
        if (isVisitor(current)) return historyPage(snapshot?.orders ?? [], filter, before);
        const end = endpointFor(current);
        if (!end) throw new Error("Sign in first.");
        // A shop server from before the list: made from the orders the board has.
        return new GraphQLDanClient(end.url, end.token).getOrderHistory(filter, before, undefined, snapshot?.orders ?? []);
      },
      async loadLastWeek() {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        return new GraphQLDanClient(end.url, end.token).getLastWeek();
      },
      async setOrderStatus(id, status) {
        const end = endpointFor(getSnapshot().session);
        if (!end) return;
        showOrder(await new GraphQLDanClient(end.url, end.token).updateOrder(id, { status }));
        await reread();
      },
      async advanceOrder(order) {
        const board = snapshot?.board ?? DEFAULT_BOARD;
        const here = columnOf(board, order);
        const next = here ? nextAfter(board, here.id) : null;
        if (!next) return;
        const status = statusAfter(order, next);
        // This tablet's own move is not news to it.
        expectMine(order.id, next.id);
        if (isSample(order.id)) {
          updateSample(moveSample(order, board, next.id, new Date()));
          return;
        }
        const end = endpointFor(getSnapshot().session);
        if (!end) return;
        // One press, one key: sent again by itself when the answer was lost (DAN-211, text 38).
        const moved = showOrder(await pressOnce((key) => new GraphQLDanClient(end.url, end.token).moveOrder(order.id, next.id, status, key)));
        await reread();
        return moved;
      },
      async sendBack(order) {
        const board = snapshot?.board ?? DEFAULT_BOARD;
        const back = backStep(board, order);
        if (!back) return;
        expectMine(order.id, back.id);
        if (isSample(order.id)) {
          updateSample(moveSample(order, board, back.id, new Date()));
          return;
        }
        const end = endpointFor(getSnapshot().session);
        if (!end) return;
        showOrder(await new GraphQLDanClient(end.url, end.token).moveOrder(order.id, back.id, order.status));
        await reread();
      },
      async courierAction(action, id) {
        const end = endpointFor(getSnapshot().session);
        if (!end) return;
        showOrder(await new GraphQLDanClient(end.url, end.token).courierAction(action, id));
        await reread();
      },
      async createCustomer(input) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const customer = showCustomer(await new GraphQLDanClient(end.url, end.token).createCustomer(input));
        await reread();
        return customer;
      },
      async addStamp(phone) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const customer = showCustomer(await new GraphQLDanClient(end.url, end.token).addStamp(phone));
        await reread();
        return customer;
      },
      async redeemReward(phone) {
        const end = endpointFor(getSnapshot().session);
        if (!end) throw new Error("Sign in first.");
        const customer = showCustomer(await new GraphQLDanClient(end.url, end.token).redeemReward(phone));
        await reread();
        return customer;
      },
      retryRemote() {
        setPingAgain((n) => n + 1);
        liveChannel.current?.reconnect();
        return refreshRemote();
      },
    };
  }, [cloud, dropShop, gaveBack, liveBlocked, stopped, notice, openCloudSession, persisted, ready, refreshRemote, remoteError, snapshot]);

  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop() {
  const value = useContext(ShopContext);
  if (!value) throw new Error("useShop must be used inside ShopProvider");
  return value;
}

/**
 * The demo a link asks to open (the website's Try the demo, a demo's own
 * link): `?demo=pearl-party`, or Takoyaki Party for `?demo=1` (DAN-111).
 */
function demoWanted(): string | null {
  if (typeof window === "undefined") return null;
  return demoInLink(window.location.search);
}

/** The demo this page is signing in to, so a second render does not sign in again. */
let openingDemo: string | null = null;
/** The demo this page's visitor was in is gone: the sign-in page they leave for says that it could not be opened. */
let demoGone = false;
/** How long after a try to go back to a demo that failed before the next. */
const VISIT_AGAIN_MS = 60_000;
let visitAgainFrom = 0;

/**
 * Signs a visitor whose sign-in ended (12 hours, or a busy demo's oldest) in
 * to the same demo again, where they are and with the samples they have
 * moved. Only a demo that is gone sends them away (`gone`).
 */
async function visitAgain(ended: Session, open: (signedIn: CloudSession) => Promise<void>, gone: () => void) {
  if (openingDemo || Date.now() < visitAgainFrom) return;
  openingDemo = ended.addressName ?? "";
  try {
    const signedIn = await demoSignIn(openingDemo);
    // They may have left the demo meanwhile.
    if (getSnapshot().session?.token === ended.token) await open(signedIn);
  } catch (error) {
    visitAgainFrom = Date.now() + VISIT_AGAIN_MS;
    if (isDanError(error) && error.code === "not_a_demo" && getSnapshot().session?.token === ended.token) {
      demoGone = true;
      gone();
    }
  } finally {
    openingDemo = null;
  }
}

/**
 * A demo link was opened by somebody signed in to a shop of their own
 * (DAN-230): they stay in their shop, and one line on the board says why the
 * demo did not open. Only then, and until it is closed or the page is left.
 */
let demoPassedOver = false;
const demoPassedListeners = new Set<() => void>();
function setDemoPassedOver(next: boolean) {
  if (demoPassedOver === next) return;
  demoPassedOver = next;
  demoPassedListeners.forEach((listener) => listener());
}
/** Whether to say that the demo did not open, and the way to close the line. */
export function useDemoPassedOver(): [boolean, () => void] {
  const shown = useSyncExternalStore(
    (listener) => {
      demoPassedListeners.add(listener);
      return () => demoPassedListeners.delete(listener);
    },
    () => demoPassedOver,
    () => false,
  );
  return [shown, () => setDemoPassedOver(false)];
}

export function useSessionRedirect(destination: "home" | "shop") {
  const { ready, persisted, openDemo } = useShop();
  const router = useRouter();
  const session = ready ? persisted.session : null;
  useEffect(() => {
    if (!ready) return;
    if (session) demoGone = false;
    // /shop/orders?demo=pearl-party with nobody signed in opens that demo
    // there, as its visitor; a visitor to another demo moves to it. Someone
    // signed in to a real shop stays signed in.
    const wanted = destination === "home" ? demoWanted() : null;
    if (wanted && (!session || (isVisitor(session) && session.addressName !== wanted))) {
      if (openingDemo === wanted) return;
      openingDemo = wanted;
      openDemo(wanted)
        .catch(() => router.replace("/?demo-failed=1"))
        .finally(() => {
          openingDemo = null;
        });
      return;
    }
    // The demo is open, or a shop's owner stays in their own shop: the mark goes out of the address (DAN-230), so that
    // this tab does not open the demo again by itself once somebody has left it, here or in another tab.
    if (wanted && session && !isVisitor(session)) setDemoPassedOver(true);
    if (wanted && session) window.history.replaceState(window.history.state, "", withoutDemo(window.location.pathname, window.location.search, window.location.hash));
    if (destination === "home" && !session && !openingDemo) router.replace(demoGone ? "/?demo-failed=1" : "/");
    // "Log in" shows a demo's visitor the sign-in page (DAN-230): only a shop's own sign-in goes on to its board.
    if (destination === "shop" && session && !isVisitor(session)) router.replace("/shop/orders");
  }, [destination, ready, router, session, openDemo]);
  return { ready, session };
}
