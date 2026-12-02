import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

/*
 * A shop of its own in a local Dan cloud, for the specs that need a real one
 * (DAN-95): card payments and refunds, photos, the bill the cloud works out,
 * bank transfers and the new-order sound with a real order. There is no shop
 * server any more (DAN-94): every spec signs in to the cloud as the owner.
 *
 * Each spec makes its own shop, as Dan would: an invite from the cloud's
 * command, then joining, then the owner's own calls. It gets a few items
 * from Golden Dragon's menu (cloud/server/demo/golden-dragon.csv), takes
 * collection orders paid in person or by card, and has Stripe connected
 * through the stand-in (e2e/stand-ins/fake-stripe.mjs), with Dan's deal
 * accepted unless the spec asks otherwise. Never the real Stripe.
 *
 * What has to run, beside this dashboard on :3000 (see the README, The e2e
 * suites):
 *   - MongoDB, and a Dan cloud started with its Stripe keys pointed at the
 *     stand-in (DAN_STRIPE_API_BASE, and any sk_/pk_/whsec_ values);
 *   - the stand-in: node e2e/stand-ins/fake-stripe.mjs (port 9130);
 *   - the ordering site on :3001 against the same cloud, as a production
 *     build (next build, then next start): under next dev the bill's dim
 *     layer can cover its menu on a phone.
 *
 *   DAN_E2E_ACCOUNTS=1 DAN_E2E_CLOUD=http://localhost:2290 DAN_E2E_CLOUD_BIN=…/dan-cloud \
 *   DAN_E2E_CLOUD_MONGODB_URI=… DAN_E2E_CLOUD_DATABASE=… DAN_E2E_CUSTOMER_ORIGIN=http://localhost:3001 \
 *   DAN_E2E_FAKE_STRIPE=http://127.0.0.1:9130 DAN_E2E_STRIPE_WEBHOOK_SECRET=<the cloud's whsec_> \
 *   npx playwright test
 */
export const cloud = process.env.DAN_E2E_CLOUD ?? "";
const cloudBin = process.env.DAN_E2E_CLOUD_BIN ?? "";
export const customerSite = process.env.DAN_E2E_CUSTOMER_ORIGIN ?? "";
export const fakeStripe = process.env.DAN_E2E_FAKE_STRIPE ?? "";
export const webhookSecret = process.env.DAN_E2E_STRIPE_WEBHOOK_SECRET ?? "";
export const cloudShopOn = Boolean(process.env.DAN_E2E_ACCOUNTS && cloud && cloudBin && customerSite && fakeStripe && webhookSecret);
export const cloudShopSkip = "Needs a local Dan cloud with the stand-in Stripe, and the ordering site: see e2e/cloud-shop.ts.";

/** The terms the test cloud publishes once, so owners can accept them and card payments can go on (DAN-70, DAN-73). */
export const TERMS_VERSION = "e2e-1";
const TERMS_TEXT = `Dan terms for shops (end-to-end tests)
Version ${TERMS_VERSION}

A stand-in for Dan's terms, published only on a local test cloud.
You are the seller and the merchant of record for every order. Card payments go to your Stripe account.
`;

/** A shop made for one spec. */
export type CloudShop = {
  /** Its address name: the ordering site is `${customerSite}/${address}`. */
  address: string;
  name: string;
  ownerName: string;
  email: string;
  password: string;
  /** The owner's token, for the owner's own calls. */
  token: string;
  /** Its own Stripe account on the stand-in. */
  account: string;
};

/** Runs the cloud's command against the test cloud's database. */
export function cloudCommand(args: string[]): string {
  return execFileSync(cloudBin, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      DAN_MONGODB_URI: process.env.DAN_E2E_CLOUD_MONGODB_URI ?? "mongodb://127.0.0.1:27017",
      DAN_DATABASE: process.env.DAN_E2E_CLOUD_DATABASE ?? "dan_cloud",
      DAN_DASHBOARD_ORIGINS: "http://localhost:3000",
    },
  });
}

/** Publishes the stand-in terms, unless a test run already did. e2e/global-setup.ts does it once before any spec. */
export function ensureTerms(): string {
  // A file of its own each time: two workers can publish at the same moment.
  const file = path.join(os.tmpdir(), `dan-e2e-terms-${process.pid}-${crypto.randomUUID()}.md`);
  fs.writeFileSync(file, TERMS_TEXT);
  try {
    cloudCommand(["terms", "publish", "--version", TERMS_VERSION, "--file", file]);
  } catch (error) {
    // Published before, or by another worker just now (the cloud then answers with an error of its own):
    // all that matters is that these are the terms in force.
    if (!cloudCommand(["terms", "show"]).startsWith(`Terms ${TERMS_VERSION} `)) throw error;
  } finally {
    fs.rmSync(file, { force: true });
  }
  return TERMS_VERSION;
}

