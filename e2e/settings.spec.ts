import { expect, test, type Page } from "@playwright/test";
import { openSettings } from "./settings";

/**
 * Settings (DAN-33): every setting in one place, a page per section. In the
 * demo (the owner, the only person who signs in): the eight sections
 * (Activity its own since DAN-94), each page, Integrations, Subscription, and
 * the old pages forwarding.
 */
const server = process.env.DAN_E2E_SERVER_URL;

async function openDemo(page: Page, width = 1280) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/shop/orders?demo=1");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
}

test("the owner finds every setting under Settings, a page per section", async ({ page }) => {
  await openDemo(page);
  // One Settings link in place of Ordering & payments, Order board, Payments and Tools; no Theme button beside the menu.
  const nav = page.getByRole("navigation", { name: "Dan" }).first();
  for (const gone of [/^Ordering & payments/, /^Order board/, /^Payments/, /^Tools/]) await expect(nav.getByRole("link", { name: gone })).toHaveCount(0);
  await expect(page.getByTestId("theme-button")).toHaveCount(0);
  await nav.getByRole("link", { name: /^Settings/ }).click();
  const index = page.getByTestId("settings-index").filter({ visible: true });
  await expect(index.getByTestId("settings-section")).toHaveText([
    /^Shop店舖Name, address, colour and logo/,
    /^Domain網址/,
    /^Ordering點餐/,
    /^Order columns訂單欄目/,
    /^QR codes二維碼/,
    /^Activity活動記錄Everything done in the shop/,
    /^Integrations整合服務/,
    /^Subscription訂閱/,
  ]);
  // The menu says where you are, inside a section too.
  await openSettings(page, "flow");
  await expect(nav.getByRole("link", { name: /^Settings/ })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("board-presets").filter({ visible: true })).toHaveAttribute("data-preset", "standard");
  // The column preset only: no views, sounds or stations (DAN-93).
  await expect(page.getByTestId("views-section")).toHaveCount(0);
  await expect(page.getByTestId("sounds-section")).toHaveCount(0);
  await expect(page.getByTestId("stations-section")).toHaveCount(0);
  await page.getByTestId("settings-back").filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/shop\/settings$/);

  // Shop: the details. No theme: the dashboard is always in Dan's look (DAN-92).
  await openSettings(page, "shop");
  await expect(page.getByTestId("shop-details")).toBeVisible();
  await expect(page.getByTestId("theme-button")).toHaveCount(0);
  // No Words editor: every shop says Menu, Item and Items (DAN-93). Allergens are switched in Constraints.
  await expect(page.getByTestId("words-section")).toHaveCount(0);
  await expect(page.getByTestId("constraints-section").filter({ visible: true })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dan");
  // The shop's colour and logo, for its ordering site only (DAN-92).
  const brand = page.getByTestId("brand-section").filter({ visible: true });
  await expect(brand.getByTestId("brand-colour-hex")).toHaveText("#b83a2e");
  await brand.getByTestId("brand-colour").fill("#1f6f4a");
  await brand.getByTestId("brand-colour-save").click();
  await expect(brand.getByTestId("brand-colour-status")).toHaveText("Saved. Your ordering site shows it now.");
  // The dashboard itself stays in Dan's look.
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dan");
  await page.reload();
  await expect(page.getByTestId("brand-section").filter({ visible: true }).getByTestId("brand-colour-hex")).toHaveText("#1f6f4a");
  // The demo keeps no logo: logos are kept by the Dan cloud.
  await page.getByTestId("brand-logo-file").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from("not really a picture") });
  await expect(page.getByTestId("brand-logo-status").filter({ visible: true })).toHaveText("Logos are kept by the Dan cloud. The demo has none.");
  await page.getByTestId("brand-section").filter({ visible: true }).getByTestId("brand-colour-reset").click();
  await expect(page.getByTestId("brand-section").filter({ visible: true }).getByTestId("brand-colour-hex")).toHaveText("#b83a2e");

  // QR codes: no printers any more (DAN-93).
  await openSettings(page, "tables");
  await expect(page.getByRole("heading", { name: "QR codes", exact: true })).toBeVisible();
  await expect(page.getByTestId("printers")).toHaveCount(0);

  // Ordering: one way of service, and no Uber (parked, DAN-89).
  await openSettings(page, "ordering");
  await expect(page.getByTestId("service-choice").filter({ visible: true })).toHaveAttribute("data-service", "collection");
  await expect(page.getByTestId("connect-uberDirect")).toHaveCount(0);

  // Integrations: the demo has no Dan cloud, and says so.
  await openSettings(page, "integrations");
  const rows = page.getByTestId("integration").filter({ visible: true });
  // Stripe only: Uber Direct is parked (DAN-89).
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toHaveAttribute("data-integration", "stripe");
  await expect(rows.nth(0)).toHaveAttribute("data-state", "needs_cloud");
  await rows.nth(0).click();
  await expect(page.getByTestId("stripe-integration")).toContainText("Card payments go through the Dan cloud");

  // Subscription: the deal needs the cloud too; Dan charges nothing else.
  await openSettings(page, "subscription");
  await expect(page.getByTestId("nothing-else").filter({ visible: true })).toHaveText("Dan charges nothing else today.");
});

