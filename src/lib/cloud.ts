import { DanError } from "./errors";
import type { TermsText } from "./dan-terms";
import { graphql } from "./graphql-client";
import type { Shop, Staff } from "./types";

/**
 * The Dan cloud's one address (RK, 27 Nov 2026, DAN-42, DAN-43): joining,
 * signing in, and from then on the shop itself, at
 * `https://cloud.dan.partners/graphql`. A sign-in's token says which shop.
 * Every shop runs there, and the owner is the one who signs in (RK, 1 Dec
 * 2026, DAN-94).
 *
 * Set NEXT_PUBLIC_DAN_CLOUD_URL at build time for a cloud somewhere else
 * (local work, a test stack).
 */
export const CLOUD_URL = (process.env.NEXT_PUBLIC_DAN_CLOUD_URL || "https://cloud.dan.partners").replace(/\/+$/, "");

/** How long the cloud gets to answer an account request. */
const TIMEOUT_MS = 15_000;

/** A sign-in at the cloud: its token (for this shop only), who, which shop, and where. */
export type CloudSession = {
  token: string;
  staff: Staff;
  shop: Shop;
  /** The cloud's one address: the dashboard's server from now on. */
  cloudUrl: string;
  /** goldendragon in goldendragon.dan.partners. */
  addressName: string;
  /** The shop's own address: its ordering site, item photos and Uber's notices. */
  shopAddress: string;
};

export type JoinInput = {
  invite: string;
  ownerName: string;
  password: string;
  shopName: string;
  addressName: string;
  /**
   * The version of Dan's terms the owner accepted on the join page (DAN-73).
   * Left out when the invite gave no terms: nothing was shown to accept.
   */
  termsVersion?: string;
};

type Options = { fetchImpl?: typeof fetch; base?: string };

