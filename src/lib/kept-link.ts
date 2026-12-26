/**
 * The token of an invite or of a reset link, kept for this tab until the link
 * is used (DAN-269): the page takes it out of the address at once, so a
 * refresh, or a phone that loads the page anew after another app, had nothing
 * left to go on with. With an invite go the names typed so far, the person's
 * own, the shop's and its address. A password is never kept.
 *
 * sessionStorage is the tab's own: another tab has none of it, and it goes
 * when the tab is closed. The joining page and the page for a new password
 * each keep their own.
 */
export type LinkKind = "join" | "reset";

/** What somebody typed on the joining page, to put back after a refresh. Never a password. */
export type TypedNames = { ownerName: string; shopName: string; addressName: string | null };

type Kept = { token: string; typed?: TypedNames };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const keyOf = (kind: LinkKind) => `dan.link.${kind}`;

function tabStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function read(kind: LinkKind, store: Store | null): Kept | null {
  try {
    const kept = JSON.parse(store?.getItem(keyOf(kind)) ?? "null") as Kept | null;
    return kept && typeof kept.token === "string" && /^[0-9a-f]{64}$/.test(kept.token) ? kept : null;
  } catch {
    return null;
  }
}

function write(kind: LinkKind, kept: Kept, store: Store | null) {
  try {
    store?.setItem(keyOf(kind), JSON.stringify(kept));
  } catch {
    // A tab that may keep nothing goes on as before: the link works until the page is loaded again.
  }
}

/**
 * The token the page goes on with: the one in the address when there is one
 * (a link opened anew always wins, and what was typed for another link is not
 * this one's), otherwise the one kept for this tab.
 */
export function linkToUse(kind: LinkKind, fromAddress: string | null, store: Store | null = tabStore()): string | null {
  const kept = read(kind, store);
  if (!fromAddress) return kept?.token ?? null;
  if (kept?.token !== fromAddress) write(kind, { token: fromAddress }, store);
  return fromAddress;
}

/** The link was used, or refused as used or too old: it is forgotten, with what was typed. */
export function forgetLink(kind: LinkKind, store: Store | null = tabStore()) {
  try {
    store?.removeItem(keyOf(kind));
  } catch {
    // Nothing was kept.
  }
}

/**
 * The sign-in that joining has just made on this device (DAN-211, text 74):
 * a joining page that is shown again after its shop was made goes on to the
 * set-up. Only that very sign-in counts: a demo's, or another shop's, has
 * another token. Kept for the browser, so a second tab of the same invite
 * follows.
 */
const JOINED = "dan.joined";

function browserStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function noteJoined(sessionToken: string, store: Store | null = browserStore()) {
  try {
    store?.setItem(JOINED, sessionToken);
  } catch {
    // Not kept: the joining page then says what it said before.
  }
}

/** Whether this sign-in is the one joining made. */
export function joinedAs(sessionToken: string | null | undefined, store: Store | null = browserStore()): boolean {
  try {
    return Boolean(sessionToken) && store?.getItem(JOINED) === sessionToken;
  } catch {
    return false;
  }
}

/** Keeps the names typed so far with the link they are for. */
export function keepTyped(kind: LinkKind, token: string, typed: TypedNames, store: Store | null = tabStore()) {
  if (read(kind, store)?.token !== token) return;
  write(kind, { token, typed: { ownerName: typed.ownerName, shopName: typed.shopName, addressName: typed.addressName } }, store);
}

/** The names typed before a refresh, for this link only. */
export function typedFor(kind: LinkKind, token: string, store: Store | null = tabStore()): TypedNames | null {
  const kept = read(kind, store);
  return kept?.token === token && kept.typed ? kept.typed : null;
}

/** The form that has just made the shop is on its own way to the set-up: the page does not send it there a second time. */
let onItsWay = false;

export function setLeavingForSetup(on: boolean) {
  onItsWay = on;
}

export function leavingForSetup(): boolean {
  return onItsWay;
}
