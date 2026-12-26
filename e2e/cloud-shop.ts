import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, type APIRequestContext, type BrowserContext, type Locator, type Page } from "@playwright/test";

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
/** The stand-in Square (e2e/stand-ins/fake-square.mjs), where the test cloud has one: only e2e/square.spec.ts needs it. */
export const fakeSquare = process.env.DAN_E2E_FAKE_SQUARE ?? "";
export const squareSkip = "Needs a local Dan cloud with the stand-in Square too: see the README, The e2e suites.";
export const cloudShopOn = Boolean(process.env.DAN_E2E_ACCOUNTS && cloud && cloudBin && customerSite && fakeStripe && webhookSecret);
export const cloudShopSkip = "Needs a local Dan cloud with the stand-in Stripe, and the ordering site: see e2e/cloud-shop.ts.";
/**
 * The demo shops (DAN-111) need only the cloud: it seeds them as it starts,
 * Takoyaki Party (`demo`), Golden Dragon and Pearl Party, about 40 seconds
 * after it is up.
 */
export const demoOn = Boolean(cloud);
export const demoSkip = "Needs a local Dan cloud, which seeds the demo shops as it starts: see e2e/cloud-shop.ts.";

/**
 * A made-up caller address for one call the cloud counts by address: joining,
 * signing in, a customer's order. The cloud takes the caller's address from
 * do-connecting-ip (DAN_CLIENT_IP_HEADER's default, DAN-158), so a full run
 * never meets the limits meant for one person at one address. On the live
 * cloud App Platform sets that header and a caller cannot (cloud DEPLOY.md).
 */
export function caller(): string {
  const part = () => crypto.randomInt(1, 255);
  return `10.${part()}.${part()}.${part()}`;
}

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
    headers: { "do-connecting-ip": caller(), ...(token ? { authorization: `Bearer ${token}` } : {}) },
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

/** Who runs the shop (DAN-312), as its owner says it. */
export type BusinessSaid = { kind: string; legalName: string; companyNumber?: string; registeredIn?: string; registeredOffice?: string; businessAddress: string; email: string; vatNumber?: string; allowed: boolean };
type ShopOptions = { acceptDeal?: boolean; allergens?: boolean; phone?: boolean; business?: BusinessSaid | null };
/** The shop's own number: a made-up one, from the range kept for that. */
export const SHOP_PHONE = "01632 960123";
/** A made-up owner who runs the shop in their own name. */
export const SOLE_TRADER = { kind: "sole_trader", legalName: "Mei Chan", businessAddress: "12 High Street, Reading, RG1 2AB", email: "hello@mei.example", allowed: true };

/**
 * A new shop in the test cloud, joined as Dan's invite allows, with its
 * setup finished, the items above, collection paid in person or by card,
 * and Stripe connected through the stand-in. `acceptDeal: false` leaves
 * Dan's deal for the spec to accept; `allergens: false` sells the same items
 * with none of them carrying an allergen, as a shop of goods does. It has a
 * phone number, as a shop that sells food opens only with one (DAN-273);
 * `phone: false` leaves it out, and the shop closed. It says who runs it, as
 * no shop opens before its owner has (DAN-312); `business: null` leaves that
 * out, and the shop closed.
 */
export async function makeCloudShop(request: APIRequestContext, label: string, { acceptDeal = true, allergens = true, phone = true, business = SOLE_TRADER }: ShopOptions = {}): Promise<CloudShop> {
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

  // Before the setup is finished: that is when the cloud opens the shop, or leaves it closed.
  if (phone) await owner("mutation($p: ShopPatch!) { updateShop(patch: $p) { phone } }", { p: { phone: SHOP_PHONE } });
  if (business) await owner("mutation($b: BusinessInput!) { saveBusiness(input: $b) { legalName } }", { b: business });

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
    await owner("mutation($i: NewItem!) { createItem(input: $i) { id } }", { i: { ...rest, allergens: allergens ? rest.allergens : [], categoryId: categoryIds[category] } });
  }

  const account = await connectCards(request, token, { ownerName: shop.ownerName, acceptDeal });
  return { ...shop, token, account };
}

/**
 * Card payments for a shop, as its owner sets them up: Stripe connected
 * through the stand-in (the next look at the payments finds the account
 * ready), then Dan's deal accepted. The shop's account in Stripe.
 */