/** One GraphQL call to the cloud's one address, with no sign-in. */
async function ask<T>(query: string, variables: Record<string, unknown>, options: Options = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await graphql<T>(options.base ?? CLOUD_URL, query, variables, { fetchImpl: options.fetchImpl, signal: controller.signal });
  } catch (error) {
    if (error instanceof DanError && ["unreachable", "timeout"].includes(error.code)) {
      throw new DanError("cloud_unreachable", "The Dan cloud did not answer. Check the internet connection and try again.");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

const SESSION = "token shopAddress staff { id name role } shop { id name nameZh address city phone addressName }";

type SessionAnswer = {
  token?: string;
  shopAddress?: string;
  staff?: Staff;
  shop?: Shop & { addressName?: string | null };
};

function session(value: SessionAnswer | null | undefined, options: Options = {}): CloudSession {
  if (!value?.token || !value.shop?.name || !value.staff?.role) {
    throw new DanError("bad_response", "The Dan cloud gave an answer this page could not read.");
  }
  const { addressName, ...shop } = value.shop;
  return {
    token: value.token,
    staff: value.staff,
    shop,
    cloudUrl: (options.base ?? CLOUD_URL).replace(/\/+$/, ""),
    addressName: addressName ?? "",
    shopAddress: value.shopAddress ?? "",
  };
}

/**
 * A demo shop anyone can try (DAN-111), as the cloud's `demos` lists it: only
 * what its ordering page shows anyway.
 */
export type DemoShop = {
  /** `demo` in order.dan.partners/demo: what `demoSignIn` takes. */
  addressName: string;
  name: string;
  /** May be empty. */
  nameZh: string;
  /** Its colour (#rrggbb, or null for Dan's vermilion) and logo (`images/<hash>`, or null). */
  brand: { colour: string | null; logo: string | null };
  /** Its ordering site, where anyone can order from it. */
  orderingAddress: string;
};

/** The demo shops to pick from on Try the demo. No sign-in. */
export async function listDemos(options?: Options): Promise<DemoShop[]> {
  const data = await ask<{ demos?: DemoShop[] }>("query { demos { addressName name nameZh brand { colour logo } orderingAddress } }", {}, options);
  if (!Array.isArray(data.demos)) throw new DanError("bad_response", "The Dan cloud gave an answer this page could not read.");
  return data.demos;
}

/** A demo shop's logo, small, from the cloud: kept under the shop as a dish photo is. Null when it has none. */
export function demoLogoUrl(demo: Pick<DemoShop, "addressName" | "brand">, options: Options = {}): string | null {
  const logo = demo.brand.logo;
  if (!logo || !/^images\/[A-Za-z0-9_-]+$/.test(logo)) return null;
  return `${(options.base ?? CLOUD_URL).replace(/\/+$/, "")}/shops/${encodeURIComponent(demo.addressName)}/${logo}/thumb.jpg`;
}

/**
 * Signs in to a demo shop's dashboard as a visitor (DAN-105, DAN-111), for
 * 12 hours, with no password. `not_a_demo` when there is no demo shop at
 * that address.
 */
export async function demoSignIn(address: string, options?: Options): Promise<CloudSession> {
  const data = await ask<{ demoSignIn: SessionAnswer }>(`mutation($address: String!) { demoSignIn(address: $address) { ${SESSION} } }`, { address }, options);
  return session(data.demoSignIn, options);
}

/** Leaves an email on the waiting list. The answer is the same whoever asks. */
export async function joinWaitlist(email: string, options?: Options): Promise<void> {
  await ask<{ joinWaitlist: boolean }>("mutation($email: String!) { joinWaitlist(email: $email) }", { email }, options);
}

/**
 * Whose invite this is, while it can still be used, and Dan's terms for them
 * to read and accept as they join (DAN-73): null while Dan has published none.
 */
export async function getInvite(token: string, options?: Options): Promise<{ email: string; terms: TermsText | null }> {
  type Answer = { invitation: { email: string; terms?: TermsText | null } };
  try {
    const { invitation } = await ask<Answer>("query($token: String!) { invitation(token: $token) { email terms { version text } } }", { token }, options);
    return { email: invitation.email, terms: invitation.terms ?? null };
  } catch (error) {
    // A Dan cloud from before DAN-73 does not know `terms`: asked again without it, and nothing is shown to accept.
    if (!(error instanceof DanError && error.code === "bad_response")) throw error;
    const { invitation } = await ask<Answer>("query($token: String!) { invitation(token: $token) { email } }", { token }, options);
    return { email: invitation.email, terms: null };
  }
}

/** Whether an address name is free, and the address it would give. */
export async function checkAddress(name: string, options?: Options): Promise<{ available: boolean; address: string }> {
  return (await ask<{ addressFree: { available: boolean; address: string } }>("query($name: String!) { addressFree(name: $name) { available address } }", { name }, options))
    .addressFree;
}

/** Uses an invite: makes the shop and signs in. */
export async function joinShop(input: JoinInput, options?: Options): Promise<CloudSession> {
  const data = await ask<{ join: SessionAnswer }>(`mutation($input: JoinInput!) { join(input: $input) { ${SESSION} } }`, { input }, options);
  return session(data.join, options);
}

/** The owner's email and password: finds their shop and signs in. */
export async function cloudLogin(email: string, password: string, options?: Options): Promise<CloudSession> {
  const data = await ask<{ signIn: SessionAnswer }>(
    `mutation($email: String!, $password: String!) { signIn(email: $email, password: $password) { ${SESSION} } }`,
    { email, password },
    options,
  );
  return session(data.signIn, options);
}

/**
 * A support session from the admin app's one-time link (DAN-62): the shop's
 * owner in everything but the owner's own money and legal acts, until `endsAt`.
 */
export async function supportSignIn(token: string, options?: Options): Promise<{ cloud: CloudSession; endsAt: string }> {
  const data = await ask<{ supportSignIn: { endsAt?: string; session?: SessionAnswer } }>(
    `mutation($token: String!) { supportSignIn(token: $token) { endsAt session { ${SESSION} } } }`,
    { token },
    options,
  );
  if (!data.supportSignIn?.endsAt) throw new DanError("bad_response", "The Dan cloud gave an answer this page could not read.");
  return { cloud: session(data.supportSignIn.session, options), endsAt: data.supportSignIn.endsAt };
}

/** Whose password a reset link is for, if it can still be used. */
export async function getReset(token: string, options?: Options): Promise<{ email: string }> {
  return (await ask<{ passwordReset: { email: string } }>("query($token: String!) { passwordReset(token: $token) { email } }", { token }, options)).passwordReset;
}

/** Sets a new password from a reset link and signs in. */
export async function resetPassword(token: string, password: string, options?: Options): Promise<CloudSession> {
  const data = await ask<{ resetPassword: SessionAnswer }>(`mutation($token: String!, $password: String!) { resetPassword(token: $token, password: $password) { ${SESSION} } }`, { token, password }, options);
  return session(data.resetPassword, options);
}

/** An address name from a shop's name: lowercase letters, digits and hyphens. */
export function addressNameFrom(shopName: string): string {
  return shopName
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

/** The token a join or reset link carries after its #. */
export function linkToken(hash: string): string | null {
  const token = hash.replace(/^#/, "").trim();
  return /^[0-9a-f]{64}$/.test(token) ? token : null;
}
