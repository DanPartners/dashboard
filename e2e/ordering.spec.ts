import { expect, test, type Page } from "@playwright/test";
import { checkoutTo, cloudShopOn, cloudShopSkip, makeCloudShop, orderingSite, signInOwner } from "./cloud-shop";
import { openSettings } from "./settings";

/**
 * Order and payment methods. The first test runs on the demo. The second
 * runs on a shop of its own in a local Dan cloud, with its ordering site
 * (e2e/cloud-shop.ts).
 */

// Pages visited before stay in the page, hidden, so only what is visible counts.
const sw = (page: Page, key: string) => page.getByTestId(`switch-${key}`).filter({ visible: true });

/** Sets a switch on or off whatever it was, so a run does not depend on the last one. */
async function turn(page: Page, key: string, on: boolean) {
  if ((await sw(page, key).getAttribute("aria-checked")) !== String(on)) await sw(page, key).click();
  await expect(sw(page, key)).toHaveAttribute("aria-checked", String(on));
}

/** One way of ordering's tick for one payment (DAN-63): each way has its own, there are no shop-wide payment switches. */
const pay = (page: Page, way: "table" | "collection" | "delivery", kind: "inPerson" | "card" | "bankTransfer") => page.getByTestId(`ordering-${way}-${kind}`).filter({ visible: true });

async function save(page: Page) {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  return page.getByTestId("ordering-message");
}

test("in the demo, the owner switches methods on and off, with the server's rules, kept in this browser", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/shop/orders?demo=1");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  // The Orders page always offers Create order: the till switch is gone (DAN-91).
  await expect(page.getByTestId("create-order")).toBeVisible();
  await openSettings(page, "ordering");
  await expect(page.getByRole("heading", { name: "Ordering", exact: true })).toBeVisible();

  // A shop offers one way of service (DAN-89): a new shop takes collection orders. No Uber: it is parked.
  const service = page.getByTestId("service-choice").filter({ visible: true });
  await expect(service).toHaveAttribute("data-service", "collection");
  await expect(sw(page, "delivery")).toHaveAttribute("aria-checked", "false");
  await expect(page.getByTestId("switch-till")).toHaveCount(0);
  await expect(page.getByTestId("switch-uberDirect")).toHaveCount(0);
  // Payments are set for each way of ordering that is on (DAN-63): in person and card, no bank transfer.
  await expect(pay(page, "collection", "inPerson")).toBeChecked();
  await expect(pay(page, "collection", "card")).toBeChecked();
  await expect(pay(page, "collection", "bankTransfer")).not.toBeChecked();
  // Table service is off, and delivery too, so they have no payments to choose.
  await expect(page.getByTestId("ordering-way-table")).toHaveCount(0);
  await expect(page.getByTestId("ordering-way-delivery")).toHaveCount(0);

  // Table service instead: collection goes, and table service has its own payments.
  await page.getByTestId("service-table").filter({ visible: true }).click();
  await expect(service).toHaveAttribute("data-service", "table");
  await expect(page.getByTestId("ordering-way-collection")).toHaveCount(0);
  await expect(pay(page, "table", "inPerson")).toBeChecked();
  await page.getByTestId("service-collection").filter({ visible: true }).click();
  await expect(service).toHaveAttribute("data-service", "collection");

  // A way with nothing to pay with is refused, in plain words (DAN-63).
  await pay(page, "collection", "inPerson").uncheck();
  await pay(page, "collection", "card").uncheck();
  await expect(page.getByTestId("ordering-way-collection").getByRole("alert")).toHaveText("Choose at least one way to pay.");
  await expect(await save(page)).toHaveText("Choose at least one way to pay for each way of ordering that is switched on.");
  await pay(page, "collection", "inPerson").check();
  await pay(page, "collection", "card").check();

  // Delivery needs its fee and minimum; bank transfer its details.
  await sw(page, "delivery").click();
  await expect(await save(page)).toContainText("Set the delivery fee and the minimum order");
  await page.getByLabel("Delivery fee (£)").fill("2.50");
  await page.getByLabel("Minimum order for delivery (£)").fill("0");
  // Switched on, delivery has its own payments; bank transfer is ticked for it alone (DAN-63).
  await expect(page.getByTestId("bank-details")).toHaveCount(0);
  await pay(page, "delivery", "bankTransfer").check();
  await expect(page.getByTestId("bank-details")).toBeVisible();
  await expect(await save(page)).toContainText("Enter the shop's bank details");
  await page.getByLabel("Account name").fill("Golden Dragon Ltd");
  await page.getByLabel("Sort code").fill("12-34");
  await page.getByLabel("Account number").fill("12345678");
  await expect(await save(page)).toHaveText("A sort code is six digits, such as 12-34-56.");
  await page.getByLabel("Sort code").fill("12-34-56");
  await expect(await save(page)).toContainText("Saved.");

  // Kept after a reload.
  await page.reload();
  await expect(sw(page, "delivery")).toHaveAttribute("aria-checked", "true");
  await expect(pay(page, "delivery", "bankTransfer")).toBeChecked();
  await expect(pay(page, "collection", "bankTransfer")).not.toBeChecked();
  await expect(page.getByLabel("Sort code")).toHaveValue("12-34-56");
  // New order is always there: on the Orders page, and in focus mode beside the board.
  await page.getByRole("link", { name: /^Orders/ }).first().click();
  await expect(page.getByTestId("orders-layout-board")).toBeVisible();
  await expect(page.getByTestId("create-order")).toBeVisible();
  // Focus mode is opened from the corner of the screen; it offers the board and New order.
  await page.getByTestId("focus-button").first().click();
  await expect(page.getByTestId("focus-board")).toBeVisible();
  await expect(page.getByTestId("focus-till")).toBeVisible();
  await page.keyboard.press("Escape");
  // The old Till address leads to New order.
  await page.goto("/shop/till");
  await expect(page).toHaveURL(/\/shop\/orders\/new$/);
  await expect(page.getByTestId("menu-picker")).toBeVisible();
});

