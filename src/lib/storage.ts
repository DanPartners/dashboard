import { normalizeFocus, type Focus } from "./focus";
import type { Session } from "./types";
import { normalizeReadingSize, READING_STANDARD, type ReadingSize } from "./reading-size";

export type Locale = "en" | "zh-Hant";

export type Persisted = {
  version: 1;
  /** The owner's sign-in to their shop in the Dan cloud, or a demo shop's visitor's (DAN-111). */
  session: Session | null;
  /**
   * The shop whose sign-in ended here without anyone on this device signing
   * out (DAN-256), by its id: the sign-in page says so, until somebody signs
   * in. Null: nobody is waiting to be told.
   */
  signedOut: string | null;
  locale: Locale;
  /**
   * The language was chosen: by hand, or brought by a link from the website
   * (DAN-231). While it is not, the dashboard starts in the device's own.
   */
  localeChosen: boolean;
  /** Focus mode: this tablet locked to one position. */
  focus: Focus | null;
  /** An ordering address somebody typed, from before DAN-258: nobody types one now. Read as null, so one left on a device is ignored and leaves storage with the next save. */
  orderingAddress: string | null;
  /** This device has been told, once, that Dan closes a shop no screen has open for 5 minutes (DAN-211, text 41). */
  keepOpenTold: boolean;
  /** The new-order sound is muted on this device (DAN-93). It is on until muted. */
  soundMuted: boolean;
  /** How this device shows the Orders page: the board, or the list. */
  ordersLayout: "board" | "list";
  /** The board's completed column (Completed) as this device last had it. Null until someone chooses: shown, or on a tablet put away as a strip (DAN-225). */
  completed: "shown" | "hidden" | null;
  /**
   * What is left to finish once customers can order, hidden on this device
   * by its owner (DAN-220): the shop and the step, as `<shop id>:<step>`.
   */
  leftHidden: string | null;
  /**
   * This device prints the orders accepted on it (DAN-107): Accept on the
   * board, a New order moved on from its own page, and a manual order placed
   * here. Off until switched on.
   */
  printOnAccept: boolean;
  /** The kitchen stations this device's Kitchen page shows, by id (DAN-133). None until picked. */
  screenStations: string[];
  /** The side menu as this device last had it: open in full, or folded into a slim rail of icons. Null until someone chooses: open, or on a tablet folded (DAN-225). */
  menu: "open" | "folded" | null;
  /** How large the dashboard's words are on this device (DAN-184). */
  readingSize: ReadingSize;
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
  signedOut: null,
  locale: "en",
  localeChosen: false,
  focus: null,
  orderingAddress: null,
  keepOpenTold: false,
  soundMuted: false,
  ordersLayout: "board",
  completed: null,
  leftHidden: null,
  printOnAccept: false,
  screenStations: [],
  menu: null,
  readingSize: READING_STANDARD,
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

/**
 * The language a link from the website brings (DAN-231): `?lang=zh` or
 * `?lang=en`, as chosen there. Any other value is ignored. Read here only.
 */
export function langInLink(search: string): Locale | null {
  const value = new URLSearchParams(search).get("lang");
  return value === "zh" ? "zh-Hant" : value === "en" ? "en" : null;
}

/**
 * The language of a device that has made no choice (DAN-231): Traditional
 * Chinese, the only Chinese the dashboard has, when its first language is
 * any kind of Chinese (a tag that starts with `zh`, or `yue` for Cantonese);
 * English otherwise. Only the first language counts.
 */
export function deviceLocale(first: string | undefined | null): Locale {
  return /^(zh|yue)(-|_|$)/i.test((first ?? "").trim()) ? "zh-Hant" : "en";
}

/** The language to start in with no choice saved: the link's, then the device's. */
function startLocale(): Locale {
  if (typeof window === "undefined") return "en";
  return langInLink(window.location?.search ?? "") ?? deviceLocale(window.navigator?.languages?.[0] ?? window.navigator?.language);
}

/**
 * Once the page is open: the language a link brought becomes the dashboard's
 * choice when none was made, so the next pages keep it, and the mark goes out
 * of the address, as a demo's does. A choice made by hand always wins.
 */
export function adoptLinkLanguage() {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  if (!params.has("lang")) return;
  const brought = langInLink(window.location.search);
  if (brought && !getSnapshot().localeChosen) writePersisted({ locale: brought, localeChosen: true });
  params.delete("lang");
  const kept = params.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${kept ? `?${kept}` : ""}${window.location.hash}`);
}

/**
 * A sign-in this dashboard can still use (RK, 1 Dec 2026, DAN-94): the
 * owner's sign-in to their shop in the Dan cloud, or a demo shop's visitor's
 * there (DAN-111). A device may still hold one from before: a sign-in to a
 * shop server by its address (no `home`), a staff member's PIN (`counter`),
 * or the demo that ran in this browser (`mode` "demo"). None of them exists
 * any more, so those read as signed out.
 */
function usableSession(session: Session | null | undefined): Session | null {
  if (!session?.shop || !session.staff || (session.staff.role !== "owner" && session.staff.role !== "demo")) return null;
  if (session.mode !== "remote" || session.home !== "cloud" || !session.serverUrl || !session.token) return null;
  return session;
}

/**
 * What the device saved, as this version reads it. Anything it no longer
 * keeps (a shop server's recent addresses, how the device last signed in,
 * the old in-browser demo's shop) is left out, and leaves storage with the
 * next save.
 */
export function normalizePersisted(value: unknown, start: Locale = "en"): Persisted {
  if (!value || typeof value !== "object") return start === "en" ? EMPTY_PERSISTED : { ...EMPTY_PERSISTED, locale: start };
  // Before DAN-225 a device saved `menuCollapsed` and `hideCompleted`: true is a choice, false may only be what nobody had chosen.
  const record = value as Partial<Persisted> & { menuCollapsed?: unknown; hideCompleted?: unknown };
  return {
    version: 1,
    session: usableSession(record.session),
    signedOut: typeof record.signedOut === "string" && record.signedOut.length <= 200 ? record.signedOut : null,
    // A saved Chinese can only have been chosen. A saved English from before DAN-231 may be what nobody chose: the device's language decides.
    locale: isLocale(record.locale) && (record.localeChosen === true || record.locale === "zh-Hant") ? record.locale : start,
    localeChosen: record.localeChosen === true || record.locale === "zh-Hant",
    focus: normalizeFocus(record.focus),
    // A typed address from before is ignored and cleared: the cards carry the shop's own main address (DAN-258).
    orderingAddress: null,
    keepOpenTold: record.keepOpenTold === true,
    soundMuted: record.soundMuted === true,
    ordersLayout: record.ordersLayout === "list" ? "list" : "board",
    completed: record.completed === "shown" || record.completed === "hidden" ? record.completed : record.hideCompleted === true ? "hidden" : null,
    leftHidden: typeof record.leftHidden === "string" && record.leftHidden.length <= 200 ? record.leftHidden : null,
    printOnAccept: record.printOnAccept === true,
    screenStations: Array.isArray(record.screenStations) ? record.screenStations.filter((id): id is string => typeof id === "string" && id.length <= 64).slice(0, 8) : [],
    menu: record.menu === "open" || record.menu === "folded" ? record.menu : record.menuCollapsed === true ? "folded" : null,
    readingSize: normalizeReadingSize(record.readingSize),
  };
}

function read(): Persisted {
  if (typeof window === "undefined") return EMPTY_PERSISTED;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return normalizePersisted(raw ? (JSON.parse(raw) as unknown) : null, startLocale());
  } catch {
    return normalizePersisted(null, startLocale());
  }
}

export function getSnapshot(): Persisted {
  if (typeof window === "undefined") return EMPTY_PERSISTED;
  if (!cache) cache = read();
  const tab = supportNow();
  if (!tab) return cache;
  // The same object until something changes, as useSyncExternalStore needs.
  // A support tab is never locked to one position, whatever the device is,
  // unless it locked itself; an old lock it saved reads as the new ones do.
  if (!view) view = { ...cache, ...tab.saved, focus: normalizeFocus(tab.saved.focus), version: 1, session: tab.session };
  return view;
}

export function getServerSnapshot(): Persisted {
  return EMPTY_PERSISTED;
}

let followingTabs = false;

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab on this device saved: follow it (preferences, sign-in).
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
