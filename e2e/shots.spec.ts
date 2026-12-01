import { FEATURES } from "../src/lib/features";
import { expect, test } from "@playwright/test";
import { backToOrders, openTill, placeOrder } from "./create-order";
import { openSettings } from "./settings";

const out = "docs/screenshots";

test("capture the connect screen and the counter", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
  await page.screenshot({ path: `${out}/sign-in.png` });

  await page.getByTestId("use-shop-server").click();
  await expect(page.getByRole("heading", { name: "Connect" })).toBeVisible();
  await page.screenshot({ path: `${out}/connect.png` });
  await page.getByLabel("Shop server").fill("http://127.0.0.1:9");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText(/No Dan server answered/i)).toBeVisible();
  await page.screenshot({ path: `${out}/connect-error.png` });

  await page.getByTestId("demo-button").filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await page.screenshot({ path: `${out}/orders.png` });

  // The same orders as a list, then one order on its own page with a change waiting to be saved.
  await page.getByTestId("orders-layout-list").click();
  await expect(page.getByTestId("list-row").first()).toBeVisible();
  await page.screenshot({ path: `${out}/orders-list.png` });
  await page.getByTestId("orders-layout-board").click();
  await page.locator("section[data-column='new'] article").first().getByTestId("docket-edit").click();
  // What is on the order is a section of its own on the order's page (DAN-77).
  await page.getByTestId("order-open-items").click();
  const editor = page.getByTestId("order-editor");
  await editor.locator('[data-testid="edit-line"][data-number="42"]').getByRole("button", { name: "Remove" }).click();
  await editor.getByTestId("edit-add-search").fill("81");
  await editor.getByTestId("edit-add-dish").first().click();
  await expect(editor.getByTestId("paid-difference")).toBeVisible();
  await page.screenshot({ path: `${out}/order.png` });
  await editor.getByRole("button", { name: "Undo" }).click();

  // Create order: picked from the menu, then keyed on the till.
  await page.getByRole("link", { name: /^Orders/ }).first().click();
  await page.getByTestId("create-order").filter({ visible: true }).click();
  // New order is one till screen: the menu's tiles on the left, the order on the right (DAN-82).
  const picker = page.getByTestId("menu-picker");
  await picker.locator('[data-number="1"]').click();
  await picker.locator('[data-number="3"]').click();
  await picker.locator('[data-number="3"]').click();
  const order = page.getByTestId("till-order");
  await expect(order.locator('[data-testid="slip-line"][data-number="3"]').getByTestId("slip-qty")).toHaveText("2");
  await page.screenshot({ path: `${out}/create-order.png` });
  await page.reload();

  // The till screen has no side menu (DAN-82): back to the orders first.
  await backToOrders(page);
  await openTill(page);
  await page.getByRole("button", { name: "4", exact: true }).click();
  await page.getByRole("button", { name: "2", exact: true }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "8", exact: true }).click();
  await page.getByRole("button", { name: "0", exact: true }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Crispy chilli beef").first()).toBeVisible();
  await page.screenshot({ path: `${out}/till.png` });
  // Saying how it is paid sends it (DAN-75).
  await placeOrder(page);
  await page.getByRole("link", { name: "View ticket" }).click();
  await expect(page.getByTestId("ticket-slip")).toContainText("GOLDEN DRAGON");
  await page.screenshot({ path: `${out}/ticket.png` });

  await page.getByRole("link", { name: /^Menu/ }).click();
  await expect(page.getByRole("heading", { name: "Menu" })).toBeVisible();
  await page.getByRole("button", { name: /Chicken/ }).click();
  await expect(page.getByText("Kung po chicken")).toBeVisible();
  await page.screenshot({ path: `${out}/menu.png` });

  if (FEATURES.stamps) {
    await page.getByRole("link", { name: /^Stamps/ }).click();
    await expect(page.getByRole("heading", { name: "Stamp cards" })).toBeVisible();
    await page.getByRole("button", { name: /Mrs Wong/ }).click();
    await expect(page.getByRole("button", { name: "Add a stamp" })).toBeVisible();
    await page.screenshot({ path: `${out}/stamps.png` });
  }

  await page.getByRole("link", { name: /^Sales/ }).click();
  await expect(page.getByText("Takings")).toBeVisible();
  await page.screenshot({ path: `${out}/sales.png` });

  await page.getByRole("link", { name: /^Orders/ }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await openSettings(page, "shop");
  await page.getByTestId("theme-button").filter({ visible: true }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Theme" })).toBeVisible();
  await page.screenshot({ path: `${out}/themes.png` });
  await page.getByRole("button", { name: "Customise" }).click();
  await expect(page.getByRole("heading", { name: "Customise theme" })).toBeVisible();
  await page.screenshot({ path: `${out}/theme-customise.png` });
  await page.getByRole("button", { name: "Back to themes" }).click();
  await page.getByTestId("theme-seal").click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.screenshot({ path: `${out}/orders-seal.png` });
  await openSettings(page, "shop");
  await page.getByTestId("theme-button").filter({ visible: true }).click();
  await page.getByTestId("theme-ink").click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.screenshot({ path: `${out}/orders-ink.png` });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
  await page.screenshot({ path: `${out}/connect-phone.png` });
  await page.getByTestId("demo-button").click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await page.screenshot({ path: `${out}/orders-phone.png` });
});
