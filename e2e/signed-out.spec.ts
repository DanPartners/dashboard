import { expect, test, type Page } from "@playwright/test";
import { cloudGraphql, cloudShopOn, cloudShopSkip, customerOrder, demoOn, demoSkip, makeCloudShop, openAsOwner, openAsVisitor, sample, type CloudShop } from "./cloud-shop";
import { arrive, ours, soundWaitsForATap, ticket } from "./new-order-sound";
import { openSettings } from "./settings";

/*
 * A sign-in that ends while a tablet stands on the counter (DAN-256): a new
 * password on another device, its 30 days, or signed out elsewhere. The tablet
 * used to go on saying Open and get no more orders. Now it goes to the sign-in
 * page, which says why, and the orders that came meanwhile are heard once
 * someone has signed in again. A lost connection signs nobody out (that is in
 * e2e/connection.spec.ts), and a demo's visitor stays where they are.
 */
const google = process.env.DAN_E2E_GOOGLE ?? "";

const SAYS = "You were signed out. Sign in again to keep taking orders.";
const SAYS_ZH = "你已登出。請重新登入，才可繼續接單。";

const says = (page: Page) => page.getByTestId("signed-out").filter({ visible: true });
/** The sign-in this page has kept. */
const tokenOf = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem("dan.v1") ?? "{}") as { session?: { token: string } }).session?.token ?? "");
/** Ends the page's sign-in in the cloud, and not on the page: to the tablet it is as if its 30 days were up. */
const endSignIn = async (page: Page) => void (await cloudGraphql(page.request, "mutation { logout }", {}, await tokenOf(page)));

/** The sound a tablet makes once as it is signed out (DAN-211, text 73), apart from those of the orders. */
const heard = async (page: Page) => {
  const all = await ours(page);
  const leaving = all.filter((key) => key.startsWith("signed-out "));
  return { leaving: leaving.length, orders: all.filter((key) => !leaving.includes(key)) };
};

