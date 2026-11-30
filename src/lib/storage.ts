import type { SoundPlace } from "./triggers";
import type { DemoState } from "./seed";
import { DEFAULT_THEME, normalizeTheme, type ThemeChoice } from "./theme";
import { normalizeFocus, normalizeStations, type Focus } from "./focus";
import type { Session } from "./types";

export type Locale = "en" | "zh-Hant";

export type Persisted = {
  version: 1;
  session: Session | null;
  recentServers: string[];
  /** The Dan cloud address last used on this device, to fill the sign-in page. */
  lastCloudUrl: string | null;
  /** The shop's address name last signed in to through the cloud, to fill the counter PIN form. */
  lastShopName: string | null;
  /** How this device last signed in: through the Dan cloud, or to a shop server by its address. */
  lastWay: "cloud" | "server" | null;
  locale: Locale;
  demoState: DemoState | null;
  activeOrderId: string | null;
  /** Saved on this device only. A shop-wide theme would need the shop server. */
  theme: ThemeChoice;
  /** Focus mode: this tablet locked to one position. */
  focus: Focus | null;
  /** The kitchen screen's station filter on this tablet: station ids. Empty: all. */
  kitchenStations: string[];
  /** The ordering site address the Tools page last used for table QR codes. */
  orderingAddress: string | null;
  /** Ticket sounds wanted on this device, per place: a view's id, or `counter` for the orders board. */
  sounds: Record<SoundPlace, boolean>;
  /** How this device shows the Orders page: the board, or the list. */
  ordersLayout: "board" | "list";
  /** How this device creates an order: picking from the menu, or the till's keypad. */
  createMode: "menu" | "till";
};

export const STORAGE_KEY = "dan.v1";
/**
 * A support session (DAN-62) lives here, in this tab's own storage: the
 * sign-in and everything the tab saves while it lasts. Nothing of it reaches
 * the device's own storage, so it never replaces a person's sign-in on the
 * same browser, never follows into another tab, and is gone with the tab.
 */
export const SUPPORT_KEY = "dan.support";

export const EMPTY_PERSISTED: Persisted = {
  version: 1,
  session: null,
  recentServers: [],
  lastCloudUrl: null,
  lastShopName: null,
  lastWay: null,
  locale: "en",
  demoState: null,
  activeOrderId: null,
  theme: DEFAULT_THEME,
  focus: null,
  kitchenStations: [],
  orderingAddress: null,
  sounds: {},
  ordersLayout: "board",
  createMode: "menu",
};

const listeners = new Set<() => void>();
/** What the device has saved. */
let cache: Persisted | null = null;
/** This tab's support session and what it has saved, when it is in one. */
type SupportTab = { session: Session; saved: Partial<Persisted> };
let support: SupportTab | null | undefined;
/** What the app sees: the device's, or the support tab's on top of it. */
let view: Persisted | null = null;

function readSupport(): SupportTab | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SUPPORT_KEY);
    if (!raw) return null;
    const found = JSON.parse(raw) as Partial<SupportTab> | null;
    if (!found?.session?.shop || !found.session.staff || !found.session.support?.endsAt) return null;
    return { session: found.session, saved: found.saved && typeof found.saved === "object" ? found.saved : {} };
  } catch {
    return null;
  }
}

function writeSupport(next: SupportTab | null) {
  support = next;
  view = null;
  if (typeof window === "undefined") return;
  try {
    if (next) window.sessionStorage.setItem(SUPPORT_KEY, JSON.stringify(next));
    else window.sessionStorage.removeItem(SUPPORT_KEY);
  } catch {
    // Without tab storage the session lasts until the page is reloaded.
  }
}

function supportNow(): SupportTab | null {
  if (support === undefined) support = readSupport();
  return support;
}

/** This tab is in a support session. */
export function inSupport(): boolean {
  return supportNow() !== null;
}

/** Starts a support session in this tab. The device's own sign-in is untouched. */
export function startSupport(session: Session, endsAt: string) {
  writeSupport({ session: { ...session, support: { endsAt } }, saved: {} });
  emit();
}

function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "zh-Hant";
}

