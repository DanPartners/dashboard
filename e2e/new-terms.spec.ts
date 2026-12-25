import { expect, test, type Page } from "@playwright/test";
import { answerShop } from "./ai-fixture";

/**
 * Dan's terms, still to accept, in a shop at work (DAN-270), without a Dan
 * cloud: a band on every page while customers can order or something is left
 * to finish, the terms over the page that is open, and the whole page once
 * the shop is closed. And signing out of a shop that is open. The shop's
 * answers are stood in for here, as in e2e/closed-overlay.spec.ts: the test
 * cloud's terms are every spec's, so none of them can publish new ones.
 */

const order = (number: number, column = "preparing") => ({
  id: `order-${number}`,
  number,
  createdAt: "2026-12-19T11:40:00.000Z",
  source: "online",
  fulfilment: "collection",
  status: column,
  column,
  columnAt: "2026-12-19T11:40:00.000Z",
  columnRemap: false,
  customerName: "Ann",
  phone: "",
  address: "",
  notes: "",
  table: null,
  lines: [{ itemId: "item-23", number: 23, nameEn: "Salt and pepper chicken wings", nameZh: "椒鹽雞翼", qty: 1, unitPricePence: 780, kind: "item", components: [], options: [], addons: [] }],
  totalPence: 780,
  addons: [],
  payment: { method: "card", status: "paid" },
});

type Shop = {
  open: boolean;
  orders: ReturnType<typeof order>[];
  /** The version in force, and the one the owner accepted last: none, for a shop from before Dan had terms. */
  inForce: string;
  accepted: string | null;
  /** What the shop's devices asked the cloud to change, in order. */
  did: string[];
  /** The cloud does not answer when the shop is opened or closed. */
  deaf?: boolean;
  /** A slow line: the next answer about Dan's terms is written now, and arrives when this is done. */
  late?: Promise<void>;
  /** Dan's fee in percent, and whether the owner has said yes to it. Left out: this shop's page of payments is not looked at. */
  deal?: { percent: number; accepted: boolean };
};
const atWork = (more: Partial<Shop> = {}): Shop => ({ open: true, orders: [], inForce: "v2", accepted: "v1", did: [], ...more });

const danTerms = (shop: Shop) => ({
  needsAcceptance: shop.accepted !== shop.inForce,
  terms: { version: shop.inForce, text: `Dan's terms for shops, ${shop.inForce}.\n\n${"You are the seller. ".repeat(120)}` },
  accepted: shop.accepted ? { termsVersion: shop.accepted, ownerName: "Mei Chan", ownerEmail: "mei@e2e.example", acceptedAt: "2026-12-01T10:00:00.000Z" } : null,
});

/** Dan Plan's answer, for a shop with a deal: ready for cards but for the owner's yes. */
const payments = (shop: Shop) => {
  const deal = { freeCardOrders: 0, percentBp: shop.deal!.percent * 100, fixedPence: 10, capPence: 100, offerOrdersPerMonth: 0, offerMonths: 0 };
  return {
    available: true,
    connected: true,
    cardPayments: shop.deal!.accepted,
    accountReady: true,
    payoutsEnabled: true,
    deal,
    cardOrdersPaid: 0,
    terms: danTerms(shop).terms,
    agreement: shop.deal!.accepted ? { termsVersion: shop.inForce, deal, ownerName: "Mei Chan", ownerEmail: "mei@e2e.example", acceptedAt: "2026-12-19T12:00:00.000Z" } : null,
    needsAcceptance: !shop.deal!.accepted,
    offer: null,
    till: null,
    squareAvailable: false,
    squareConnected: false,
    squareReady: false,
    squareLocationId: null,
    squareLocations: [],
    squareProblem: null,
    squareRevoked: false,
    squareMappings: [],
    squareEnvironment: null,
  };
};

type Who = { locale?: "en" | "zh-Hant"; role?: "owner" | "demo"; support?: boolean; locked?: boolean };