/** One call to the cloud's one GraphQL address: the cloud's own API, or a shop's with its owner's token. */
export async function cloudGraphql<T>(request: APIRequestContext, query: string, variables: Record<string, unknown> = {}, token?: string): Promise<T> {
  const answer = await request.post(`${cloud}/graphql`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
    data: { query, variables },
  });
  const body = (await answer.json()) as { data?: T; errors?: { message: string }[] };
  expect(body.errors, `${query.slice(0, 60)}: ${JSON.stringify(body.errors)}`).toBeUndefined();
  return body.data!;
}

/** The items the specs use, from Golden Dragon's menu: number, names, price in pence, allergens, category. */
const ITEMS: { number: number; nameEn: string; nameZh: string; pricePence: number; allergens: string[]; category: string }[] = [
  { number: 1, nameEn: "Crispy aromatic duck (quarter)", nameZh: "香酥鴨（四分一）", pricePence: 1180, allergens: ["gluten", "soya", "sesame"], category: "Appetisers" },
  { number: 2, nameEn: "Mini vegetable spring rolls", nameZh: "迷你菜春卷", pricePence: 420, allergens: ["gluten", "soya"], category: "Appetisers" },
  { number: 3, nameEn: "Prawn toast", nameZh: "蝦多士", pricePence: 560, allergens: ["crustaceans", "gluten", "sesame", "eggs", "soya"], category: "Appetisers" },
  { number: 42, nameEn: "Crispy chilli beef", nameZh: "乾炒脆牛", pricePence: 810, allergens: ["gluten", "soya"], category: "Beef" },
  { number: 80, nameEn: "Boiled rice", nameZh: "白飯", pricePence: 310, allergens: [], category: "Rice" },
  { number: 81, nameEn: "Egg fried rice", nameZh: "蛋炒飯", pricePence: 390, allergens: ["eggs", "soya", "gluten"], category: "Rice" },
];
const CATEGORIES: Record<string, string> = { Appetisers: "小食", Beef: "牛", Rice: "飯" };

const EVERY_WAY = (inPerson: boolean, card: boolean) => ({ inPerson, card, bankTransfer: false });

/**
 * A new shop in the test cloud, joined as Dan's invite allows, with its
 * setup finished, the items above, collection paid in person or by card,
 * and Stripe connected through the stand-in. `acceptDeal: false` leaves
 * Dan's deal for the spec to accept.
 */