export async function connectCards(request: APIRequestContext, token: string, { ownerName, acceptDeal = true }: { ownerName: string; acceptDeal?: boolean }): Promise<string> {
  const termsVersion = ensureTerms();
  const owner = <T>(query: string, variables: Record<string, unknown> = {}) => cloudGraphql<T>(request, query, variables, token);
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
      { v: termsVersion, d: status.payments.deal, n: ownerName },
    );
    expect(accepted.acceptTerms.cardPayments, "card payments are on").toBe(true);
  }
  return account;
}

/** What the cloud answers a sign-in with, as the dashboard asks for it (src/lib/cloud.ts). */
const SESSION = "token shopAddress staff { id name role } shop { id name nameZh address city phone addressName }";
type SignedIn = {
  token: string;
  shopAddress?: string | null;
  staff: { id: string; name: string; role: string };
  shop: { id: string; name: string; nameZh?: string | null; address?: string | null; city?: string | null; phone?: string | null; addressName?: string | null };
};

const patient = new WeakSet<BrowserContext>();

/**
 * From now on a click waits until the ticket it is meant for takes one. A
 * ticket that has just come or moved takes no press for half a second
 * (src/lib/still.ts, DAN-211, text 62), and a test is quick enough to press
 * just then. Until it has stood still, its buttons and links are out of reach
 * here, so Playwright tries again, as it does for a button that something
 * covers. Nothing is pressed twice, and nothing later than the test goes on.
 * For the page, and for those opened beside it.
 */
export async function pressesWait(page: Page) {
  const context = page.context();
  if (patient.has(context)) return;
  patient.add(context);
  const watch = () => {
    // The browser's own clock, also where a test sets another.
    const now = performance.now.bind(performance);
    const frame = requestAnimationFrame.bind(window);
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("[data-e2e-moving], [data-e2e-moving] * { pointer-events: none !important }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    const seen = new Map<Element, { x: number; y: number; at: number }>();
    const look = () => {
      // The page marks every ticket and row that it watches as it comes. Here it has just moved until it has been looked at.
      for (const el of document.querySelectorAll("[data-unsettled]")) if (!seen.has(el)) seen.set(el, { x: -1e6, y: -1e6, at: 0 });
      for (const [el, last] of seen) {
        if (!el.isConnected) {
          seen.delete(el);
          continue;
        }
        let { left: x, top: y } = el.getBoundingClientRect();
        for (let parent = el.parentElement; parent; parent = parent.parentElement) {
          x += parent.scrollLeft;
          y += parent.scrollTop;
        }
        const moved = Math.abs(x - last.x) > 1 || Math.abs(y - last.y) > 1;
        if (moved) seen.set(el, { x, y, at: now() });
        el.toggleAttribute("data-e2e-moving", moved || now() - last.at < 800);
      }
      frame(look);
    };
    frame(look);
  };
  await context.addInitScript(watch);
  // The pages that are open already, too.
  for (const open of context.pages()) await open.evaluate(watch);
}

/**
 * Opens the Orders page signed in, as the dashboard keeps a sign-in on the
 * device (src/lib/shop-context.tsx, cloudHome), without the sign-in form:
 * the sign-in itself was made from here, as a caller of its own. The specs
 * for the forms themselves sign in through them.
 */
async function openSignedIn(page: Page, signedIn: SignedIn) {
  const { addressName, ...shop } = signedIn.shop;
  const session = {
    mode: "remote",
    home: "cloud",
    addressName: addressName ?? "",
    shopAddress: signedIn.shopAddress || null,
    serverUrl: cloud,
    token: signedIn.token,
    cloudUrl: cloud,
    cloudToken: signedIn.token,
    shop,
    staff: signedIn.staff,
  };
  await page.goto("/");
  await page.evaluate((kept) => {
    localStorage.clear();
    sessionStorage.clear();
    const saved = { version: 1, session: kept, locale: "en", focus: null, orderingAddress: null, soundMuted: false, ordersLayout: "board", printOnAccept: false };
    localStorage.setItem("dan.v1", JSON.stringify(saved));
  }, session);
  await pressesWait(page);
  await page.goto("/shop/orders");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 20_000 });
}

/** The shop's owner, signed in on the dashboard, on the Orders page. */
export async function openAsOwner(page: Page, shop: CloudShop) {
  const answer = await cloudGraphql<{ signIn: SignedIn }>(page.request, `mutation($e: String!, $p: String!) { signIn(email: $e, password: $p) { ${SESSION} } }`, {
    e: shop.email,
    p: shop.password,
  });
  await openSignedIn(page, answer.signIn);
}

