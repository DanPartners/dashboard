import { DanError } from "./errors";
import { graphql, SLOW_LIMIT_MS } from "./graphql-client";

/**
 * Card payments for the shop, through the Dan cloud (Stripe Connect). Owner
 * only. Not part of DanClient: they are the cloud's own fields (DAN-43), not
 * the shop's rules.
 */
export type PaymentsStatus = {
  /** Dan's platform is set up, so the shop can connect. */
  available: boolean;
  /** The shop has started connecting a Stripe account. */
  connected: boolean;
  /** Customers can pay by card: the account is ready and the owner accepted Dan's terms. */
  cardPayments: boolean;
  /** The Stripe account can take charges. Missing from an older cloud. */
  accountReady?: boolean;
  /** Stripe is paying the takings out to the shop's bank; false while it holds them. Missing from an older cloud. */
  payoutsEnabled?: boolean;
  /**
   * Where the shop's Stripe account stands (DAN-211, text 41): `unfinished`
   * (Stripe still asks for something), `checking` (all was sent, Stripe has
   * not said yes yet), `refused` or `ready`. Null with no Stripe account or
   * for a Square shop; missing from an older cloud.
   */
  stripeStage?: "unfinished" | "checking" | "refused" | "ready" | string | null;
  /** Dan's deal with the shop now. */
  deal?: Deal;
  /** Orders paid online so far. */
  cardOrdersPaid?: number;
  terms?: { version: string; text: string } | null;
  agreement?: Agreement | null;
  /** The terms or the deal changed since the owner last accepted (or never did). */
  needsAcceptance?: boolean;
  /** The launch offer of the deal in force (DAN-41). Missing from an older cloud. */
  offer?: Offer | null;
  /** The till: `square`, or `none` (Stripe Connect). Missing from an older cloud: none. */
  till?: string;
  squareAvailable?: boolean;
  squareConnected?: boolean;
  squareReady?: boolean;
  squareLocationId?: string | null;
  /** `takesCards` false: Square has not switched on card payments there, so it cannot be chosen (DAN-254). */
  squareLocations?: { id: string; name: string; takesCards?: boolean }[];
  /** What the owner has to see to: `revoked` or `renewal_refused` (DAN-243). */
  squareProblem?: string | null;
  squareRevoked?: boolean;
  squareMappings?: { itemId: string; squareId: string | null }[];
  /** `sandbox`, Square's test system, or `production` (DAN-243). */
  squareEnvironment?: string | null;
};

/** Square says the location in use cannot take cards: customers' cards are refused until the owner sees to it (DAN-254). */
export function squareCardsOff(status: Pick<PaymentsStatus, "squareLocationId" | "squareLocations">): boolean {
  return (status.squareLocations ?? []).some((row) => row.id === status.squareLocationId && row.takesCards === false);
}

/** An item on the shop's Square account, to match one of Dan's with. */
export type SquareItem = { id: string; name: string };

export type Offer = {
  ordersPerMonth: number;
  /** When the offer ends: the shop's join date plus its months. */
  endsAt: string;
  /** Card orders paid this offer month, and when the month ends; null once the offer is over. */
  monthUsed: number | null;
  monthEndsAt: string | null;
};

/**
 * Dan's deal with a shop. Since DAN-41 the standard one comes from Stripe:
 * a percent plus a fixed amount, capped, with a launch offer of free card
 * orders each month for the shop's first months. The new fields are missing
 * from an older cloud, and from deals accepted before (read as 0).
 */
export type Deal = {
  freeCardOrders: number;
  percentBp: number;
  fixedPence?: number;
  capPence: number;
  offerOrdersPerMonth?: number;
  offerMonths?: number;
};
export type Agreement = { termsVersion: string; deal: Deal; ownerName: string; ownerEmail: string; acceptedAt: string };

/** "3" or "2.5", from basis points. */
export function percentText(bp: number): string {
  return (bp / 100).toFixed(2).replace(/\.?0+$/, "");
}

export function sameDeal(a: Deal | undefined | null, b: Deal | undefined | null): boolean {
  return Boolean(
    a &&
      b &&
      a.freeCardOrders === b.freeCardOrders &&
      a.percentBp === b.percentBp &&
      (a.fixedPence ?? 0) === (b.fixedPence ?? 0) &&
      a.capPence === b.capPence &&
      (a.offerOrdersPerMonth ?? 0) === (b.offerOrdersPerMonth ?? 0) &&
      (a.offerMonths ?? 0) === (b.offerMonths ?? 0),
  );
}

