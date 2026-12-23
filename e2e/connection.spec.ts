import { expect, test } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, makeCloudShop, signInOwner } from "./cloud-shop";

/**
 * The corner light when the connection drops (RK, 14 Dec 2026, DAN-154), on a
 * shop of its own in a local Dan cloud (e2e/cloud-shop.ts). A drop says
 * Reconnecting… straight away and Disconnected after 10 seconds, in the
 * corner, never as a notice across the top. Disconnected is a button that
 * tries again now.
 */
test.skip(!cloudShopOn, cloudShopSkip);

test("a drop says Reconnecting… in the corner, Disconnected after 10 seconds, and a tap brings it back", async ({ page, context, request }) => {
  test.setTimeout(120_000);
  const shop = await makeCloudShop(request, "connection");
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);
  const light = page.getByTestId("connection-status").filter({ visible: true });
  await expect(light).toHaveAttribute("data-cloud", "connected", { timeout: 20_000 });
  await expect(light).toContainText("Cloud");

  // The network goes: the live channel closes and the cloud's ping fails.
  await context.setOffline(true);
  const dropped = Date.now();
  await expect(light).toHaveAttribute("data-cloud", "reconnecting", { timeout: 15_000 });
  await expect(light).toContainText("Reconnecting…");
  await page.screenshot({ path: "test-results/connection-reconnecting.png" });
  // No notice across the top: the old line said the cloud stopped answering.
  await expect(page.getByText("The Dan cloud stopped answering.")).toHaveCount(0);

  await expect(light).toHaveAttribute("data-cloud", "offline", { timeout: 25_000 });
  expect(Date.now() - dropped).toBeGreaterThanOrEqual(9_000);
  await expect(light).toContainText("Disconnected");
  await expect(page.getByText("The Dan cloud stopped answering.")).toHaveCount(0);
  // A lost connection signs nobody out (DAN-256): the board stays.
  await expect(page).toHaveURL("/shop/orders");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await page.screenshot({ path: "test-results/connection-disconnected.png" });

  // Back online, a tap on Disconnected tries again at once.
  await context.setOffline(false);
  await light.click();
  await expect(light).toHaveAttribute("data-cloud", "connected", { timeout: 10_000 });
  await expect(light).toContainText("Cloud");
});

test("on a phone the corner shows the word while it is not connected", async ({ page, context, request }) => {
  test.setTimeout(90_000);
  const shop = await makeCloudShop(request, "connection-phone");
  await page.setViewportSize({ width: 390, height: 844 });
  await signInOwner(page, shop);
  const corner = page.getByTestId("corner-tools");
  const light = corner.getByTestId("connection-status");
  await expect(light).toHaveAttribute("data-cloud", "connected", { timeout: 20_000 });
  // Connected: the light alone.
  await expect(light.getByText("Cloud", { exact: true })).toBeHidden();

  await context.setOffline(true);
  await expect(light).toHaveAttribute("data-cloud", "reconnecting", { timeout: 15_000 });
  await expect(light.getByText("Reconnecting…", { exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/connection-phone-reconnecting.png" });
  await context.setOffline(false);
  await expect(light).toHaveAttribute("data-cloud", "connected", { timeout: 30_000 });
});