test("a customer's delivery paid by bank transfer waits until the owner marks it paid; a table link falls back to collection", async ({ page, browser, request }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(150_000);
  const shop = await makeCloudShop(request, "ordering");
  const who = `Grace ${String(Date.now()).slice(-6)}`;
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);
  // The shop takes collection (one way of service, DAN-89); delivery by its own driver is added, with its fee and minimum.
  await openSettings(page, "ordering");
  await expect(page.getByTestId("service-choice").filter({ visible: true })).toHaveAttribute("data-service", "collection");
  await turn(page, "delivery", true);
  await page.getByLabel("Delivery fee (£)").fill("2.50");
  await page.getByLabel("Minimum order for delivery (£)").fill("10");
  // Bank transfer is ticked for delivery, the way this customer orders: each way has its own payments (DAN-63).
  await pay(page, "delivery", "bankTransfer").check();
  await page.getByLabel("Account name").fill("Golden Dragon Ltd");
  await page.getByLabel("Reference prefix (optional)").fill("GD");
  await page.getByLabel("Sort code").fill("12-34-56");
  await page.getByLabel("Account number").fill("12345678");
  await expect(await save(page)).toContainText("Saved.");

  // The ordering site has the new settings at once: they are the cloud's.
  const customer = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await customer.goto(orderingSite(shop));
  const addFromMenu = customer.getByRole("button", { name: "Add: 81 Egg fried rice", exact: true });
  await addFromMenu.click();
  await addFromMenu.click();
  // The checkout is one step at a time (DAN-76): the order, then how to get it.
  await customer.goto(`${orderingSite(shop)}/checkout`);
  await checkoutTo(customer, "way");
  await customer.getByTestId("way-delivery").check();
  await expect(customer.getByTestId("way-delivery").locator("..")).toContainText("£2.50");
  // Two egg fried rice (£7.80) is under the £10 minimum.
  await expect(customer.getByTestId("below-minimum")).toBeVisible();
  // One more is added back on the order's step; delivery stays chosen.
  await customer.getByTestId("checkout-back").click();
  await expect(customer.getByTestId("checkout-step")).toHaveAttribute("data-step", "order");
  await customer.getByTestId("checkout-line").getByRole("button", { name: "Add: 81", exact: true }).click();
  await expect(customer.getByTestId("below-minimum")).toHaveCount(0);
  await expect(customer.getByTestId("checkout-fee")).toContainText("£2.50");
  await expect(customer.getByTestId("checkout-total")).toHaveText("£14.20");
  await checkoutTo(customer, "way");
  await customer.getByRole("textbox", { name: "Delivery address" }).fill("14 Whippendell Road");
  await customer.getByLabel("Postcode").fill("wd18 1aa");
  await checkoutTo(customer, "check-allergens");
  await customer.getByTestId("allergen-confirm").check();
  await checkoutTo(customer, "details");
  await customer.getByLabel("Name").fill(who);
  await customer.getByLabel("Phone").fill(`07700 9${String(Date.now()).slice(-5)}`);
  await checkoutTo(customer, "pay");
  await customer.getByTestId("pay-bank_transfer").check();
  await customer.getByTestId("send-order").click();

  const box = customer.getByTestId("bank-transfer");
  await expect(box).toBeVisible({ timeout: 15_000 });
  await expect(customer.getByTestId("bank-sort-code")).toHaveText("12-34-56");
  await expect(customer.getByTestId("bank-amount")).toHaveText("£14.20");
  const reference = (await customer.getByTestId("bank-reference").textContent())!.trim();
  expect(reference).toMatch(/^GD-[A-Z2-9]{6}$/);
  await expect(box).toContainText("not confirmed until the shop sees the money arrive");
  await expect(customer.getByTestId("order-delivery")).toContainText("14 Whippendell Road, WD18 1AA");

  // The owner sees it waiting, not on the board; Paid sends it there.
  await page.getByRole("link", { name: /^Orders/ }).first().click();
  const waiting = page.getByTestId("awaiting-transfer").filter({ hasText: reference });
  await expect(waiting).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("article", { hasText: who })).toHaveCount(0);
  await waiting.getByRole("button", { name: "Paid" }).click();
  await expect(waiting).toHaveCount(0);
  const docket = page.locator("article", { hasText: who });
  await expect(docket).toBeVisible({ timeout: 20_000 });
  await expect(docket.getByTestId("docket-payment")).toHaveText("Paid by bank transfer");
  await expect(docket).toContainText("Delivery · Shop delivery");
  await expect(docket).toContainText("incl. delivery £2.50");
  await expect(customer.getByTestId("bank-transfer")).toHaveCount(0, { timeout: 20_000 });
  await expect(customer.getByTestId("order-payment")).toHaveText("Paid by bank transfer");

  // The shop takes no table orders (it serves collection): a table's link offers collection instead.
  await customer.goto(`${orderingSite(shop)}?table=5`);
  await expect(customer.getByTestId("table-off")).toBeVisible();
  await expect(customer.getByRole("button", { name: "Add: 81 Egg fried rice", exact: true })).toHaveCount(0);
  await customer.getByTestId("table-off").getByRole("button", { name: "Order for collection" }).click();
  // Delivery is on too, so the header offers both.
  await expect(customer.getByTestId("ordering-for")).toHaveText("Collection or delivery");
  await expect(customer.getByRole("button", { name: "Add: 81 Egg fried rice", exact: true })).toBeVisible();
});