/**
 * From now on the page is given the cloud's answers with `change` made to
 * their text: for what a test cannot wait for, as a transfer that runs out.
 * Only the calls that hold `only`, when it is given. An answer on its way as
 * the page is left or opened again has nobody to go to, and is no fault.
 */
export const changeAnswers = (page: Page, change: (text: string) => string, only = "") =>
  page.route("**/graphql", async (route) => {
    if (!(route.request().postData() ?? "").includes(only)) return route.fallback();
    try {
      const response = await route.fetch();
      await route.fulfill({ response, body: change(await response.text()) });
    } catch {
      await route.abort().catch(() => undefined);
    }
  });

/**
 * Saved, the page takes back the step that Back would have asked at
 * (src/components/leave-guard.tsx). A page opened, or loaded again, in that
 * same moment is given up by the browser: so wait for it first.
 */
export const nothingHeld = (page: Page) =>
  expect.poll(() => page.evaluate(() => Boolean((history.state as { danHeld?: boolean } | null)?.danHeld))).toBe(false);

/** How much of an element's own strength is drawn, what it stands in counted: 1 is not faded. */
export const strength = (target: Locator) =>
  target.evaluate((element) => {
    let shown = 1;
    for (let at: Element | null = element; at; at = at.parentElement) shown *= Number(getComputedStyle(at).opacity);
    return shown;
  });

/** A new shop of the spec's own (makeCloudShop), its owner signed in on the Orders page. */
export async function ownerShop(page: Page, label: string, options?: ShopOptions): Promise<CloudShop> {
  const shop = await makeCloudShop(page.request, label, options);
  await openAsOwner(page, shop);
  return shop;
}

/**
 * A demo shop's visitor (DAN-111), signed in on its Orders page, with this
 * tab's four sample orders on the board. Takoyaki Party unless another demo
 * is named. Several specs share a demo, so a spec moves the samples, not the
 * demo's own orders. The visitor's token, to ask the cloud as them.
 */
export async function openAsVisitor(page: Page, address = "demo"): Promise<string> {
  const answer = await cloudGraphql<{ demoSignIn: SignedIn }>(page.request, `mutation($a: String!) { demoSignIn(address: $a) { ${SESSION} } }`, { a: address });
  await openSignedIn(page, answer.demoSignIn);
  await expect(page.getByTestId("visitor-note")).toBeVisible();
  return answer.demoSignIn.token;
}

/** A sample order on a visitor's board: sample-1 in New to pay at the counter, sample-2 in New paid, sample-3 in Preparing, sample-4 in Ready (DAN-118). */
export const sample = (page: Page, n: 1 | 2 | 3 | 4) => page.locator(`article[data-order-id="sample-${n}"]`).filter({ visible: true });

type Line = { number: number; qty: number };

/**
 * A customer's order on the shop's ordering site, to pay at the counter, as the
 * ordering site sends it: it reaches the board live, in New, and one to
 * collect waits there greyed until it is marked Paid (DAN-118). Its number.
 */
export async function customerOrder(
  request: APIRequestContext,
  address: string,
  order: { name: string; phone?: string; lines?: Line[]; notes?: string; fulfilment?: "collection" | "delivery"; street?: string; postcode?: string; tableToken?: string; confirmed?: string[] },
): Promise<number> {
  const placed = await request.post(`${cloud}/graphql?shop=${address}`, {
    headers: { origin: customerSite || "http://localhost:3001", "do-connecting-ip": caller() },
    data: {
      query: "mutation($i: PlaceOrderInput!) { placeOrder(input: $i) { order { number } } }",
      variables: {
        i: {
          customerName: order.name,
          // A number of its own unless one is given: the cloud takes 3 orders in 10 minutes from one phone.
          phone: order.phone ?? `07700 9${String(crypto.randomInt(0, 100_000)).padStart(5, "0")}`,
          lines: order.lines ?? [{ number: 81, qty: 1 }],
          payWith: "at_shop",
          allergensConfirmed: true,
          ...(order.notes ? { notes: order.notes } : {}),
          ...(order.fulfilment ? { fulfilment: order.fulfilment } : {}),
          ...(order.street ? { address: order.street, postcode: order.postcode ?? "" } : {}),
          ...(order.tableToken ? { tableToken: order.tableToken } : {}),
          ...(order.confirmed ? { confirmed: order.confirmed } : {}),
        },
      },
    },
  });
  const answer = (await placed.json()) as { data?: { placeOrder: { order: { number: number } } }; errors?: { message: string }[] };
  expect(answer.errors, JSON.stringify(answer.errors)).toBeUndefined();
  return answer.data!.placeOrder.order.number;
}