/** "10p" under a pound, "£1.00" from a pound. */
function money(pence: number): string {
  return pence < 100 ? `${pence}p` : `£${(pence / 100).toFixed(2)}`;
}

/** "0.5% + 10p", or "3%" with no fixed amount. */
export function feeText(deal: Deal): string {
  const fixed = deal.fixedPence ?? 0;
  return fixed > 0 ? `${percentText(deal.percentBp)}% + ${money(fixed)}` : `${percentText(deal.percentBp)}%`;
}

/**
 * The deal in plain words, from the copy given (English or Chinese). `offerEnds`:
 * the end of the launch offer as a date to show, when known.
 */
export function dealSentences(deal: Deal, copy: (key: DealCopy) => string, offerEnds: string | null): string {
  const parts: string[] = [];
  const offer = (deal.offerOrdersPerMonth ?? 0) > 0 && (deal.offerMonths ?? 0) > 0;
  if (deal.freeCardOrders > 0) parts.push(copy("dealFirstFree").replace("{free}", String(deal.freeCardOrders)));
  if (offer) {
    parts.push(
      (offerEnds ? copy("dealOfferUntil").replace("{date}", offerEnds) : copy("dealOfferMonths").replace("{months}", String(deal.offerMonths)))
        .replace("{offer}", String(deal.offerOrdersPerMonth)),
    );
  }
  const fee = parts.length === 0 ? "dealFee" : offer ? "dealFeeOtherwise" : "dealFeeAfter";
  parts.push(copy(fee).replace("{fee}", feeText(deal)).replace("{cap}", `£${(deal.capPence / 100).toFixed(2)}`));
  // Written Chinese has no space between its sentences.
  return parts.join(" ").replaceAll("。 ", "。");
}

export type DealCopy = "dealFirstFree" | "dealOfferUntil" | "dealOfferMonths" | "dealFee" | "dealFeeAfter" | "dealFeeOtherwise";

const DEAL = "freeCardOrders percentBp fixedPence capPence offerOrdersPerMonth offerMonths";
const PAYMENTS = `available connected cardPayments accountReady payoutsEnabled stripeStage deal { ${DEAL} } cardOrdersPaid terms { version text } agreement { termsVersion deal { ${DEAL} } ownerName ownerEmail acceptedAt } needsAcceptance offer { ordersPerMonth endsAt monthUsed monthEndsAt } till squareAvailable squareConnected squareReady squareLocationId squareLocations { id name takesCards } squareProblem squareRevoked squareMappings { itemId squareId } squareEnvironment`;

/** One owner call to the cloud's one address (DAN-43): GraphQL, signed in. */
function ask<T>(cloudUrl: string, token: string, query: string, variables: Record<string, unknown> = {}, limitMs?: number): Promise<T> {
  return graphql<T>(cloudUrl, query, variables, { token, limitMs });
}

/** The owner accepts the terms and deal they were shown. */
export async function acceptTerms(cloudUrl: string, token: string, termsVersion: string, deal: Deal, name: string): Promise<PaymentsStatus> {
  const input = {
    freeCardOrders: deal.freeCardOrders,
    percentBp: deal.percentBp,
    fixedPence: deal.fixedPence ?? 0,
    capPence: deal.capPence,
    offerOrdersPerMonth: deal.offerOrdersPerMonth ?? 0,
    offerMonths: deal.offerMonths ?? 0,
  };
  const data = await ask<{ acceptTerms: PaymentsStatus }>(
    cloudUrl,
    token,
    `mutation($termsVersion: String!, $deal: DealInput!, $name: String!) { acceptTerms(termsVersion: $termsVersion, deal: $deal, name: $name) { ${PAYMENTS} } }`,
    { termsVersion, deal: input, name },
  );
  return data.acceptTerms;
}

export async function getPayments(cloudUrl: string, token: string): Promise<PaymentsStatus> {
  return (await ask<{ payments: PaymentsStatus }>(cloudUrl, token, `query { payments { ${PAYMENTS} } }`)).payments;
}