async function signInAgain(page: Page, shop: CloudShop, password = shop.password) {
  await page.getByLabel("Email").fill(shop.email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" }).filter({ visible: true })).toBeVisible({ timeout: 20_000 });
}

test.beforeEach(async ({ context }) => {
  await context.addInitScript(soundWaitsForATap);
});

test("a new password on a phone: the counter tablet says it was signed out, and once signed in again rings for the order that came meanwhile", async ({ page, browser }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(150_000);
  const shop = await makeCloudShop(page.request, "signed-out");
  await page.setViewportSize({ width: 1194, height: 834 });
  await openAsOwner(page, shop);
  await page.getByRole("heading", { name: "Orders" }).click();
  const before = await arrive(page, shop, "Ann");
  await expect(async () => expect(await ours(page)).toEqual([before])).toPass({ timeout: 10_000 });

  // The owner sets a new password on their phone.
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await openAsOwner(phone, shop);
  await phone.getByTestId("phone-menu-button").click();
  await openSettings(phone, "account");
  const card = phone.getByTestId("account-password").filter({ visible: true });
  await card.getByTestId("account-password-open").click();
  const change = phone.getByTestId("account-password-form").filter({ visible: true });
  await change.getByLabel("Current password").fill(shop.password);
  await change.getByLabel("New password", { exact: true }).fill("four brand new words");
  await change.getByLabel("Type it again").fill("four brand new words");
  await change.getByRole("button", { name: "Change password" }).click();
  await expect(card.getByTestId("account-password-changed")).toBeVisible();

  // Nobody touches the tablet and no order comes: it is told all the same.
  await expect(says(page)).toHaveText(SAYS, { timeout: 25_000 });
  await expect(page).toHaveURL("/");
  // The phone that set it stays in the shop.
  await expect(card.getByTestId("account-password-changed")).toBeVisible();

  // An order comes meanwhile. The old password no longer opens the shop, and the page still says why it asks.
  const number = await customerOrder(page.request, shop.address, { name: "Bob" });
  await page.getByLabel("Email").fill(shop.email);
  await page.getByLabel("Password").fill(shop.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByTestId("sign-in-error")).toHaveText("That email or password is not right. Check both, then try again.");
  await expect(says(page)).toBeVisible();

  // Signed in again: it is on the board, in New, and rings. The one from before is there too, and does not ring again.
  await signInAgain(page, shop, "four brand new words");
  const { orders } = await cloudGraphql<{ orders: { id: string; number: number }[] }>(page.request, "{ orders { id number } }", {}, await tokenOf(page));
  const missed = orders.find((order) => order.number === number)!.id;
  const inNew = page.locator("section[data-column='new']").filter({ visible: true });
  await expect(inNew.locator(`article[data-order-id="${missed}"]`)).toBeVisible();
  await expect(inNew.locator(`article[data-order-id="${before}"]`)).toBeVisible();
  await expect(async () => expect(await heard(page)).toEqual({ leaving: 1, orders: [before, missed].sort() })).toPass({ timeout: 10_000 });

  // Orders arrive live again, and one who signs out themselves is told nothing.
  const next = await arrive(page, { ...shop, token: await tokenOf(page) }, "Cat");
  await expect(ticket(page, next)).toBeVisible();
  await expect(async () => expect(await heard(page)).toEqual({ leaving: 1, orders: [before, missed, next].sort() })).toPass({ timeout: 10_000 });
  await openSettings(page, "account");
  await page.getByTestId("sign-out").filter({ visible: true }).click();
  // The shop is open, so it asks first (DAN-270): the phone goes on with it.
  await expect(page.getByTestId("sign-out-question")).toContainText("3 orders are not finished.");
  await page.getByTestId("sign-out-only").click();
  await expect(page.getByTestId("sign-in")).toBeVisible();
  await expect(page.getByTestId("signed-out")).toHaveCount(0);
  await phone.context().close();
});

test("past its time, the next order or the next tap leads to the sign-in page, which still says why after a reload", async ({ page }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(150_000);
  const shop = await makeCloudShop(page.request, "signed-out-late");
  await openAsOwner(page, shop);
  const light = page.getByTestId("connection-status").filter({ visible: true });
  await expect(light).toHaveAttribute("data-cloud", "connected", { timeout: 20_000 });

  // The next order: the cloud tells the tablet that it is signed out, and nothing of the order.
  await endSignIn(page);
  const first = await arrive(page, shop, "Ann");
  await expect(says(page)).toHaveText(SAYS, { timeout: 5_000 });
  await expect(page).toHaveURL("/");
  await page.reload();
  await expect(says(page)).toHaveText(SAYS);
  // In Chinese, on a tablet that reads Chinese.
  await page.evaluate(() => localStorage.setItem("dan.v1", JSON.stringify({ ...JSON.parse(localStorage.getItem("dan.v1")!), locale: "zh-Hant" })));
  await page.reload();
  await expect(says(page)).toHaveText(SAYS_ZH);
  await page.evaluate(() => localStorage.setItem("dan.v1", JSON.stringify({ ...JSON.parse(localStorage.getItem("dan.v1")!), locale: "en" })));
  await page.reload();
  // The tap that signs in is also the one that lets the page play sound: started again, it knows none of the orders in New, and rings.
  await signInAgain(page, shop);
  await expect(ticket(page, first)).toBeVisible();
  await expect(async () => expect(await ours(page)).toEqual([first])).toPass({ timeout: 10_000 });

  // The next tap: a button on a ticket.
  await expect(light).toHaveAttribute("data-cloud", "connected", { timeout: 20_000 });
  await endSignIn(page);
  await ticket(page, first).getByTestId("docket-paid").click();
  await expect(says(page)).toHaveText(SAYS, { timeout: 5_000 });

  // The Open switch.
  await signInAgain(page, shop);
  await expect(light).toHaveAttribute("data-cloud", "connected", { timeout: 20_000 });
  await endSignIn(page);
  await page.getByTestId("open-switch").filter({ visible: true }).click();
  await expect(says(page)).toHaveText(SAYS, { timeout: 5_000 });
  // The tap on the ticket did nothing: it is still to pay.
  const { orders } = await cloudGraphql<{ orders: { id: string; payment: { status: string } }[] }>(page.request, "{ orders { id payment { status } } }", {}, shop.token);
  expect(orders.find((order) => order.id === first)?.payment.status).toBe("due");
});

test("a sign-in that ends before the cloud has said where it leads goes back to the sign-in page, which says why", async ({ page }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(90_000);
  const shop = await makeCloudShop(page.request, "signed-out-early");
  // The cloud is slow to say whether the set-up is finished, which decides the page that a sign-in opens.
  let answer: () => void = () => undefined;
  const slow = new Promise<void>((resolve) => (answer = resolve));
  let asked = 0;
  await page.route("**/graphql", async (route) => {
    if ((route.request().postData() ?? "").includes("{ setup {")) {
      asked += 1;
      await slow;
    }
    await route.fallback();
  });
  await page.goto("/");
  await page.getByLabel("Email").fill(shop.email);
  await page.getByLabel("Password").fill(shop.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // Both the sign-in and the page behind it have asked.
  await expect.poll(() => asked, { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  await endSignIn(page);
  // The refusal is what tells the page. It used to go on to Orders all the same, with nobody signed in, and stayed at the opening screen.
  answer();
  await expect(says(page)).toHaveText(SAYS, { timeout: 10_000 });
  await expect(page).toHaveURL("/");
});

test("a demo's visitor whose sign-in ended stays on the board, with what they had moved", async ({ page }) => {
  test.skip(!demoOn, demoSkip);
  test.setTimeout(90_000);
  const token = await openAsVisitor(page);
  const seen: string[] = [];
  page.on("framenavigated", (frame) => void (frame === page.mainFrame() && seen.push(new URL(frame.url()).pathname)));
  await sample(page, 2).getByRole("button", { name: "Accept" }).click();
  const moved = page.locator("section[data-column='preparing']").filter({ visible: true }).locator('article[data-order-id="sample-2"]');
  await expect(moved).toBeVisible();

  await endSignIn(page);
  await expect(async () => {
    const now = await tokenOf(page);
    expect(now).not.toBe("");
    expect(now).not.toBe(token);
  }).toPass({ timeout: 25_000 });
  await expect(page.getByTestId("connection-status").filter({ visible: true })).toHaveAttribute("data-cloud", "connected", { timeout: 20_000 });
  await expect(moved).toBeVisible();
  await expect(page.getByTestId("visitor-note")).toBeVisible();
  expect(seen).not.toContain("/");
  await expect(page).toHaveURL("/shop/orders");
});

test("a demo that Dan has taken away leads its visitor to the sign-in page, which says so", async ({ page }) => {
  test.skip(!demoOn || !google, `${demoSkip} And the admin app's stand-in for Google (DAN_E2E_GOOGLE), for Dan's own sign-in.`);
  test.setTimeout(90_000);
  const { idToken } = (await (await fetch(`${google}/token?email=admin@slashie.app&verified=true`)).json()) as { idToken: string };
  const dan = (await cloudGraphql<{ signInAdmin: { token: string } }>(page.request, "mutation($t: String!) { signInAdmin(googleIdToken: $t) { token } }", { t: idToken })).signInAdmin.token;
  const address = `gone-${Date.now().toString(36)}`;
  await cloudGraphql(page.request, "mutation($input: NewDemoShopInput!) { createDemoShop(input: $input) { id } }", { input: { addressName: address, name: "Gone soon", nameZh: "", from: "demo" } }, dan);
  await openAsVisitor(page, address);

  await cloudGraphql(page.request, "mutation($shop: String!) { removeDemoShop(shop: $shop) }", { shop: address }, dan);
  await expect(page.getByTestId("demo-failed").filter({ visible: true })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("sign-in")).toBeVisible();
  await expect(page.getByTestId("signed-out")).toHaveCount(0);
});

test("an address with no page says so, and the first Tab passes the menu, in this device's language (DAN-300)", async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(page.locator("h1")).toHaveText("Page not found");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to the page" })).toBeFocused();
  await page.evaluate(() => {
    const kept = JSON.parse(localStorage.getItem("dan.v1") ?? "{}") as object;
    localStorage.setItem("dan.v1", JSON.stringify({ ...kept, locale: "zh-Hant" }));
  });
  await page.reload();
  await expect(page.locator("h1")).toHaveText("找不到這個頁面");
  await expect(page.getByRole("link", { name: "跳到頁面內容" })).toHaveCount(1);
  await page.getByRole("link", { name: "打開管理介面" }).click();
  await expect(page).toHaveURL(/\/$/);
});