/**
 * A customer's order from a table on the shop's floor plan, to pay at the
 * counter: a phone scans the table's card, which opens the table (DAN-130),
 * and orders for it. Its number.
 */
export async function customerAtTable(request: APIRequestContext, shop: CloudShop, tableId: string, order: { name: string; lines?: Line[] }): Promise<number> {
  const { tableCodes } = await cloudGraphql<{ tableCodes: { tableId: string; code: string }[] }>(request, "{ tableCodes { tableId code } }", {}, shop.token);
  const joined = await request.post(`${cloud}/graphql?shop=${shop.address}`, {
    headers: { origin: customerSite || "http://localhost:3001", "do-connecting-ip": caller() },
    data: { query: "mutation($c: String) { joinTable(code: $c) { token } }", variables: { c: tableCodes.find((entry) => entry.tableId === tableId)!.code } },
  });
  const { data } = (await joined.json()) as { data: { joinTable: { token: string } } };
  return customerOrder(request, shop.address, { ...order, tableToken: data.joinTable.token });
}

/** The shop takes bank transfers too, for collection and at its tables, as the owner switches them on with the bank's details. */
export async function takesTransfers(request: APIRequestContext, shop: CloudShop, on = true) {
  const way = { inPerson: true, card: true, bankTransfer: on };
  await cloudGraphql(
    request,
    "mutation($s: OrderingSettingsInput!, $b: BankDetailsInput) { updateOrderingSettings(settings: $s, bank: $b) { __typename } }",
    {
      s: {
        till: true, table: true, collection: true, delivery: false, uberDirect: false, payInPerson: true, stripe: true, bankTransfer: on,
        payments: { table: way, collection: way, delivery: EVERY_WAY(false, true) },
      },
      b: { accountName: "Golden Dragon Ltd", sortCode: "12-34-56", accountNumber: "12345678", referencePrefix: "GD" },
    },
    shop.token,
  );
}

/**
 * A customer's order paid by bank transfer (DAN-272): it waits, off the
 * board, until the shop marks it Paid. The reference the customer sends the
 * money with. With `tableId`, from a phone that has scanned that table's card.
 */
export async function customerTransfer(request: APIRequestContext, shop: CloudShop, order: { name?: string; phone?: string; lines?: Line[]; tableId?: string } = {}): Promise<string> {
  const site = <T>(query: string, variables: Record<string, unknown>) =>
    request
      .post(`${cloud}/graphql?shop=${shop.address}`, { headers: { origin: customerSite || "http://localhost:3001", "do-connecting-ip": caller() }, data: { query, variables } })
      .then(async (answer) => (await answer.json()) as { data?: T; errors?: { message: string }[] });
  let tableToken: string | undefined;
  if (order.tableId) {
    const { tableCodes } = await cloudGraphql<{ tableCodes: { tableId: string; code: string }[] }>(request, "{ tableCodes { tableId code } }", {}, shop.token);
    const joined = await site<{ joinTable: { token: string } }>("mutation($c: String) { joinTable(code: $c) { token } }", { c: tableCodes.find((entry) => entry.tableId === order.tableId)!.code });
    tableToken = joined.data!.joinTable.token;
  }
  const placed = await site<{ placeOrder: { order: { bankReference: string } } }>("mutation($i: PlaceOrderInput!) { placeOrder(input: $i) { order { bankReference } } }", {
    i: {
      customerName: order.name ?? "",
      phone: order.name ? (order.phone ?? `07700 9${String(crypto.randomInt(0, 100_000)).padStart(5, "0")}`) : "",
      lines: order.lines ?? [{ number: 81, qty: 1 }],
      payWith: "bank_transfer",
      allergensConfirmed: true,
      ...(tableToken ? { tableToken } : {}),
    },
  });
  expect(placed.errors, JSON.stringify(placed.errors)).toBeUndefined();
  return placed.data!.placeOrder.order.bankReference;
}

