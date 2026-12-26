import { expect, test } from "@playwright/test";
import { demoOn, demoSkip, pressesWait, sample } from "./cloud-shop";
import { openSettings } from "./settings";

/**
 * The first page, and trying a demo shop from it (DAN-111): the cloud lists
 * its demo shops, and a visitor signs in to one with no password. Needs the
 * local Dan cloud, which seeds them as it starts (e2e/cloud-shop.ts).
 */
test.skip(!demoOn, demoSkip);

test.beforeEach(async ({ page }) => {
  await pressesWait(page);
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload();
});

test("the first page is the owner's sign-in, and Try the demo opens a demo shop from the cloud's list", async ({ page }) => {
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
  // The first page signs in to the shop in the Dan cloud. Only the owner signs in:
  // there is no staff PIN and no shop server to connect to (RK, 1 Dec 2026, DAN-94).
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Staff PIN" })).toHaveCount(0);
  // The page that connected to a shop server by its address forwards here.
  await page.goto("/connect");
  await expect(page).toHaveURL(/localhost:3000\/$/);
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  // Try the demo lists the cloud's demo shops: a name in English and Chinese, a logo, and its ordering page.
  // (The page a link left behind can stay in the document, hidden: take the button on show.)
  await page.getByTestId("demo-button").filter({ visible: true }).click();
  const picker = page.getByTestId("demo-picker").filter({ visible: true });
  await expect(picker).toBeVisible();
  const takoyaki = picker.locator('[data-testid="demo-shop"][data-address="demo"]');
  await expect(takoyaki).toContainText("Takoyaki Party");
  await expect(takoyaki).toContainText("章魚燒派對");
  await expect(picker.locator('[data-testid="demo-shop"][data-address="pearl-party"]')).toContainText("Pearl Party");
  const ordering = takoyaki.getByTestId("demo-ordering-link");
  await expect(ordering).toHaveAttribute("href", /\/demo$/);
  await expect(ordering).toHaveAttribute("target", "_blank");
  await expect(ordering).toHaveAttribute("rel", "noopener noreferrer");

  // Open: the shop's Orders page, as its staff, with no password.
  await takoyaki.getByTestId("demo-open").click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Takoyaki Party").first()).toBeVisible();
  await expect(page.getByTestId("connection-status").filter({ visible: true })).toContainText("Demo");
  await expect(page.getByTestId("visitor-note")).toBeVisible();
  await expect(page.getByTestId("signed-in-as")).toContainText("Demo visitor");
  // The side menu's foot opens the shop's ordering site, what its customers see, in a new tab (RK, 17 Dec 2026):
  // its QR code over its address, which is the link's title (RK, 20 Dec 2026, DAN-172).
  const site = page.getByTestId("view-ordering-site");
  await expect(site.getByTestId("ordering-site-address")).toHaveText(/^[^/]+\/demo$/);
  await expect(site.locator("svg[data-qr]")).toHaveAttribute("data-qr", /\/demo$/);
  await expect(site).toHaveAccessibleName(/^View ordering site: .+\/demo$/);
  await expect(site).toHaveAttribute("href", /\/demo$/);
  await expect(site).toHaveAttribute("target", "_blank");
  await expect(site).toHaveAttribute("rel", "noopener noreferrer");
  // Four samples, each saying so: two in New (To pay and Paid, DAN-118), then one in each of Preparing and Ready. No New order.
  for (const n of [1, 2, 3, 4] as const) await expect(sample(page, n).getByTestId("docket-sample")).toHaveText("Sample");
  await expect(page.locator("section[data-column='new']").locator('article[data-to-pay="true"][data-order-id="sample-1"]')).toBeVisible();
  await expect(page.locator("section[data-column='new']").locator('article[data-to-pay="false"][data-order-id="sample-2"]')).toBeVisible();
  await expect(page.locator("section[data-column='preparing']").locator('[data-order-id="sample-3"]')).toBeVisible();
  await expect(page.locator("section[data-column='ready']").locator('[data-order-id="sample-4"]')).toBeVisible();
  await expect(page.getByTestId("create-order")).toHaveCount(0);

  // A ticket opens its page, with nothing to change on it.
  await sample(page, 1).getByTestId("docket-number").click();
  const own = page.getByTestId("order-screen").filter({ visible: true });
  await expect(own).toBeVisible();
  await expect(own.getByTestId("order-actions")).toHaveCount(0);
  await own.getByRole("link", { name: "Back to orders" }).click();

  // Leave the demo, in place of Sign out, under Settings, Account (DAN-161): back to the first page.
  await expect(page.getByRole("navigation", { name: "Dan" }).first().getByTestId("sign-out")).toHaveCount(0);
  await openSettings(page, "account");
  await expect(page.getByTestId("account-password")).toHaveCount(0);
  await expect(page.getByTestId("account-plan")).toHaveCount(0);
  // A visitor has no account of their own (DAN-176): who they are and the shop, and no email.
  const info = page.getByTestId("account-info").filter({ visible: true });
  await expect(info.locator("dt")).toHaveText(["Signed in as", "Shop", "Ordering site"]);
  await expect(info.getByTestId("account-who")).toHaveText("Demo visitor");
  await expect(info.getByTestId("account-email")).toHaveCount(0);
  const leave = page.getByTestId("sign-out").filter({ visible: true });
  await expect(leave).toHaveText("Leave the demo");
  await leave.click();
  await expect(page.getByTestId("sign-in").filter({ visible: true })).toBeVisible();
});

test("a link with ?demo= opens a demo shop straight on its Orders page", async ({ page }) => {
  // ?demo=1, the website's Try the demo from before there were several: Takoyaki Party.
  await page.goto("/shop/orders?demo=1");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Takoyaki Party").first()).toBeVisible();
  await expect(page.getByTestId("connection-status").filter({ visible: true })).toContainText("Demo");

  // Another demo by its address, from one already open: the visitor moves to it.
  await page.goto("/shop/orders?demo=pearl-party");
  await expect(page.getByText("Pearl Party").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("visitor-note")).toBeVisible();

  // An address that is no demo shop: back to the first page, which says so.
  await page.evaluate(() => localStorage.clear());
  await page.goto("/shop/orders?demo=no-such-demo");
  await expect(page.getByTestId("demo-failed").filter({ visible: true })).toBeVisible({ timeout: 20_000 });

  // Without it, nobody signed in is sent to the sign-in page.
  await page.evaluate(() => localStorage.clear());
  await page.goto("/shop/orders");
  await expect(page.getByTestId("sign-in")).toBeVisible();
});
