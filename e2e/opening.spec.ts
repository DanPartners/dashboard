import { expect, test } from "@playwright/test";
import { boardOrders, cardPaid, cloudShopOn, cloudShopSkip, counterOrder, heldCardOrder, openAsOwner, ownerShop } from "./cloud-shop";
import { ours, ticket } from "./new-order-sound";
import { unreadable } from "./words";

/**
 * Open and closed (DAN-88). The owner closes the shop at the foot of the
 * side menu, over the ordering site's QR code (RK, 20 Dec 2026, DAN-174), or
 * at the top of the menu on a phone, or in Settings, Ordering; every
 * screen then says so, the Orders board is covered once no order is left
 * (DAN-264), and Open the shop on the card opens it again. On shops of their own in a local Dan cloud, where the
 * customer's side is closed too. A demo shop's visitor has no switch
 * (e2e/visitor.spec.ts).
 */

test("the owner closes the shop, every screen says so, and the overlay opens it again", async ({ page }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await ownerShop(page, "closing");
  const side = page.getByTestId("open-switch-menu");
  await expect(side).toHaveAttribute("data-open", "true");
  await expect(page.getByTestId("closed-band")).toHaveCount(0);
  // At the menu's foot, in one section with the ordering site: under the pages, over the QR code (DAN-174).
  const menu = page.getByTestId("side-menu");
  const foot = menu.getByTestId("menu-foot");
  await expect(foot.getByTestId("open-switch-menu")).toBeVisible();
  await expect(foot.getByTestId("view-ordering-site")).toBeVisible();
  const top = async (testId: string) => (await menu.getByTestId(testId).boundingBox())!.y;
  expect(await top("open-switch-menu")).toBeGreaterThan((await menu.getByRole("link", { name: /^Settings/ }).boundingBox())!.y);
  expect(await top("open-switch-menu")).toBeLessThan(await top("view-ordering-site"));
  // It says what open means for a customer.
  await expect(side).toContainText("Open");
  await expect(side.getByTestId("open-switch-says")).toHaveText("Customers can order now");

  await side.getByTestId("open-switch").click();
  await expect(side).toHaveAttribute("data-open", "false");
  await expect(side).toContainText("Closed");
  await expect(side.getByTestId("open-switch-says")).toHaveText("Customers cannot order");
  const overlay = page.getByTestId("closed-shop-overlay");
  await expect(overlay).toBeVisible();
  await expect(overlay).toContainText("Shop is closed");
  await expect(overlay).toContainText("Not currently operating. Open your shop to start taking orders.");
  await expect(page.getByTestId("closed-shop-open")).toBeVisible();
  // Orders has the overlay: the band is for the other screens.
  await expect(page.getByTestId("closed-band")).toHaveCount(0);

  // Every other screen says so, and Settings, Ordering has the same switch.
  await page.goto("/shop/settings/ordering");
  const band = page.getByTestId("closed-band");
  await expect(band).toBeVisible();
  await expect(band).toContainText("Customers cannot order online or at a table.");
  await expect(band).toHaveAttribute("data-reason", "owner");
  // The owner closed it: the band says nothing about Dan closing it.
  await expect(band.getByTestId("closed-why")).toHaveCount(0);
  await expect(page.getByTestId("open-switch-settings")).toHaveAttribute("data-open", "false");

  // The cloud keeps it: a reload stays closed.
  await page.reload();
  await expect(page.getByTestId("closed-band")).toBeVisible();

  // On a tablet held upright with the words enlarged there is little room beside the corner tools: the band's words and its
  // button go beneath them and take the whole width (DAN-190: a strip of one or two words a line, and the button in two lines).
  await page.setViewportSize({ width: 768, height: 1024 });
  const larger = page.getByTestId("corner-tools").getByTestId("reading-larger");
  await larger.click();
  await larger.click();
  await expect.poll(() => band.evaluate((element) => element.querySelector("p")!.clientWidth / element.clientWidth)).toBeGreaterThan(0.8);
  // The side menu opens to its new width in a moment.
  await expect.poll(() => unreadable(page)).toEqual([]);
  // The tools are over the band then, so the page's title starts right under it, and keeps no room for them of its own.
  const gap = async () => (await page.locator("main h1").boundingBox())!.y - ((await band.boundingBox())!.y + (await band.boundingBox())!.height);
  await expect.poll(gap).toBeLessThan(48);
  const smaller = page.getByTestId("corner-tools").getByTestId("reading-smaller");
  await smaller.click();
  await smaller.click();

  // On a phone, the switch is at the top of the menu behind the round button (DAN-152).
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/shop/orders");
  await page.getByTestId("phone-menu-button").click();
  await expect(page.getByTestId("open-switch-phone")).toHaveAttribute("data-open", "false");
  await expect(page.getByTestId("open-switch-phone").getByTestId("open-switch-says")).toHaveText("Customers cannot order");
  await page.keyboard.press("Escape");

  // Open the shop on the overlay opens it again.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/shop/orders");
  await expect(page.getByTestId("closed-shop-overlay")).toBeVisible();
  await page.getByTestId("closed-shop-open").click();
  await expect(page.getByTestId("closed-shop-overlay")).toHaveCount(0);
  await expect(page.getByTestId("closed-band")).toHaveCount(0);
  await expect(page.getByTestId("open-switch-menu")).toHaveAttribute("data-open", "true");
});