/** An order the owner took at the counter (New order), straight into Preparing. Its id and number. */
export async function counterOrder(
  request: APIRequestContext,
  shop: CloudShop,
  order: { name?: string; phone?: string; lines?: Line[]; pay?: "paid" | "later" } = {},
): Promise<{ id: string; number: number }> {
  const made = await cloudGraphql<{ createOrder: { id: string; number: number } }>(
    request,
    "mutation($i: CreateOrderInput!) { createOrder(input: $i) { id number } }",
    {
      i: {
        source: "counter",
        fulfilment: "collection",
        customerName: order.name ?? "",
        phone: order.phone ?? "",
        lines: order.lines ?? [{ number: 81, qty: 1 }],
        pay: order.pay ?? "paid",
      },
    },
    shop.token,
  );
  return made.createOrder;
}

/** The allergens group as a shop's customers read it: whether they are asked, and when (DAN-199). By the shop's address. */
export async function allergensAsked(request: APIRequestContext, address: string): Promise<{ on: boolean; ask: string }> {
  const read = await request.post(`${cloud}/graphql?shop=${address}`, {
    headers: { origin: customerSite || "http://localhost:3001", "do-connecting-ip": caller() },
    data: { query: "{ constraintGroups { id on ask } }" },
  });
  const { data } = (await read.json()) as { data: { constraintGroups: { id: string; on: boolean; ask: string }[] } };
  const { on, ask } = data.constraintGroups.find((group) => group.id === "allergens")!;
  return { on, ask };
}

/** One item's allergens, changed as the owner does on another device. By the item's number. */
export async function setItemAllergens(request: APIRequestContext, shop: CloudShop, number: number, allergens: string[]) {
  const { catalog } = await cloudGraphql<{ catalog: { items: { id: string; number: number }[] } }>(request, "{ catalog { items { id number } } }", {}, shop.token);
  const { id } = catalog.items.find((item) => item.number === number)!;
  await cloudGraphql(request, "mutation($id: ID!, $p: ItemPatch!) { updateItem(id: $id, patch: $p) { id } }", { id, p: { allergens } }, shop.token);
}

/** An item its owner checked, with none of the 14 allergens to declare: "None of the 14" ticked in place of any. By the item's number. */
export async function noneOfThe14(request: APIRequestContext, shop: CloudShop, number: number) {
  const id = await itemId(request, shop, number);
  await cloudGraphql(request, "mutation($id: ID!, $p: ItemPatch!) { updateItem(id: $id, patch: $p) { id } }", { id, p: { allergens: [], constraints: [], noAllergens: true } }, shop.token);
}

/** An item that only people aged 18 or over may buy (DAN-296): the owner ticks Dan's own age limit on it, beside the allergens it lists. By the item's number. */
export async function adultsOnly(request: APIRequestContext, shop: CloudShop, number: number) {
  const { catalog } = await cloudGraphql<{ catalog: { items: { id: string; number: number; constraints: string[] }[] } }>(request, "{ catalog { items { id number constraints } } }", {}, shop.token);
  const { id, constraints } = catalog.items.find((item) => item.number === number)!;
  await cloudGraphql(request, "mutation($id: ID!, $p: ItemPatch!) { updateItem(id: $id, patch: $p) { id } }", { id, p: { constraints: [...constraints, "age/18"] } }, shop.token);
}

/** An item's id, by its number. */
export async function itemId(request: APIRequestContext, shop: CloudShop, number: number): Promise<string> {
  const { catalog } = await cloudGraphql<{ catalog: { items: { id: string; number: number }[] } }>(request, "{ catalog { items { id number } } }", {}, shop.token);
  return catalog.items.find((item) => item.number === number)!.id;
}

/** One item changed as the owner does on another device: sold out, a draft. By the item's number. */
export async function changeItem(request: APIRequestContext, shop: CloudShop, number: number, patch: { soldOut?: boolean; draft?: boolean }) {
  const id = await itemId(request, shop, number);
  await cloudGraphql(request, "mutation($id: ID!, $p: ItemPatch!) { updateItem(id: $id, patch: $p) { id } }", { id, p: patch }, shop.token);
}

/** How many of an item are left (DAN-138, Dan Pro), set on another device. By the item's number. */
export async function setLeft(request: APIRequestContext, shop: CloudShop, number: number, remaining: number | null) {
  const id = await itemId(request, shop, number);
  await cloudGraphql(request, "mutation($id: ID!, $n: Int) { setItemRemaining(id: $id, remaining: $n) { id } }", { id, n: remaining }, shop.token);
}