export async function makeCloudShop(request: APIRequestContext, label: string, { acceptDeal = true }: { acceptDeal?: boolean } = {}): Promise<CloudShop> {
  const termsVersion = ensureTerms();
  const stamp = `${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;
  const email = `${label}-${stamp}@e2e.example`;
  const invite = cloudCommand(["waitlist", "invite", email]).match(/\/join#([0-9a-f]{64})/)![1];
  const shop = { address: `${label}-${stamp}`, name: `${label} ${stamp}`, ownerName: "Mei Chan", email, password: "three small words" };
  const joined = await cloudGraphql<{ join: { token: string } }>(
    request,
    "mutation($i: JoinInput!) { join(input: $i) { token } }",
    { i: { invite, ownerName: shop.ownerName, password: shop.password, shopName: shop.name, addressName: shop.address, termsVersion } },
  );
  const token = joined.join.token;
  const owner = <T>(query: string, variables: Record<string, unknown> = {}) => cloudGraphql<T>(request, query, variables, token);

  // Collection, paid in person or by card; the setup is finished, so the owner lands on the Orders page.
  await owner("mutation($s: OrderingSettingsInput!) { updateOrderingSettings(settings: $s) { __typename } }", {
    s: {
      till: true, table: false, collection: true, delivery: false, uberDirect: false, payInPerson: true, stripe: true, bankTransfer: false,
      payments: { table: EVERY_WAY(true, true), collection: EVERY_WAY(true, true), delivery: EVERY_WAY(false, true) },
    },
  });
  await owner('mutation { saveSetup(step: "items", done: true) { done } }');

  // The items, in their categories.
  const categoryIds: Record<string, string> = {};
  for (const [nameEn, nameZh] of Object.entries(CATEGORIES)) {
    const made = await owner<{ createCategory: { id: string } }>("mutation($c: CategoryInput!) { createCategory(input: $c) { id } }", { c: { nameEn, nameZh } });
    categoryIds[nameEn] = made.createCategory.id;
  }
  for (const item of ITEMS) {
    const { category, ...rest } = item;
    await owner("mutation($i: NewItem!) { createItem(input: $i) { id } }", { i: { ...rest, categoryId: categoryIds[category] } });
  }

  // Stripe, connected through the stand-in; the next look at the payments finds the account ready.
  const link = await owner<{ connectStripe: string }>('mutation { connectStripe(returnTo: "http://localhost:3000/shop/settings/integrations") }');
  const account = new URL(link.connectStripe).searchParams.get("account") ?? "";
  expect(account, "the stand-in names the shop's account").toMatch(/^acct_e2e/);
  const status = await owner<{ payments: { accountReady: boolean; deal: Record<string, number> } }>(
    "{ payments { accountReady deal { freeCardOrders percentBp fixedPence capPence offerOrdersPerMonth offerMonths } } }",
  );
  expect(status.payments.accountReady, "the stand-in Stripe account is ready").toBe(true);
  if (acceptDeal) {
    const accepted = await owner<{ acceptTerms: { cardPayments: boolean } }>(
      "mutation($v: String!, $d: DealInput!, $n: String!) { acceptTerms(termsVersion: $v, deal: $d, name: $n) { cardPayments } }",
      { v: termsVersion, d: status.payments.deal, n: shop.ownerName },
    );
    expect(accepted.acceptTerms.cardPayments, "card payments are on").toBe(true);
  }
  return { ...shop, token, account };
}

/** Signs in on the dashboard as the shop's owner, from the sign-in page, and lands on the Orders page. */
export async function signInOwner(page: Page, shop: CloudShop) {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
  await page.getByLabel("Email").fill(shop.email);
  await page.getByLabel("Password").fill(shop.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 20_000 });
}

/** The shop's ordering site. */
export const orderingSite = (shop: CloudShop) => `${customerSite}/${shop.address}`;

type StripeState = {
  intents: { id: string; account: string | null; amount: string; fee: string | null; pending: string | null }[];
  refunds: { paymentIntent: string | null; account: string | null; feeRefunded: boolean; amount: number; status: string }[];
};
/** What the stand-in Stripe was asked. */
export const stripeAsked = async () => (await (await fetch(`${fakeStripe}/__state`)).json()) as StripeState;

/**
 * Tells the cloud a card payment succeeded, as Stripe does: its own notice,
 * signed with the webhook secret the test cloud was given.
 */
export async function cardPaid(request: APIRequestContext, intentId: string, totalPence: number) {
  const intent = (await stripeAsked()).intents.find((entry) => entry.id === intentId)!;
  const body = JSON.stringify({
    type: "payment_intent.succeeded",
    account: intent.account,
    data: { object: { id: intentId, client_secret: "x", status: "succeeded", amount: totalPence, amount_received: totalPence, currency: "gbp", metadata: { pending_id: intent.pending } } },
  });
  const at = Math.floor(Date.now() / 1000);
  const signature = crypto.createHmac("sha256", webhookSecret).update(`${at}.${body}`).digest("hex");
  const noticed = await request.post(`${cloud}/webhooks/stripe`, { headers: { "stripe-signature": `t=${at},v1=${signature}`, "content-type": "application/json" }, data: body });
  expect(noticed.status()).toBe(200);
}

/** A customer's card order, placed on the shop's customer API and then paid: it reaches the board. */
export async function paidCardOrder(request: APIRequestContext, shop: CloudShop, name: string, lines: { number: number; qty: number }[] = [{ number: 81, qty: 2 }]) {
  const placed = await request.post(`${cloud}/graphql?shop=${shop.address}`, {
    headers: { origin: customerSite },
    data: {
      query: "mutation($i: PlaceOrderInput!) { placeOrder(input: $i) { order { totalPence clientSecret } } }",
      variables: { i: { customerName: name, phone: "07700 900555", lines, payWith: "card", allergensConfirmed: true } },
    },
  });
  const answer = (await placed.json()) as { data?: { placeOrder: { order: { totalPence: number; clientSecret: string } } }; errors?: { message: string }[] };
  expect(answer.errors, JSON.stringify(answer.errors)).toBeUndefined();
  const { totalPence, clientSecret } = answer.data!.placeOrder.order;
  const intent = clientSecret.split("_secret")[0];
  await cardPaid(request, intent, totalPence);
  return { intent, totalPence };
}

/** Presses "Continue" on the ordering site's checkout until it is on this step (DAN-76: one step at a time). */
export async function checkoutTo(customer: Page, step: string) {
  const shown = customer.getByTestId("checkout-step");
  for (let pressed = 0; pressed < 8 && (await shown.getAttribute("data-step")) !== step; pressed++) await customer.getByTestId("checkout-next").click();
  await expect(shown).toHaveAttribute("data-step", step);
}

/** From the bill to its last step: the allergens confirmed, the customer's name and phone given. */
export async function checkoutToPay(customer: Page, name: string, phone = `07700 9${String(Date.now()).slice(-5)}`) {
  await checkoutTo(customer, "check-allergens");
  await customer.getByTestId("allergen-confirm").check();
  await checkoutTo(customer, "details");
  await customer.getByLabel("Name").fill(name);
  await customer.getByLabel("Phone").fill(phone);
  await checkoutTo(customer, "pay");
}