async function standIn(page: Page, shop: Shop, { locale = "en", role = "owner", support = false, locked = false }: Who = {}) {
  await page.route("**/graphql", async (route) => {
    const { query = "", variables = {} } = route.request().postDataJSON() as { query?: string; variables?: Record<string, unknown> };
    const say = (data: unknown) => route.fulfill({ json: { data } });
    if (query.includes("setOpen")) {
      shop.did.push(variables.open ? "open" : "close");
      if (shop.deaf) return route.abort();
      shop.open = variables.open === true;
      return say({ setOpen: { open: shop.open, reason: "owner", since: "2026-12-19T12:00:00.000Z" } });
    }
    if (query.includes("acceptDanTerms")) {
      shop.did.push(`accept ${String(variables.termsVersion)} as ${String(variables.name)}`);
      if (variables.termsVersion !== shop.inForce) return route.fulfill({ json: { data: null, errors: [{ message: "Dan's terms have changed.", extensions: { code: "terms_changed" } }] } });
      shop.accepted = shop.inForce;
      return say({ acceptDanTerms: danTerms(shop) });
    }
    if (shop.deal && query.includes("acceptTerms")) {
      const asked = variables.deal as { percentBp: number };
      shop.did.push(`agree to ${asked.percentBp / 100}% and ${String(variables.termsVersion)}`);
      if (variables.termsVersion !== shop.inForce || asked.percentBp !== shop.deal.percent * 100) {
        return route.fulfill({ json: { data: null, errors: [{ message: "Dan's terms or the deal have changed.", extensions: { code: "agreement_changed" } }] } });
      }
      shop.deal.accepted = true;
      shop.accepted = shop.inForce;
      return say({ acceptTerms: payments(shop) });
    }
    if (shop.deal && query.startsWith("query { payments {")) return say({ payments: payments(shop) });
    if (query.includes("logout")) {
      shop.did.push("sign out");
      return say({ logout: true });
    }
    if (query.includes("danTerms")) {
      const answer = danTerms(shop);
      const { late } = shop;
      shop.late = undefined;
      await late;
      return say({ danTerms: answer });
    }
    if (query.includes("awaitingPayments")) return say({ awaitingPayments: [] });
    if (query.includes("me {")) return say({ me: { email: "mei@e2e.example" } });
    const data = answerShop(query, variables, "PRO");
    if (!data) return route.fulfill({ status: 400, json: { errors: [{ message: "Cannot query field" }] } });
    if ("orders" in data) return say({ ...data, orders: shop.orders });
    if ("opening" in data) return say({ ...data, opening: { open: shop.open, reason: "owner", since: "2026-12-19T12:00:00.000Z" } });
    return say(data);
  });
  await page.routeWebSocket(/graphql\/ws/, (socket) => {
    socket.onMessage((message) => {
      if (String(message).includes("connection_init")) socket.send(JSON.stringify({ type: "connection_ack" }));
    });
  });
  const session = {
    mode: "remote",
    home: "cloud",
    serverUrl: "http://localhost:3000",
    token: "visual-token",
    cloudUrl: "http://localhost:3000",
    cloudToken: "visual-token",
    addressName: "golden-dragon",
    shopAddress: "http://localhost:3001/golden-dragon",
    shop: { id: "golden-dragon", name: "Golden Dragon", nameZh: "金龍", address: "48 High Street, Watford WD17 2BS", city: "Watford", phone: "01923 220418" },
    staff: { id: "mei", name: "Mei", role },
    ...(support ? { support: { endsAt: new Date(Date.now() + 20 * 60_000).toISOString() } } : {}),
  };
  await page.addInitScript(
    (value) => {
      if (!localStorage.getItem("dan.v1")) localStorage.setItem("dan.v1", JSON.stringify(value));
    },
    { version: 1, session, locale, focus: locked ? { position: "board" } : null, orderingAddress: null, soundMuted: true, ordersLayout: "board", printOnAccept: false },
  );
}