/** 100 Set meal for one, with 42 Crispy chilli beef and 81 Egg fried rice in it: from a CSV, the way a shop gets a set. */
export async function setMeal(request: APIRequestContext, shop: CloudShop) {
  const csv = [
    "number,name_en,name_zh,price,category_en,category_zh,allergens,description_en,includes,sold_out",
    "42,Crispy chilli beef,乾炒脆牛,8.10,Beef,牛,gluten;soya,,,",
    "81,Egg fried rice,蛋炒飯,3.90,Rice,飯,eggs;soya;gluten,,,",
    "100,Set meal for one,一人套餐,12.50,Set meals,套餐,,,42x1;81x1,",
  ].join("\n");
  const read = await cloudGraphql<{ importMenuCsv: { id: string } }>(request, "mutation($c: String!) { importMenuCsv(csv: $c) { id } }", { c: csv }, shop.token);
  await cloudGraphql(request, "mutation($id: ID!) { publishMenuImport(id: $id) { id } }", { id: read.importMenuCsv.id }, shop.token);
}

/** Table service on (or off with `on` false), beside collection, each paid in person or by card (DAN-143). */
export async function tableService(request: APIRequestContext, shop: CloudShop, on = true) {
  await cloudGraphql(
    request,
    "mutation($s: OrderingSettingsInput!) { updateOrderingSettings(settings: $s) { __typename } }",
    {
      s: {
        till: true, table: on, collection: true, delivery: false, uberDirect: false, payInPerson: true, stripe: true, bankTransfer: false,
        payments: { table: EVERY_WAY(true, true), collection: EVERY_WAY(true, true), delivery: EVERY_WAY(false, true) },
      },
    },
    shop.token,
  );
}

/** An order to eat in at a table, taken in the dashboard: paid, or to pay at the end. Its id, number and total. */
export async function tableOrder(request: APIRequestContext, shop: CloudShop, table: string, pay: "paid" | "later", lines: Line[] = [{ number: 81, qty: 1 }]) {
  const made = await cloudGraphql<{ createOrder: { id: string; number: number; totalPence: number } }>(
    request,
    "mutation($i: CreateOrderInput!) { createOrder(input: $i) { id number totalPence } }",
    { i: { source: "counter", fulfilment: "eat_in", table, customerName: "", phone: "", lines, pay } },
    shop.token,
  );
  return made.createOrder;
}

/** The shop's orders on its board, as the owner sees them: id, number, customer and column. */
export async function boardOrders(request: APIRequestContext, shop: CloudShop) {
  const found = await cloudGraphql<{ orders: { id: string; number: number; customerName: string; column: string }[] }>(request, "{ orders { id number customerName column } }", {}, shop.token);
  return found.orders;
}

/** Delivery by the shop's own driver beside collection: a £2.50 fee, no minimum, paid by card (no cash on delivery, DAN-118). */
export async function deliveryToo(request: APIRequestContext, shop: CloudShop) {
  await cloudGraphql(
    request,
    "mutation($s: OrderingSettingsInput!) { updateOrderingSettings(settings: $s) { __typename } }",
    {
      s: {
        till: true, table: false, collection: true, delivery: true, uberDirect: false, payInPerson: true, stripe: true, bankTransfer: false,
        deliveryFeePence: 250, deliveryMinimumPence: 0,
        payments: { table: EVERY_WAY(true, true), collection: EVERY_WAY(true, true), delivery: EVERY_WAY(false, true) },
      },
    },
    shop.token,
  );
}

/** Renames the shop, as its owner does in Settings, Shop. */
export async function nameShop(request: APIRequestContext, shop: CloudShop, name: string, nameZh: string) {
  await cloudGraphql(request, "mutation($p: ShopPatch!) { updateShop(patch: $p) { name } }", { p: { name, nameZh } }, shop.token);
}

/** One line of a CSV file, its quoted fields kept whole. */
function csvFields(line: string): string[] {
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  for (let at = 0; at < line.length; at++) {
    const char = line[at];
    if (quoted && char === '"' && line[at + 1] === '"') {
      field += '"';
      at++;
    } else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) {
      fields.push(field);
      field = "";
    } else field += char;
  }
  fields.push(field);
  return fields;
}

/**
 * Golden Dragon's whole menu, from the cloud's own demo seed
 * (server/demo/golden-dragon.csv in the cloud's repository, beside the cloud
 * command): every item the shop has not got yet, in its category. A set
 * meal comes as a plain item, without what it includes. For the README's
 * pictures. Nothing, when the file is not there.
 */