test("Activity is a page of its own: what was done, by the owner or by online customers (DAN-94)", async ({ page }) => {
  await openDemo(page);
  // The owner moves an order on: that is in the log.
  const ticket = page.locator("section[data-column='preparing'] article").first();
  const number = (await ticket.getByTestId("docket-number").textContent())!.replace(/\D/g, "");
  await ticket.getByRole("button", { name: "Ready", exact: true }).click();

  await openSettings(page, "activity");
  await expect(page).toHaveURL(/\/shop\/settings\/activity$/);
  const activity = page.getByTestId("activity").filter({ visible: true });
  // Who: everyone, the owner, or online customers. There are no staff to choose.
  await expect(activity.getByTestId("activity-by").locator("option")).toHaveText(["Everyone", "Owner", "Online customer"]);
  const moved = activity.locator('[data-testid="activity-entry"][data-action="order_moved"]').first();
  await expect(moved).toContainText(`#${number}`);
  await expect(moved.getByTestId("activity-who")).toHaveText("Mei");
  await activity.getByTestId("activity-by").selectOption({ label: "Owner" });
  await expect(activity.locator('[data-testid="activity-entry"][data-action="order_moved"]').first()).toContainText(`#${number}`);
  await activity.getByTestId("activity-by").selectOption({ label: "Online customer" });
  await expect(activity.getByTestId("activity-empty")).toHaveText("Nothing yet.");

  // The old addresses of Settings, Staff and its activity log come here.
  for (const from of ["/shop/settings/staff", "/shop/settings/staff/activity"]) {
    await page.goto(from);
    await expect(page).toHaveURL(/\/shop\/settings\/activity$/);
    await expect(page.getByTestId("activity").filter({ visible: true })).toBeVisible();
  }
});

test("the old pages forward to their place in Settings, the address's details with them", async ({ page }) => {
  await openDemo(page);
  for (const [from, to] of [
    ["/shop/ordering", "/shop/settings/ordering"],
    ["/shop/board", "/shop/settings/flow"],
    ["/shop/tools", "/shop/settings/tables"],
    ["/shop/settings/integrations/uber", "/shop/settings/integrations"],
    ["/shop/payments?from=stripe", "/shop/settings/integrations/stripe?from=stripe"],
  ]) {
    await page.goto(from);
    await expect(page).toHaveURL(new RegExp(`${to.replace("?", "\\?")}$`));
    await expect(page.getByTestId("settings-page").filter({ visible: true })).toBeVisible();
  }
});

test("the Ticket page opens its order's own page; the kitchen, the pass and the views go to the Orders board (DAN-93)", async ({ page }) => {
  await openDemo(page);
  const id = (await page.locator("article[data-order-id]").first().getAttribute("data-order-id"))!;
  // The query string goes with the forward.
  await page.goto(`/shop/ticket?order=${id}`);
  await expect(page).toHaveURL(new RegExp(`/shop/orders/${id}\\?order=${id}$`));
  await expect(page.getByTestId("order-screen")).toHaveAttribute("data-order", id);
  for (const from of ["/shop/ticket", "/shop/kitchen", "/shop/pass", "/shop/view/packing"]) {
    await page.goto(from);
    await expect(page).toHaveURL(/\/shop\/orders$/);
    await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  }
});

test("on a phone, Settings is under More", async ({ page }) => {
  await openDemo(page, 390);
  await page.getByRole("button", { name: /^More/ }).click();
  await page.getByRole("link", { name: /^Settings/ }).filter({ visible: true }).click();
  await expect(page.getByTestId("settings-section").filter({ visible: true })).toHaveCount(8);
});

test("Integrations says when Stripe holds the shop's payouts, and points the owner to Stripe", async ({ page }) => {
  const cloud = process.env.DAN_E2E_CLOUD_URL;
  const fakeStripe = process.env.DAN_E2E_FAKE_STRIPE;
  const ownerEmail = process.env.DAN_E2E_OWNER_EMAIL ?? "";
  const ownerPassword = process.env.DAN_E2E_OWNER_PASSWORD ?? "";
  // A shop whose Stripe account is connected and whose owner accepted Dan's terms (as refund.spec.ts needs), and the stand-in Stripe.
  test.skip(!server || !cloud || !fakeStripe || !ownerEmail, "needs the shop server, the cloud with the stand-in Stripe, and the owner's sign-in");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/connect");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
  await page.getByLabel("Shop server").fill(server!);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await page.getByLabel("Email").fill(ownerEmail);
  await page.getByLabel("Password").fill(ownerPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();

  try {
    await openSettings(page, "integrations");
    const stripe = page.locator('[data-integration="stripe"]').filter({ visible: true });
    await expect(stripe).toHaveAttribute("data-state", "connected", { timeout: 15_000 });
    await stripe.click();
    await expect(page.getByTestId("stripe-cards")).toHaveText("On");
    await expect(page.getByTestId("stripe-payouts")).toHaveText("On");
    await expect(page.getByTestId("stripe-integration")).toContainText("Dan never holds the money.");

    // Stripe holds the payouts: the owner is told, on the list and on the page. Card payments carry on.
    await fetch(`${fakeStripe}/__payouts/hold`, { method: "POST" });
    await page.reload();
    await expect(page.getByTestId("stripe-payouts")).toHaveText(/^On hold: Stripe needs something from you/, { timeout: 15_000 });
    await expect(page.getByTestId("stripe-cards")).toHaveText("On");
    await expect(page.getByTestId("stripe-dashboard")).toHaveAttribute("target", "_blank");
    await page.goto("/shop/settings/integrations");
    await expect(page.locator('[data-integration="stripe"]').filter({ visible: true })).toHaveAttribute("data-state", "attention", { timeout: 15_000 });
  } finally {
    await fetch(`${fakeStripe}/__payouts/ok`, { method: "POST" });
  }
});