const band = (page: Page) => page.getByTestId("terms-band");
const terms = (page: Page) => page.getByTestId("terms-gate");
/** The Open switch in the menu that this width shows. */
const flip = (page: Page) => page.getByTestId("open-switch").filter({ visible: true }).click();
/** The tab is looked at again, after another. */
const lookAgain = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** The owner's name and tick, and the button. */
async function accept(page: Page) {
  await page.getByLabel("Your full name").fill("Mei Chan");
  await page.getByTestId("terms-agree").check();
  await page.getByTestId("terms-accept").click();
}

test.beforeEach(({}, testInfo) => testInfo.setTimeout(90_000));

test("while the shop is open, new terms are a band on every page, read over the page and gone once accepted", async ({ page }) => {
  const shop = atWork({ orders: [order(7)] });
  await standIn(page, shop);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/shop/orders");
  await expect(band(page)).toContainText("Dan's terms have changed. The owner needs to read and accept them.", { timeout: 45_000 });
  // The orders are there, and nothing lies over them.
  await expect(page.getByTestId("board-columns")).toContainText("#0007");
  await expect(terms(page)).toHaveCount(0);
  await page.getByTestId("side-menu").getByRole("link", { name: /^Menu/ }).click();
  await expect(page).toHaveURL(/\/shop\/menu$/);
  await expect(band(page)).toBeVisible();

  // Something half typed on the page that is open.
  await page.goto("/shop/settings/account");
  await page.getByTestId("account-password-open").click();
  await page.getByLabel("New password", { exact: true }).fill("three small words");
  await band(page).getByTestId("terms-band-read").click();
  await expect(terms(page)).toContainText("Dan's terms have changed since you accepted version v1.");
  await expect(terms(page)).toContainText("You can go on with your orders while you decide.");
  await expect(terms(page).getByTestId("terms-text")).toContainText("Dan's terms for shops, v2.");
  // Two ways back: the button, and Escape.
  await terms(page).getByTestId("terms-back").click();
  await expect(terms(page)).toHaveCount(0);
  await band(page).getByTestId("terms-band-read").click();
  await expect(terms(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(terms(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/shop\/settings\/account$/);
  await expect(page.getByLabel("New password", { exact: true })).toHaveValue("three small words");

  await band(page).getByTestId("terms-band-read").click();
  await terms(page).getByTestId("terms-accept").click();
  await expect(terms(page).getByTestId("terms-gate-message")).toHaveText("Type your name and tick the box to accept.");
  await accept(page);
  await expect(terms(page)).toHaveCount(0);
  await expect(band(page)).toHaveCount(0);
  await expect(page.getByLabel("New password", { exact: true })).toHaveValue("three small words");
  expect(shop.did).toEqual(["accept v2 as Mei Chan"]);
});

test("a shop that never accepted any reads that Dan has published them, in both languages, on the smallest phone", async ({ page }) => {
  await standIn(page, atWork({ accepted: null }), { locale: "zh-Hant" });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/shop/orders");
  await expect(band(page)).toContainText("Dan 已公布條款，請店主閱讀並接受。", { timeout: 45_000 });
  expect(await sideways(page)).toBe(0);
  // The first line is there to read, on a page whose top is held by the board's own bar.
  const covered = await band(page).locator("p").evaluate((words) => {
    const box = words.getBoundingClientRect();
    return !words.contains(document.elementFromPoint(box.left + 4, box.top + 4));
  });
  expect(covered).toBe(false);
  const read = band(page).getByRole("button", { name: "閱讀條款" });
  expect((await read.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await read.click();
  await expect(terms(page)).toContainText("Dan 已公布店舖條款。");
  await expect(terms(page)).toContainText("考慮期間，你可照常處理訂單。");
  expect(await terms(page).evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  await terms(page).getByRole("button", { name: "返回" }).click();
  await page.evaluate(() => localStorage.setItem("dan.v1", JSON.stringify({ ...JSON.parse(localStorage.getItem("dan.v1")!), locale: "en" })));
  await page.reload();
  await expect(band(page)).toContainText("Dan has published its terms. The owner needs to read and accept them.", { timeout: 45_000 });
  expect(await sideways(page)).toBe(0);
});

test("a tablet locked to the board shows the band, and the terms open and close over it without unlocking it", async ({ page }) => {
  await standIn(page, atWork({ orders: [order(7)] }), { locked: true });
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto("/shop/orders");
  await expect(band(page)).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("focus-status")).toBeVisible();
  await band(page).getByTestId("terms-band-read").click();
  await expect(terms(page)).toBeVisible();
  await terms(page).getByTestId("terms-back").click();
  await expect(page.getByTestId("focus-status")).toBeVisible();
  await expect(page.getByTestId("focus-unlock")).toBeVisible();
  await expect(page.getByText("#0007")).toBeVisible();
});

test("closed with an order still to finish the band stays; with nothing left, the terms come before anything else", async ({ page }) => {
  const shop = atWork({ orders: [order(7)] });
  await standIn(page, shop);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/shop/menu");
  await expect(band(page)).toBeVisible({ timeout: 45_000 });
  await flip(page);
  await expect(page.getByTestId("closed-band")).toBeVisible();
  await expect(band(page)).toBeVisible();
  await expect(terms(page)).toHaveCount(0);

  // The order is finished on another device: this page hears of it as it connects again.
  shop.orders = [order(7, "completed")];
  await page.reload();
  await expect(terms(page)).toBeVisible({ timeout: 45_000 });
  await expect(terms(page)).toContainText("Please read the new terms and accept them to carry on.");
  await expect(terms(page)).toContainText("Golden Dragon");
  await expect(terms(page).getByTestId("terms-back")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(terms(page)).toBeVisible();
  // It can be read in the other language, and left.
  await terms(page).getByRole("button", { name: "繁體中文" }).click();
  await expect(terms(page)).toContainText("請閱讀新條款並接受，然後繼續。");
  await terms(page).getByRole("button", { name: "English" }).click();
  await expect(terms(page).getByTestId("sign-out")).toBeVisible();
  await accept(page);
  await expect(terms(page)).toHaveCount(0);
  await expect(page.getByTestId("closed-band")).toBeVisible();
  expect(shop.did).toEqual(["close", "accept v2 as Mei Chan"]);
});

test("closing a shop with nothing left to finish brings the terms at once", async ({ page }) => {
  await standIn(page, atWork());
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/shop/orders");
  await expect(band(page)).toBeVisible({ timeout: 45_000 });
  await flip(page);
  await expect(terms(page)).toBeVisible();
  await expect(terms(page).getByTestId("terms-back")).toHaveCount(0);
});

test("opening the shop asks for the terms first: back leaves it closed, a yes opens it", async ({ page }) => {
  const shop = atWork({ open: false, orders: [order(7)] });
  await standIn(page, shop);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/shop/orders");
  await expect(page.getByTestId("closed-line-says")).toBeVisible({ timeout: 45_000 });
  await page.getByTestId("closed-line-open").click();
  await expect(terms(page)).toContainText("The owner needs to read and accept them before the shop opens.");
  await terms(page).getByTestId("terms-back").click();
  await expect(terms(page)).toHaveCount(0);
  await expect(page.getByTestId("closed-line-open")).toBeEnabled();
  expect(shop.did).toEqual([]);

  // The switch in the menu asks the same.
  await flip(page);
  await expect(terms(page).getByTestId("terms-accept")).toHaveText("Accept and open the shop");
  await accept(page);
  await expect(terms(page)).toHaveCount(0);
  await expect(page.getByTestId("open-switch-menu")).toHaveAttribute("data-open", "true");
  expect(shop.did).toEqual(["accept v2 as Mei Chan", "open"]);
});

test("terms published while a closed shop's page was open are asked for as the shop is opened", async ({ page }) => {
  const shop = atWork({ open: false, accepted: "v2" });
  await standIn(page, shop);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/shop/orders");
  await expect(page.getByTestId("closed-shop-open")).toBeEnabled({ timeout: 45_000 });
  await expect(terms(page)).toHaveCount(0);
  shop.inForce = "v3";
  await page.getByTestId("closed-shop-open").click();
  await expect(terms(page)).toContainText("Dan's terms have changed since you accepted version v2.");
  // Dan publishes once more while they are read: the yes was to the old ones, so the new ones are shown.
  shop.inForce = "v4";
  await accept(page);
  await expect(terms(page).getByTestId("terms-gate-message")).toHaveText("Dan's terms have just changed. Read them again, then accept.");
  await expect(terms(page).getByTestId("terms-version")).toHaveText("v4");
  await expect(terms(page).getByTestId("terms-agree")).not.toBeChecked();
  await accept(page);
  await expect(terms(page)).toHaveCount(0);
  await expect(page.getByTestId("closed-shop-overlay")).toHaveCount(0);
  expect(shop.did).toEqual(["accept v3 as Mei Chan", "accept v4 as Mei Chan", "open"]);
});

test("a yes on another device, heard before this one's own slow answer, opens the shop with no question", async ({ page }) => {
  const shop = atWork({ open: false, orders: [order(7)] });
  await standIn(page, shop);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/shop/orders");
  await expect(band(page)).toBeVisible({ timeout: 45_000 });
  let arrive = () => {};
  shop.late = new Promise<void>((done) => {
    arrive = done;
  });
  await page.getByTestId("closed-line-open").click();
  await expect.poll(() => shop.late).toBeUndefined();
  shop.accepted = "v2";
  await lookAgain(page);
  await expect(band(page)).toHaveCount(0);
  arrive();
  await expect(page.getByTestId("closed-line-says")).toHaveCount(0);
  await expect(terms(page)).toHaveCount(0);
  expect(shop.did).toEqual(["open"]);
});

test("accepted on another device, the band goes here too", async ({ page }) => {
  const shop = atWork();
  await standIn(page, shop);
  await page.goto("/shop/orders");
  await expect(band(page)).toBeVisible({ timeout: 45_000 });
  shop.accepted = "v2";
  await lookAgain(page);
  await expect(band(page)).toHaveCount(0);
  // And new ones are found the same way.
  shop.inForce = "v3";
  await lookAgain(page);
  await expect(band(page)).toBeVisible();
});

test("on Dan Plan, a yes to a deal that has changed meanwhile brings the new deal and terms, with the tick taken out", async ({ page }) => {
  const shop = atWork({ accepted: "v2", deal: { percent: 1, accepted: false } });
  await standIn(page, shop);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/shop/settings/account");
  const box = page.getByTestId("deal-accept");
  await expect(box).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("deal-words")).toContainText("1% + 10p");
  // The terms were accepted before, so the box asks for the deal alone.
  await expect(box.getByTestId("terms-text")).toHaveCount(0);

  // Dan changes both while the owner reads.
  shop.inForce = "v3";
  shop.deal = { percent: 2, accepted: false };
  await page.getByLabel("Your full name").fill("Mei Chan");
  await page.getByTestId("deal-agree").check();
  await page.getByTestId("deal-accept-button").click();
  await expect(box.getByTestId("deal-changed")).toHaveText("The terms or your deal have just changed. Read them again, then accept.");
  await expect(box.getByTestId("deal-changed")).toBeFocused();
  await expect(box.getByTestId("deal-changed")).toBeInViewport();
  await expect(page.getByTestId("deal-words")).toContainText("2% + 10p");
  await expect(box.getByTestId("terms-text")).toContainText("Dan's terms for shops, v3.");
  await expect(page.getByTestId("deal-agree")).not.toBeChecked();
  await expect(page.getByLabel("Your full name")).toHaveValue("Mei Chan");

  // The next yes is to the new ones, and it was to the terms too: no band asks for them any more.
  await page.getByTestId("deal-agree").check();
  await page.getByTestId("deal-accept-button").click();
  await expect(box).toHaveCount(0);
  await expect(page.getByTestId("dan-terms")).toContainText("v3");
  await expect(band(page)).toHaveCount(0);
  expect(shop.did).toEqual(["agree to 1% and v2", "agree to 2% and v3"]);
});

test("neither a demo's visitor nor Dan's support session is asked, for the terms or on leaving", async ({ page, browser }) => {
  const visited = atWork({ orders: [order(7)] });
  await standIn(page, visited, { role: "demo" });
  await page.goto("/shop/settings/account");
  await expect(page.getByTestId("sign-out").filter({ visible: true })).toBeVisible({ timeout: 45_000 });
  await expect(band(page)).toHaveCount(0);
  await page.getByTestId("sign-out").filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(visited.did).toEqual(["sign out"]);

  const helped = atWork({ orders: [order(7)] });
  const other = await browser.newPage();
  await standIn(other, helped, { support: true });
  await other.goto("/shop/settings/account");
  await expect(other.getByTestId("account-sign-out").getByTestId("sign-out")).toBeVisible({ timeout: 45_000 });
  await expect(band(other)).toHaveCount(0);
  await other.getByTestId("account-sign-out").getByTestId("sign-out").click();
  await expect(other).toHaveURL(/\/$/);
  expect(helped.did).toEqual(["sign out"]);
  await other.close();
});

test("signing out of an open shop asks first, and closes it when told to", async ({ page }) => {
  const shop = atWork({ accepted: "v2", orders: [order(7), order(8), order(9), order(6, "completed")] });
  await standIn(page, shop);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/shop/settings/account");
  const ask = page.getByTestId("sign-out-question");
  const signOut = page.getByTestId("account-sign-out").getByTestId("sign-out");
  await expect(signOut).toBeVisible({ timeout: 45_000 });
  // The page has no heading for a question that nobody has asked.
  await expect(ask).toHaveCount(0);
  await signOut.click();
  await expect(ask.getByRole("heading")).toHaveText("The shop is still open. Close it and sign out?");
  await expect(ask.getByTestId("sign-out-left")).toHaveText("3 orders are not finished.");
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(ask).toBeHidden();
  await expect(signOut).toBeFocused();
  expect(shop.did).toEqual([]);

  await signOut.click();
  await ask.getByRole("button", { name: "Close the shop and sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(shop.did).toEqual(["close", "sign out"]);
});

test("a cloud that does not answer: the shop is not closed, the device stays signed in and says so, and can still sign out", async ({ page }) => {
  const shop = atWork({ accepted: "v2", orders: [order(7)], deaf: true });
  await standIn(page, shop, { locale: "zh-Hant" });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/shop/settings/account");
  const ask = page.getByTestId("sign-out-question");
  await page.getByTestId("account-sign-out").getByTestId("sign-out").click({ timeout: 45_000 });
  await expect(ask.getByRole("heading")).toHaveText("店舖仍在營業中。要暫停接單並登出嗎？");
  await expect(ask.getByTestId("sign-out-left")).toHaveText("還有 1 張訂單未完成。");
  expect(await sideways(page)).toBe(0);
  await ask.getByRole("button", { name: "暫停接單並登出" }).click();
  await expect(ask.getByRole("alert")).toContainText("你仍在登入狀態，店舖可能仍在營業中。");
  await expect(page).toHaveURL(/\/shop\/settings\/account$/);
  await ask.getByRole("button", { name: "只登出" }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(shop.did).toEqual(["close", "sign out"]);
});

test("a closed shop signs out with no question", async ({ page }) => {
  const shop = atWork({ open: false, accepted: "v2", orders: [order(7)] });
  await standIn(page, shop);
  await page.goto("/shop/settings/account");
  await page.getByTestId("account-sign-out").getByTestId("sign-out").click({ timeout: 45_000 });
  await expect(page).toHaveURL(/\/$/);
  expect(shop.did).toEqual(["sign out"]);
});
