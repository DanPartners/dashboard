import { expect, test } from "@playwright/test";
import { cloudOn, cloudSkip, joinNewShop } from "./cloud-join";
import { cloudShopOn, cloudShopSkip, ownerShop } from "./cloud-shop";
import { unreadable } from "./words";

/**
 * Open and closed (DAN-88). The owner closes the shop at the foot of the
 * side menu, over the ordering site's QR code (RK, 20 Dec 2026, DAN-174), or
 * at the top of the menu on a phone, or in Settings, Ordering; every
 * screen then says so, the Orders board is covered, and Open the shop on the
 * card opens it again. On shops of their own in a local Dan cloud, where the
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

test("on a new shop in the cloud, closing stops customers' orders, and it is in the activity log", async ({ page }) => {
  test.skip(!cloudOn, cloudSkip);
  test.setTimeout(120_000);
  await joinNewShop(page, "takeaway", "opening");
  const address = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("dan.v1") ?? "{}") as { session?: { addressName?: string } };
    return saved.session?.addressName ?? "";
  });
  expect(address).not.toBe("");
  // What the customer's side says, from the cloud's customer API for this shop.
  const customers = async () => {
    // As the shop's ordering site asks: the customer API answers only the shop's own sites.
    const answer = await page.request.post(`${process.env.DAN_E2E_CLOUD}/graphql?shop=${address}`, {
      headers: { origin: process.env.DAN_E2E_CUSTOMER_ORIGIN ?? "http://localhost:3001" },
      data: { query: "{ shop { ordering { open acceptingOrders } } }" },
    });
    return ((await answer.json()) as { data: { shop: { ordering: { open: boolean; acceptingOrders: boolean } } } }).data.shop.ordering;
  };
  expect((await customers()).open).toBe(true);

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