test("on a shop in the cloud, closing stops customers' orders, and it is in the activity log", async ({ page }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(120_000);
  // One customers can order from: a shop not ready yet has no switch (DAN-220, e2e/first-day.spec.ts).
  const { address } = await ownerShop(page, "opening");
  // What the customer's side says, from the cloud's customer API for this shop.
  const customers = async () => {
    // As the shop's ordering site asks: the customer API answers only the shop's own sites.
    const answer = await page.request.post(`${process.env.DAN_E2E_CLOUD}/graphql?shop=${address}`, {
      headers: { origin: process.env.DAN_E2E_CUSTOMER_ORIGIN ?? "http://localhost:3001" },
      data: { query: "{ shop { ordering { open acceptingOrders } } }" },
    });
    return ((await answer.json()) as { data: { shop: { ordering: { open: boolean; acceptingOrders: boolean } } } }).data.shop.ordering;
  };
  expect(await customers()).toEqual({ open: true, acceptingOrders: true });

  const side = page.getByTestId("open-switch-menu");
  await expect(side).toHaveAttribute("data-open", "true");
  await side.getByTestId("open-switch").click();
  await expect(side).toHaveAttribute("data-open", "false");
  await expect(page.getByTestId("closed-shop-overlay")).toBeVisible();
  expect(await customers()).toEqual({ open: false, acceptingOrders: false });

  // Another tab signed in to the same shop sees it closed too.
  const other = await page.context().newPage();
  await other.goto("/shop/orders");
  await expect(other.getByTestId("closed-shop-overlay")).toBeVisible();
  await other.close();

  await page.getByTestId("closed-shop-open").click();
  await expect(page.getByTestId("closed-shop-overlay")).toHaveCount(0);
  expect((await customers()).open).toBe(true);

  // Both moves are in the owner's activity log: Settings, Activity (DAN-94).
  await page.goto("/shop/settings/activity");
  const what = page.getByTestId("activity-what");
  await expect(what.filter({ hasText: "Closed the shop" })).toHaveCount(1);
  await expect(what.filter({ hasText: "Opened the shop" })).toHaveCount(1);
});

test("closing leaves the orders that are still being cooked; the cover comes when the last is done, and goes for a payment that finishes late", async ({ page }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1180, height: 820 });
  const shop = await ownerShop(page, "evening");
  // The page may play sound from here on.
  await page.getByRole("heading", { name: "Orders" }).click();
  await expect(page.getByTestId("sounds-mute").filter({ visible: true })).toHaveAttribute("data-unlocked", "true");
  const first = await counterOrder(page.request, shop);
  const second = await counterOrder(page.request, shop);
  await expect(ticket(page, second.id)).toBeVisible();
  // A customer's bank is still checking their card as the shop closes.
  const held = await heldCardOrder(page.request, shop, "Ben");

  const menu = page.getByTestId("side-menu");
  if ((await menu.getAttribute("data-collapsed")) === "true") await page.getByTestId("menu-toggle").click();
  await page.getByTestId("open-switch-menu").getByTestId("open-switch").click();
  const says = page.getByTestId("closed-line-says");
  await expect(says).toHaveText("Closed to new orders. 2 orders still to finish.");
  const overlay = page.getByTestId("closed-shop-overlay");
  await expect(overlay).toHaveCount(0);

  // Tickets move as usual, and the line counts down.
  for (const id of [first.id, second.id]) {
    // The board ignores a second tap within a moment of the last (src/lib/tap-guard.ts).
    await page.waitForTimeout(800);
    await ticket(page, id).getByRole("button", { name: "Ready", exact: true }).click();
    await expect(page.locator(`section[data-column='ready'] article[data-order-id="${id}"]`)).toBeVisible();
  }
  await page.waitForTimeout(800);
  await ticket(page, first.id).getByRole("button", { name: "Collected", exact: true }).click();
  await expect(says).toHaveText("Closed to new orders. 1 order still to finish.");
  await page.waitForTimeout(800);
  await ticket(page, second.id).getByRole("button", { name: "Collected", exact: true }).click();
  await expect(overlay).toBeVisible();
  await expect(page.getByTestId("closed-line")).toHaveCount(0);

  // Ben's payment finishes: the cover goes, and the order sounds as a new one.
  await cardPaid(page.request, held.intent, held.totalPence);
  await expect(says).toHaveText("Closed to new orders. 1 order still to finish.");
  await expect(overlay).toHaveCount(0);
  const late = (await boardOrders(page.request, shop)).find((order) => order.customerName === "Ben")!.id;
  await expect(async () => expect(await ours(page)).toEqual([late])).toPass({ timeout: 10_000 });
  await ticket(page, late).getByRole("button", { name: "Accept", exact: true }).click();
  await expect(page.locator(`section[data-column='preparing'] article[data-order-id="${late}"]`)).toBeVisible();
  // Still closed to customers.
  await expect(page.getByTestId("open-switch-menu")).toHaveAttribute("data-open", "false");
});

test("a second device that has Orders open sees the shop closed and opened elsewhere, with no reload (DAN-264)", async ({ page, browser }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(120_000);
  const shop = await ownerShop(page, "twodevices");
  const elsewhere = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const second = await elsewhere.newPage();
  await openAsOwner(second, shop);
  const cover = second.getByTestId("closed-shop-overlay");
  await expect(cover).toHaveCount(0);
  await page.getByTestId("open-switch-menu").getByTestId("open-switch").click();
  await expect(cover).toBeVisible({ timeout: 10_000 });
  await page.getByTestId("closed-shop-open").click();
  await expect(cover).toHaveCount(0, { timeout: 10_000 });
  await elsewhere.close();
});
