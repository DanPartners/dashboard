/**
 * A sign-in that has ended (DAN-256): a new password set on another device,
 * its 30 days, or signed out elsewhere. The cloud says so to whatever is asked
 * next, as `unauthorized`: a button on a ticket, the Open switch, the ping,
 * the live channel. All of them tell it here, with the sign-in's token, and
 * the shop's context (shop-context.tsx) decides what the screen does.
 *
 * Asked with a sign-in's token, `unauthorized` means only this. A wrong
 * password has a code of its own, and a cloud that cannot look the sign-in up
 * says `internal`, or drops the channel: neither signs anyone out.
 */
type Listener = (token: string) => void;

let listener: Listener | null = null;

export function onSignInEnded(next: Listener): () => void {
  listener = next;
  return () => {
    if (listener === next) listener = null;
  };
}

/** The cloud refused this sign-in. */
export function tellSignInEnded(token: string) {
  listener?.(token);
}

/**
 * Dan has stopped the shop (DAN-211, text 64). The cloud answers a sign-in
 * that was good with this code, in place of `unauthorized`: the device keeps
 * its sign-in, says so in place of the shop, and asks again, so that a shop
 * Dan restores works again without signing in anew. The one name of the code,
 * for the sign-in page and for an open page alike.
 */
export const SHOP_STOPPED = "shop_stopped";

let stoppedListener: Listener | null = null;

export function onShopStopped(next: Listener): () => void {
  stoppedListener = next;
  return () => {
    if (stoppedListener === next) stoppedListener = null;
  };
}

/** The cloud answered this sign-in that Dan has stopped its shop. */
export function tellShopStopped(token: string) {
  stoppedListener?.(token);
}