/** A page of Stripe's, which only ever starts https://. */
function stripeLink(url: string | null | undefined): string {
  if (!url || !/^https:\/\//.test(url)) throw new DanError("bad_stripe_link", "Stripe’s link was not as expected. Try again.");
  return url;
}

/** Stripe's onboarding page for the shop; Stripe sends the owner back to `returnTo`. */
export async function connectPayments(cloudUrl: string, token: string, returnTo: string): Promise<string> {
  const data = await ask<{ connectStripe: string }>(cloudUrl, token, "mutation($returnTo: String!) { connectStripe(returnTo: $returnTo) }", { returnTo }, SLOW_LIMIT_MS);
  return stripeLink(data.connectStripe);
}

export async function setTill(cloudUrl: string, token: string, till: "square" | "none"): Promise<PaymentsStatus> {
  const data = await ask<{ setTill: PaymentsStatus }>(cloudUrl, token, `mutation($till: String!) { setTill(till: $till) { ${PAYMENTS} } }`, { till });
  return data.setTill;
}

export async function connectSquare(cloudUrl: string, token: string, returnTo: string): Promise<string> {
  const data = await ask<{ connectSquare: string }>(cloudUrl, token, "mutation($returnTo: String!) { connectSquare(returnTo: $returnTo) }", { returnTo }, SLOW_LIMIT_MS);
  if (!data.connectSquare || !/^https:\/\//.test(data.connectSquare)) throw new DanError("bad_square_link", "Square’s link was not as expected. Try again.");
  return data.connectSquare;
}

/**
 * How the owner came back from Square (DAN-243), from the page's address: with
 * a key that finishes the connection, or why there is none.
 */
export type SquareReturn = { how: "finish"; key: string } | { how: "denied" | "expired" | "failed" };

export function squareReturn(search: string): SquareReturn | null {
  const params = new URLSearchParams(search);
  const how = params.get("square");
  if (how === "denied" || how === "expired" || how === "failed") return { how };
  const key = params.get("squareKey");
  return how === "finish" ? (key ? { how, key } : { how: "failed" }) : null;
}

/** The page's address without what Square's return added: the key works once and is not kept in the browser's history. */
export function withoutSquareReturn(path: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete("square");
  params.delete("squareKey");
  const rest = params.toString();
  return rest ? `${path}?${rest}` : path;
}

/** The signed-in owner finishes connecting the Square account they said yes for. */
export async function finishSquare(cloudUrl: string, token: string, key: string): Promise<PaymentsStatus> {
  const data = await ask<{ finishSquare: PaymentsStatus }>(cloudUrl, token, `mutation($key: String!) { finishSquare(key: $key) { ${PAYMENTS} } }`, { key }, SLOW_LIMIT_MS);
  return data.finishSquare;
}

/** The items on the shop's Square account. Asked for only to match the menu with them. */
export async function getSquareItems(cloudUrl: string, token: string): Promise<SquareItem[]> {
  return (await ask<{ squareItems: SquareItem[] }>(cloudUrl, token, "query { squareItems { id name } }", {}, SLOW_LIMIT_MS)).squareItems;
}

export async function setSquareLocation(cloudUrl: string, token: string, locationId: string): Promise<PaymentsStatus> {
  const data = await ask<{ setSquareLocation: PaymentsStatus }>(
    cloudUrl,
    token,
    `mutation($locationId: String!) { setSquareLocation(locationId: $locationId) { ${PAYMENTS} } }`,
    { locationId },
    SLOW_LIMIT_MS,
  );
  return data.setSquareLocation;
}

export async function disconnectSquare(cloudUrl: string, token: string): Promise<PaymentsStatus> {
  const data = await ask<{ disconnectSquare: PaymentsStatus }>(cloudUrl, token, `mutation { disconnectSquare { ${PAYMENTS} } }`, {}, SLOW_LIMIT_MS);
  return data.disconnectSquare;
}

export async function mapSquareItem(cloudUrl: string, token: string, itemId: string, squareId: string | null): Promise<PaymentsStatus> {
  const data = await ask<{ mapSquareItem: PaymentsStatus }>(
    cloudUrl,
    token,
    `mutation($itemId: String!, $squareId: String) { mapSquareItem(itemId: $itemId, squareId: $squareId) { ${PAYMENTS} } }`,
    { itemId, squareId },
    SLOW_LIMIT_MS,
  );
  return data.mapSquareItem;
}
