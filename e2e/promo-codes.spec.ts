import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { boardOrders, caller, cloud, cloudCommand, cloudShopOn, cloudShopSkip, customerSite, makeCloudShop, signInOwner, type CloudShop } from "./cloud-shop";

/*
 * Promo codes (RK, 10 Dec 2026, DAN-67), across the dashboard and the shop's
 * local Dan cloud. On Dan Basic the Menu page's Promo codes section is locked.
 * On Dan Pro the owner adds a code, is told when the shop has it already,
 * and sees what it takes off and asks of an order. A customer's order with
 * the code shows "Code LUNCH10" after the add-ons on its page, and the code
 * counts the use; the owner opens the orders that used it, and pauses it. A
 * code that takes the bill to £0 makes a free order: Paid on the board
 * (a ticket's badge says only To pay or Paid, DAN-183), and nothing to mark
 * as not paid. Settings, Activity says what was
 * done. Codes live in Dan, never in Stripe.
 * DAN_PICTURES=<folder> also saves pictures of each step there.
 */
test.skip(!cloudShopOn, cloudShopSkip);

const pictures = process.env.DAN_PICTURES ?? "";

async function picture(page: Page, name: string) {
  if (!pictures) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${pictures}/${name}.png` });
}

/** A customer's order on the ordering site with a code, to pay at the counter, as the site sends it. */
async function codedOrder(request: APIRequestContext, shop: CloudShop, name: string, code: string, phone: string, lines = [{ number: 81, qty: 2 }]) {
  const placed = await request.post(`${cloud}/graphql?shop=${shop.address}`, {
    headers: { origin: customerSite || "http://localhost:3001", "do-connecting-ip": caller() },
    data: {
      query: "mutation($i: PlaceOrderInput!) { placeOrder(input: $i) { order { number totalPence promo { code amountPence } payment { method status free } } } }",
      variables: { i: { customerName: name, phone, lines, payWith: "at_shop", allergensConfirmed: true, promoCode: code } },
    },
  });
  const answer = (await placed.json()) as { data?: { placeOrder: { order: { number: number; totalPence: number; promo: { code: string; amountPence: number } } } }; errors?: { message: string; extensions?: { code?: string } }[] };
  expect(answer.errors, JSON.stringify(answer.errors)).toBeUndefined();
  return answer.data!.placeOrder.order;
}

const row = (page: Page, code: string) => page.locator(`[data-testid="promo-code"][data-code="${code}"]`);

async function openMenu(page: Page) {
  await page.getByRole("link", { name: /^Menu/ }).first().click();
  await expect(page.getByRole("heading", { name: "Menu", exact: true })).toBeVisible();
}

test("the owner makes promo codes on Dan Pro; an order shows its code, the code counts its uses and its orders, pauses, and a code that takes the bill to £0 makes a free order", async ({ page, request }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await makeCloudShop(request, "promo");
  await signInOwner(page, shop);

  // On Dan Basic: the section is locked, with nothing to add.
  await openMenu(page);
  const section = page.getByTestId("promo-codes");
  await expect(section).toHaveAttribute("data-state", "locked");
  await expect(section.getByTestId("promo-codes-locked")).toHaveText("Part of Dan Pro. Codes made on Dan Pro are kept here, but checkout takes none on Dan Basic.");
  await expect(section.getByTestId("promo-add")).toHaveCount(0);
  await expect(section.getByTestId("promo-edit")).toHaveCount(0);
  await section.scrollIntoViewIfNeeded();
  await picture(page, "1-promo-codes-basic-locked");

  // Dan moves the shop to Dan Pro: a running cloud applies it within a minute.
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  await expect(async () => {
    await page.reload();
    await openMenu(page);
    await expect(page.getByTestId("promo-codes")).toHaveAttribute("data-state", "open", { timeout: 3000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  await expect(section.getByTestId("promo-codes-none")).toHaveText("No codes yet.");
  // The card shows what is set; Edit brings out Add a code and each code's buttons (DAN-177).
  await expect(section).toHaveAttribute("data-mode", "view");
  await expect(section.getByTestId("promo-add")).toHaveCount(0);
  await section.getByTestId("promo-edit").click();
  await expect(section).toHaveAttribute("data-mode", "edit");

  // A code: 10% off, on £5.00 or more, once per customer. Typed in small letters, kept in capitals.
  await section.getByTestId("promo-add").click();
  const form = page.getByTestId("promo-form");
  await form.locator('input[name="promo-code"]').fill("lunch10");
  await form.locator('input[name="promo-amount"]').fill("10");
  await form.locator('input[name="promo-minimum"]').fill("5");
  await form.locator('input[name="promo-max-per-customer"]').fill("1");
  await expect(form.getByTestId("promo-off-shown")).toHaveText("10% off");
  // A code needs 3 to 20 letters and numbers; the form says so before the cloud is asked.
  await form.locator('input[name="promo-code"]').fill("L!");
  await form.getByTestId("promo-save").click();
  await expect(form.getByTestId("promo-problem")).toHaveText("A code is 3 to 20 letters and numbers.");
  await form.locator('input[name="promo-code"]').fill("lunch10");
  await picture(page, "2-promo-code-form");
  await form.getByTestId("promo-save").click();
  await expect(form).toHaveCount(0);
  const lunch = row(page, "LUNCH10");
  await expect(lunch).toHaveAttribute("data-state", "live");
  await expect(lunch.getByTestId("promo-code-state")).toHaveText("Live");
  await expect(lunch.getByTestId("promo-code-off")).toHaveText("10% off · Spend £5.00 or more · 1 per customer");
  await expect(lunch.getByTestId("promo-code-used")).toHaveText("Uses: 0");

  // The shop has it already: the cloud says so, whatever the letters' case.
  await section.getByTestId("promo-add").click();
  await form.locator('input[name="promo-code"]').fill("Lunch10");
  await form.locator('input[name="promo-amount"]').fill("2");
  await form.getByTestId("promo-save").click();
  await expect(form.getByTestId("promo-problem")).toHaveText("The shop has that code already. Type another.");
  await form.getByRole("button", { name: "Cancel" }).click();

  // FREE: £50.00 off, so a small order comes to nothing.
  await section.getByTestId("promo-add").click();
  await form.locator('input[name="promo-code"]').fill("FREE");
  await form.locator('select[name="promo-kind"]').selectOption("fixed");
  await form.locator('input[name="promo-amount"]').fill("50");
  await form.locator('input[name="promo-max-uses"]').fill("5");
  await form.getByTestId("promo-save").click();
  await expect(row(page, "FREE").getByTestId("promo-code-off")).toHaveText("£50.00 off · 5 uses in all");
  await expect(row(page, "FREE").getByTestId("promo-code-used")).toHaveText("Uses: 0 · left: 5");
  await picture(page, "3-promo-codes-list");
  // Done turns the card back: the codes as they stand, with nothing to press but Edit.
  await section.getByTestId("promo-done").click();
  await expect(section).toHaveAttribute("data-mode", "view");
  await expect(section.getByTestId("promo-code")).toHaveCount(2);
  await expect(section.getByTestId("promo-add")).toHaveCount(0);
  await expect(section.getByTestId("promo-pause")).toHaveCount(0);
  await picture(page, "3b-promo-codes-shown");

  // A customer orders two egg fried rice (£7.80) with LUNCH10: 78p off, £7.02 to pay at the counter.
  const stamp = Date.now().toString(36);
  const placed = await codedOrder(request, shop, `Coded ${stamp}`, "lunch10", "07700 900123");
  expect(placed.totalPence).toBe(702);
  expect(placed.promo).toEqual({ code: "LUNCH10", amountPence: -78 });
  const id = (await boardOrders(request, shop)).find((order) => order.customerName === `Coded ${stamp}`)!.id;
  await page.goto(`/shop/orders/${id}`);
  const screen = page.getByTestId("order-screen").filter({ visible: true });
  const promoLine = screen.getByTestId("docket-promo");
  await expect(promoLine).toContainText("Code LUNCH10 10%");
  await expect(promoLine).toContainText("−£0.78");
  await expect(screen.getByTestId("docket-total")).toContainText("£7.02");
  await picture(page, "4-order-with-code");

  // The code counts it, and lists the order.
  await openMenu(page);
  await expect(lunch.getByTestId("promo-code-used")).toHaveText("Uses: 1");
  await section.getByTestId("promo-edit").click();
  await lunch.getByTestId("promo-orders").click();
  const uses = page.getByTestId("promo-code-orders");
  await expect(uses.getByTestId("promo-code-order")).toHaveCount(1);
  await expect(uses.getByTestId("promo-code-order").first()).toContainText(`Coded ${stamp}`);
  await expect(uses.getByTestId("promo-code-order").first()).toContainText("−£0.78 · £7.02");
  // The day before the month, on a device set to American English too (DAN-190).
  await expect(uses.getByTestId("promo-code-order").first()).toContainText(/· \d{1,2} [A-Z][a-z]{2,3} \d{2}:\d{2} ·/);
  await picture(page, "5-promo-code-orders");
  await uses.getByRole("button", { name: "Close" }).click();

  // Paused, customers cannot use it; orders already placed keep it.
  await lunch.getByTestId("promo-pause").click();
  await expect(lunch).toHaveAttribute("data-state", "paused");
  await expect(lunch.getByTestId("promo-code-state")).toHaveText("Paused");
  await expect(lunch.getByTestId("promo-pause")).toHaveText("Resume");

  // A free order: on the board at once, Paid, and nothing to mark as not paid.
  const free = await codedOrder(request, shop, `Free ${stamp}`, "FREE", "07700 900456", [{ number: 81, qty: 1 }]);
  expect(free.totalPence).toBe(0);
  const freeId = (await boardOrders(request, shop)).find((order) => order.customerName === `Free ${stamp}`)!.id;
  await page.goto("/shop/orders");
  const ticket = page.locator("section[data-column] article").filter({ visible: true }).filter({ hasText: `Free ${stamp}` });
  await expect(ticket.getByTestId("docket-payment")).toHaveText("Paid", { timeout: 20_000 });
  await picture(page, "6-free-order-on-the-board");
  await page.goto(`/shop/orders/${freeId}`);
  await expect(screen.getByTestId("docket-promo")).toContainText("−£3.90");
  await expect(screen.getByTestId("docket-total")).toContainText("£0.00");
  await expect(screen.getByTestId("order-paid-in-person")).toHaveCount(0);
  await expect(screen.getByTestId("order-to-pay")).toHaveCount(0);

  // Settings, Activity: each code added, and the pause.
  await page.goto("/shop/settings/activity");
  const what = page.getByTestId("activity-what").filter({ visible: true });
  await expect(what.filter({ hasText: "Added a promo code · LUNCH10" })).toHaveCount(1, { timeout: 15_000 });
  await expect(what.filter({ hasText: "Added a promo code · FREE" })).toHaveCount(1);
  await expect(what.filter({ hasText: "Paused a promo code · LUNCH10" })).toHaveCount(1);
  await expect(page.getByTestId("activity-entry").first().locator("time")).toHaveText(/^\d{1,2} [A-Z][a-z]{2,3} \d{2}:\d{2}$/);
  await picture(page, "7-activity");
});