export async function goldenDragonMenu(request: APIRequestContext, shop: CloudShop) {
  const file = path.join(path.resolve(cloudBin), "../../../server/demo/golden-dragon.csv");
  if (!fs.existsSync(file)) return;
  const owner = <T>(query: string, variables: Record<string, unknown> = {}) => cloudGraphql<T>(request, query, variables, shop.token);
  const { catalog } = await owner<{ catalog: { categories: { id: string; nameEn: string }[]; items: { number: number }[] } }>(
    "{ catalog { categories { id nameEn } items { number } } }",
  );
  const categories = new Map(catalog.categories.map((category) => [category.nameEn, category.id]));
  const had = new Set(catalog.items.map((item) => item.number));
  const [header, ...rows] = fs.readFileSync(file, "utf8").split(/\r?\n/).filter((line) => line.trim());
  const columns = csvFields(header);
  for (const row of rows) {
    const value = Object.fromEntries(csvFields(row).map((field, at) => [columns[at], field.trim()]));
    const number = Number(value.number);
    if (had.has(number)) continue;
    if (!categories.has(value.category_en)) {
      const made = await owner<{ createCategory: { id: string } }>("mutation($c: CategoryInput!) { createCategory(input: $c) { id } }", {
        c: { nameEn: value.category_en, nameZh: value.category_zh },
      });
      categories.set(value.category_en, made.createCategory.id);
    }
    await owner("mutation($i: NewItem!) { createItem(input: $i) { id } }", {
      i: {
        number,
        nameEn: value.name_en,
        nameZh: value.name_zh,
        descriptionEn: value.description_en ?? "",
        pricePence: Math.round(Number(value.price) * 100),
        allergens: (value.allergens ?? "").split(";").filter(Boolean),
        categoryId: categories.get(value.category_en),
      },
    });
  }
}

/** Moves an order into any column, as the owner does on the order's page. */
export async function moveTo(request: APIRequestContext, shop: CloudShop, id: string, column: string) {
  await cloudGraphql(request, "mutation($id: ID!, $c: ID!) { moveOrderTo(id: $id, column: $c) { id } }", { id, c: column }, shop.token);
}

/** Signs in on the dashboard as the shop's owner, from the sign-in page, and lands on the Orders page. */
export async function signInOwner(page: Page, shop: CloudShop) {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
  await page.getByLabel("Email").fill(shop.email);
  await page.getByLabel("Password").fill(shop.password);
  await pressesWait(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 20_000 });
}

/** The shop's ordering site. */
export const orderingSite = (shop: CloudShop) => `${customerSite}/${shop.address}`;

type StripeState = {
  intents: { id: string; account: string | null; amount: string; fee: string | null; pending: string | null }[];
  refunds: { id: string; paymentIntent: string | null; account: string | null; feeRefunded: boolean; amount: number; status: string }[];
  /** The payments the cloud cancelled (DAN-145). */
  cancelled: string[];
};
/** What the stand-in Stripe was asked. */
export const stripeAsked = async () => (await (await fetch(`${fakeStripe}/__state`)).json()) as StripeState;

/**
 * Stands in for Stripe.js on a customer's page, before it is opened: a shop
 * that takes cards shows Stripe's own form on the ordering site's checkout
 * (DAN-242), and a test shop's made-up key would never load it.
 */
export const standInStripe = (customer: Page) =>
  customer.route("https://js.stripe.com/**", (route) => route.fulfill({ contentType: "application/javascript", path: path.join(__dirname, "stand-ins", "stripe-js.js") }));

/** Has the stand-in Stripe refuse the customer's payments with these words, or take them again (null). */
export const stripeRefuses = (customer: Page, words: string | null) => customer.evaluate((words) => void ((window as unknown as { stripeRefuses: string | null }).stripeRefuses = words), words);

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

/**
 * Stripe makes (or fails) a refund it held as pending (DAN-131): the stand-in
 * agrees, and the cloud gets Stripe's own notice, signed as Stripe signs it.
 */
export async function refundSettled(request: APIRequestContext, paymentIntent: string, status: "succeeded" | "failed") {
  const refund = (await stripeAsked()).refunds.find((entry) => entry.paymentIntent === paymentIntent)!;
  await fetch(`${fakeStripe}/__refunds/settle?id=${refund.id}&status=${status}`, { method: "POST" });
  const body = JSON.stringify({
    type: "refund.updated",
    account: refund.account,
    data: { object: { id: refund.id, status, amount: refund.amount, payment_intent: paymentIntent } },
  });
  const at = Math.floor(Date.now() / 1000);
  const signature = crypto.createHmac("sha256", webhookSecret).update(`${at}.${body}`).digest("hex");
  const noticed = await request.post(`${cloud}/webhooks/stripe`, { headers: { "stripe-signature": `t=${at},v1=${signature}`, "content-type": "application/json" }, data: body });
  expect(noticed.status()).toBe(200);
}

