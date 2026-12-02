import { expect, test, type Page } from "@playwright/test";
import { cloudOn, cloudSkip, joinNewShop } from "./cloud-join";

/**
 * Open and closed (DAN-88). The owner closes the shop under its name in the
 * side menu (or at the top of More on a phone, or in Settings, Ordering); every
 * screen then says so, and the band opens it again. In the demo, and on a new
 * shop in a real Dan cloud, where the customer's side is closed too.
 */

async function openDemo(page: Page) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/shop/orders?demo=1");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
}

test("in the demo, the owner closes the shop, every screen says so, and the band opens it again", async ({ page }) => {
  await openDemo(page);
  const side = page.getByTestId("open-switch-menu");
  await expect(side).toHaveAttribute("data-open", "true");
  await expect(page.getByTestId("closed-band")).toHaveCount(0);

  await side.getByTestId("open-switch").click();
  await expect(side).toHaveAttribute("data-open", "false");
  const band = page.getByTestId("closed-band");
  await expect(band).toContainText("Customers cannot order online or at a table.");
  await expect(band).toHaveAttribute("data-reason", "owner");
  // The owner closed it: the band says nothing about Dan closing it.
  await expect(band.getByTestId("closed-why")).toHaveCount(0);

  // Every screen says so, and Settings, Ordering has the same switch.
  await page.goto("/shop/settings/ordering");
  await expect(page.getByTestId("closed-band")).toBeVisible();
  await expect(page.getByTestId("open-switch-settings")).toHaveAttribute("data-open", "false");

  // The demo keeps it in this browser: a reload stays closed.
  await page.reload();
  await expect(page.getByTestId("closed-band")).toBeVisible();

  // On a phone, the switch is at the top of More.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/shop/orders");
  await page.getByRole("button", { name: /^More/ }).click();
  await expect(page.getByTestId("open-switch-more")).toHaveAttribute("data-open", "false");
  await page.keyboard.press("Escape");

  // The band opens it again.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByTestId("closed-band-open").click();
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
  await expect(page.getByTestId("closed-band")).toBeVisible();
  expect(await customers()).toEqual({ open: false, acceptingOrders: false });

  // Another tab signed in to the same shop sees it closed too.
  const other = await page.context().newPage();
  await other.goto("/shop/orders");
  await expect(other.getByTestId("closed-band")).toBeVisible();
  await other.close();

  await page.getByTestId("closed-band-open").click();
  await expect(page.getByTestId("closed-band")).toHaveCount(0);
  expect((await customers()).open).toBe(true);

  // Both moves are in the owner's activity log: Settings, Activity (DAN-94).
  await page.goto("/shop/settings/activity");
  const what = page.getByTestId("activity-what");
  await expect(what.filter({ hasText: "Closed the shop" })).toHaveCount(1);
  await expect(what.filter({ hasText: "Opened the shop" })).toHaveCount(1);
});