export function normalizePersisted(value: unknown): Persisted {
  if (!value || typeof value !== "object") return EMPTY_PERSISTED;
  const record = value as Partial<Persisted>;
  const demo =
    record.demoState && record.demoState.version === 1 && Array.isArray(record.demoState.items)
      ? record.demoState
      : null;
  return {
    version: 1,
    session: record.session?.shop && record.session.staff ? record.session : null,
    recentServers: Array.isArray(record.recentServers)
      ? record.recentServers.filter((entry): entry is string => typeof entry === "string").slice(0, 5)
      : [],
    lastCloudUrl: typeof record.lastCloudUrl === "string" ? record.lastCloudUrl : null,
    lastShopName: typeof record.lastShopName === "string" && record.lastShopName.length <= 40 ? record.lastShopName : null,
    lastWay: record.lastWay === "cloud" || record.lastWay === "server" ? record.lastWay : null,
    locale: isLocale(record.locale) ? record.locale : "en",
    demoState: demo,
    activeOrderId: typeof record.activeOrderId === "string" ? record.activeOrderId : null,
    theme: normalizeTheme(record.theme),
    focus: normalizeFocus(record.focus),
    kitchenStations: normalizeStations(record.kitchenStations),
    orderingAddress: typeof record.orderingAddress === "string" && record.orderingAddress.length <= 200 ? record.orderingAddress : null,
    sounds: normalizeSounds(record.sounds),
    ordersLayout: record.ordersLayout === "list" ? "list" : "board",
    createMode: record.createMode === "till" ? "till" : "menu",
  };
}

function read(): Persisted {
  if (typeof window === "undefined") return EMPTY_PERSISTED;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_PERSISTED;
    return normalizePersisted(JSON.parse(raw) as unknown);
  } catch {
    return EMPTY_PERSISTED;
  }
}

export function getSnapshot(): Persisted {
  if (typeof window === "undefined") return EMPTY_PERSISTED;
  if (!cache) cache = read();
  const tab = supportNow();
  if (!tab) return cache;
  // The same object until something changes, as useSyncExternalStore needs.
  // A support tab is never locked to one position, whatever the device is.
  if (!view) view = { ...cache, focus: null, ...tab.saved, version: 1, session: tab.session };
  return view;
}

export function getServerSnapshot(): Persisted {
  return EMPTY_PERSISTED;
}

let followingTabs = false;

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab on this device saved: follow it (the demo, preferences, sign-in).
  if (!followingTabs && typeof window !== "undefined") {
    followingTabs = true;
    window.addEventListener("storage", (event) => {
      if (event.key !== STORAGE_KEY) return;
      cache = read();
      view = null;
      emit();
    });
  }
  return () => listeners.delete(listener);
}

function emit() {
  for (const listener of listeners) listener();
}

export function writePersisted(patch: Partial<Persisted>) {
  const tab = supportNow();
  if (tab) {
    // A support tab saves to itself. Signing out ends the session, and the tab is the device's again.
    if ("session" in patch && !patch.session) {
      writeSupport(null);
    } else {
      const { session, ...rest } = patch;
      writeSupport({ session: session ? { ...session, support: tab.session.support } : tab.session, saved: { ...tab.saved, ...rest } });
    }
    emit();
    return;
  }
  const next: Persisted = { ...getSnapshot(), ...patch, version: 1 };
  cache = next;
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }
  emit();
}

export function rememberServer(url: string) {
  const recentServers = [url, ...getSnapshot().recentServers.filter((entry) => entry !== url)].slice(0, 5);
  writePersisted({ recentServers });
}

export function forgetServer(url: string) {
  writePersisted({ recentServers: getSnapshot().recentServers.filter((entry) => entry !== url) });
}

function normalizeSounds(value: unknown): Record<SoundPlace, boolean> {
  if (!value || typeof value !== "object") return {};
  const sounds: Record<SoundPlace, boolean> = {};
  for (const [place, on] of Object.entries(value as Record<string, unknown>).slice(0, 20)) {
    if (/^[a-z0-9_-]{1,32}$/.test(place) && typeof on === "boolean") sounds[place] = on;
  }
  return sounds;
}