/** A customer's card order, placed on the shop's customer API and not paid yet: `cardPaid` pays it. A delivery when given a street. */
export async function heldCardOrder(
  request: APIRequestContext,
  shop: CloudShop,
  name: string,
  lines: { number: number; qty: number }[] = [{ number: 81, qty: 2 }],
  { notes, phone, street, postcode }: { notes?: string; phone?: string; street?: string; postcode?: string } = {},
) {
  const delivery = street ? { fulfilment: "delivery", address: street, postcode: postcode ?? "" } : {};
  const placed = await request.post(`${cloud}/graphql?shop=${shop.address}`, {
    headers: { origin: customerSite, "do-connecting-ip": caller() },
    data: {
      query: "mutation($i: PlaceOrderInput!) { placeOrder(input: $i) { order { totalPence clientSecret } } }",
      variables: { i: { customerName: name, phone: phone ?? "07700 900555", lines, payWith: "card", allergensConfirmed: true, ...(notes ? { notes } : {}), ...delivery } },
    },
  });
  const answer = (await placed.json()) as { data?: { placeOrder: { order: { totalPence: number; clientSecret: string } } }; errors?: { message: string }[] };
  expect(answer.errors, JSON.stringify(answer.errors)).toBeUndefined();
  const { totalPence, clientSecret } = answer.data!.placeOrder.order;
  return { intent: clientSecret.split("_secret")[0], totalPence };
}

/** The same, then paid: it reaches the board. */
export async function paidCardOrder(...order: Parameters<typeof heldCardOrder>) {
  const held = await heldCardOrder(...order);
  await cardPaid(order[0], held.intent, held.totalPence);
  return held;
}

/**
 * From the order to paying for it, the three steps of the ordering site's checkout (DAN-218): the allergens confirmed
 * where the order has them, the way to pay tapped (`payWith`, or the first there is), and the name and phone given
 * only where the order needs them (DAN-165), paid on collection or delivered. A table's order, or one paid as it is
 * placed, goes without them: the customer can add them on the order's page after. By card it is Stripe's own form
 * (DAN-242), and the page needs `standInStripe`. A way to pay the shop does not offer yet fails within two seconds,
 * for `toPass` to try again.
 */
export async function checkoutToPay(customer: Page, name: string, payWith?: "card" | "at_shop" | "bank_transfer", phone = `07700 9${String(Date.now()).slice(-5)}`) {
  const shown = customer.getByTestId("checkout-step");
  if ((await shown.getAttribute("data-step")) === "order") await customer.getByTestId("checkout-next").click();
  await expect(shown).toHaveAttribute("data-step", "check");
  const tick = customer.getByTestId("allergen-confirm");
  if (await tick.count()) await tick.check();
  const ways = customer.getByTestId("checkout-method");
  await (payWith ? ways.getByTestId(`pay-${payWith}`) : ways.getByRole("button").first()).click({ timeout: 2000 });
  await expect(shown).toHaveAttribute("data-step", "pay");
  if (payWith) await expect(shown).toHaveAttribute("data-pay", payWith);
  if (await customer.getByTestId("checkout-details").count()) {
    await customer.getByLabel("Name").fill(name);
    await customer.getByLabel("Phone").fill(phone);
  }
}

/** Where something is on the screen, once it is there to be measured: on a slow machine it can be between two drawings, with no box (DAN-211, text 65). */
export async function boxOf(one: Locator) {
  let box: Awaited<ReturnType<Locator["boundingBox"]>> = null;
  await expect(async () => {
    await expect(one).toBeVisible();
    box = await one.boundingBox();
    expect(box).not.toBeNull();
  }).toPass({ timeout: 20_000 });
  return box!;
}

/** Where a domain connected to the ordering site leads: the local cloud is started with DAN_OWN_DOMAIN_CNAME at it. */
export const VERCEL = "b9873fdfead3f38d.vercel-dns-017.com";

/** Sets what the stand-in DNS answers for a name and type. */
export async function dns(request: APIRequestContext, name: string, type: string, data: string | null) {
  const answer = await request.post(`${process.env.DAN_E2E_DNS}/records`, { data: { name, type, answer: data === null ? null : [{ name, type, data }] } });
  expect(answer.ok()).toBeTruthy();
}
