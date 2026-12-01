import { expect, type Page } from "@playwright/test";

/**
 * Opens Create order with the till's keypad, as staff do: Orders, Create
 * order, then Till. (A device with nothing remembered starts on the menu.)
 */
export async function openTill(page: Page) {
  await page.getByRole("link", { name: /^Orders/ }).first().click();
  await page.getByTestId("create-order").filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Create order" })).toBeVisible();
  await page.getByTestId("create-mode-till").filter({ visible: true }).click();
  await expect(page.getByTestId("till-keypad").filter({ visible: true })).toBeVisible();
}

/**
 * Places the order on the screen by saying how it is paid (DAN-75): the pay
 * buttons are what send it. On a tablet or desktop they are in the order's
 * panel on the till screen (DAN-82); on a phone, on the bill's page. Ends on
 * the words that say it was placed.
 */
export async function placeOrder(page: Page, pay: "cash" | "card_machine" | "later" = "cash") {
  await page.getByTestId(`pay-${pay}`).filter({ visible: true }).click();
  await expect(page.getByTestId("order-sent").filter({ visible: true })).toBeVisible();
}

/**
 * Leaves the till screen for the Orders page. On a tablet or desktop new
 * order takes the whole screen (DAN-82): Dan's side menu is not shown there,
 * so a test that goes on to another page comes back this way first.
 */
export async function backToOrders(page: Page) {
  await page.getByTestId("till-back").filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" }).filter({ visible: true })).toBeVisible();
}
