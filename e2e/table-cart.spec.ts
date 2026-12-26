import { expect, test, type Browser, type Page } from "@playwright/test";
import { cardPaid, checkoutToPay, cloud, cloudGraphql, cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, orderingSite, standInStripe, stripeAsked, stripeRefuses, tableService } from "./cloud-shop";
import { orderLabel } from "../src/lib/format";

/*
 * A table's shared cart (DAN-136), across two guests' phones, the shop's
 * local Dan cloud and the dashboard. What one phone adds is on the other's
 * bill at once, each line saying who added it; anyone changes any line; a
 * guest can give a first name. A change made to a cart that has moved on is
 * refused. Both phones press Send together and the shop gets one order; the
 * cart empties on both, and the other phone says who sent it. Closing the
 * table ends the cart: the next party starts with an empty one.
 *
 * Paid by card (DAN-145), the cart waits for the payment: the other phone
 * says who is paying and cannot change it; the guest paying goes back to the
 * bill, which cancels the payment and gives the cart back on both phones; a
 * payment that goes through empties it with the order's number. While a
 * guest pays, the floor plan says the table is paying by card, and its menu
 * says who (DAN-146).
 *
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

/** A guest's phone: a browser of its own, so each phone has its own tab. */
async function phone(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: pictures ? 2 : 1 });
  return context.newPage();
}

/** Calls the shop's customer API from a guest's phone, as its site does, with the phone's own token. */
async function fromPhone(guest: Page, address: string, query: string, variables: Record<string, unknown>): Promise<{ data?: unknown; errors?: { extensions?: { code?: string } }[] }> {
  return guest.evaluate(
    async ({ url, query, variables }) => {
      const kept = Object.keys(sessionStorage).find((key) => key.includes("dan.customer.seat"));
      const token = kept ? (JSON.parse(sessionStorage.getItem(kept) ?? "{}") as { token?: string }).token : undefined;
      const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query, variables: { ...variables, token } }) });
      return response.json();
    },
    { url: `${cloud}/graphql?shop=${encodeURIComponent(address)}`, query, variables },
  );
}

const tile = (page: Page, name: string) => page.locator(`[data-testid="floor-table"][data-table="${name}"]`);
const line = (guest: Page, name: RegExp) => guest.getByTestId("checkout-line").filter({ hasText: name });

const FIVE = "t5555555555555555";

test("phones at a table share one cart: both see each add and who made it, a stale change is refused, two sends make one order, and closing the table ends the cart", async ({ page, browser }) => {
  test.setTimeout(300_000);
  if (pictures) await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await makeCloudShop(page.request, "cart");
  await tableService(page.request, shop);
  await cloudGraphql(page.request, "mutation($p: FloorPlanInput!) { saveFloorPlan(plan: $p) { tables { id } } }", { p: { areas: [], tables: [{ id: FIVE, name: "5", areaId: null }] } }, shop.token);
  const codes = await cloudGraphql<{ tableCodes: { tableId: string; code: string }[] }>(page.request, "{ tableCodes { tableId code } }", {}, shop.token);
  const card = `${orderingSite(shop)}/t/${codes.tableCodes[0].code}`;
  await openAsOwner(page, shop);
  await page.goto("/shop/floor");

  // Ana and Ben scan table 5's card.
  const ana = await phone(browser);
  await ana.goto(card);
  await expect(ana.getByTestId("ordering-for")).toHaveText(/Eat in · Table 5/);
  const ben = await phone(browser);
  await ben.goto(card);
  await expect(ben.getByTestId("ordering-for")).toHaveText(/Eat in · Table 5/);

  // Ana adds egg fried rice: it is on Ben's bill too, at once.
  await ana.getByRole("button", { name: /^Add: 81 / }).click();
  await expect(ana.getByTestId("basket-bar")).toContainText("1 item");
  await expect(ben.getByTestId("basket-bar")).toContainText("1 item", { timeout: 10_000 });
  await expect(ben.getByTestId("in-order-81")).toContainText("1");
  await picture(ben, "1-phone-sees-the-other-add");

  // Ben opens the bill: he is Guest 2, and the line says Guest 1 added it. He gives his name.
  await ben.getByTestId("basket-bar").click();
  await expect(ben.getByTestId("table-guest-name")).toHaveText("Guest 2");
  await expect(line(ben, /Egg fried rice/).getByTestId("line-by")).toHaveText("Added by Guest 1");
  await ben.getByTestId("table-guest-edit").click();
  await ben.getByTestId("table-guest-input").fill("Ben");
  await ben.getByTestId("table-guest-input").press("Enter");
  await expect(ben.getByTestId("table-guest-name")).toHaveText("Ben");
  // Enter saved the name and sent nothing: still the bill's first step.
  await expect(ben.getByTestId("checkout-step")).toHaveAttribute("data-step", "order");

  // Anyone changes any line: Ben adds one more of Ana's rice. Then he adds boiled rice from the menu.
  await line(ben, /Egg fried rice/).getByRole("button", { name: "Add: 81", exact: true }).click();
  // How many is read where it is changed, between the − and the + (DAN-191).
  await expect(line(ben, /Egg fried rice/).getByTestId("line-qty")).toHaveText("2");
  await ben.getByTestId("bill-close").click();
  await ben.getByRole("button", { name: /^Add: 80 / }).click();
  await expect(ben.getByTestId("basket-bar")).toContainText("3 items");

  // Ana's bill: both lines, saying who added each, and the note that the bill is the table's.
  await expect(ana.getByTestId("basket-bar")).toContainText("3 items", { timeout: 10_000 });
  await ana.getByTestId("basket-bar").click();
  await expect(line(ana, /Egg fried rice/).getByTestId("line-qty")).toHaveText("2");
  await expect(line(ana, /Egg fried rice/).getByTestId("line-by")).toHaveText("Added by you");
  await expect(line(ana, /Boiled rice/).getByTestId("line-by")).toHaveText("Added by Ben");
  await expect(ana.getByTestId("checkout-table")).toContainText("Everyone at this table adds to this bill, and anyone can send it.");
  await picture(ana, "2-shared-bill-who-added");

  // A change made to the cart as it was before is refused: the cart has moved on.
  const stale = await fromPhone(ben, shop.address, "mutation($token: String!, $v: Int!, $l: String!) { setTableCartLine(token: $token, version: $v, lineId: $l, qty: 0) { cart { version } } }", { v: 0, l: "anything" });
  expect(stale.errors?.[0]?.extensions?.code).toBe("cart_changed");
  await expect(line(ana, /Boiled rice/)).toHaveCount(1);

  // Both phones go to pay and press Send together: one order.
  await checkoutToPay(ana, "Ana", "at_shop");
  await ben.getByTestId("basket-bar").click();
  await checkoutToPay(ben, "Ben", "at_shop");
  const sends = [ana, ben].map((guest) => guest.getByTestId("send-order"));
  for (const send of sends) await expect(send).toBeEnabled();
  // Pressed at one moment: a click that waited for its button could come after the other's order, which empties the cart.
  await Promise.all(sends.map((send) => send.dispatchEvent("click")));
  const orders = async () => (await cloudGraphql<{ orders: { number: number; table: string | null; lines: { number: number; qty: number }[] }[] }>(page.request, "{ orders { number table lines { number qty } } }", {}, shop.token)).orders;
  await expect.poll(async () => (await orders()).length, { timeout: 15_000 }).toBe(1);
  const [order] = await orders();
  expect(order.table).toBe("5");
  expect(order.lines.map((entry) => [entry.number, entry.qty]).sort()).toEqual([
    [80, 1],
    [81, 2],
  ]);
  // The phone that sent it goes to its order's page; the other empties, and says who sent the table's order.
  await expect.poll(async () => [ana.url(), ben.url()].filter((url) => url.includes("/order/")).length, { timeout: 15_000 }).toBe(1);
  const anaSent = ana.url().includes("/order/");
  const [sender, other] = anaSent ? [ana, ben] : [ben, ana];
  await expect(sender.getByTestId("order-number")).toHaveText(orderLabel(order.number), { timeout: 10_000 });
  // It names the sender as the table knows them: Ana gave no name at the table (the name at checkout is for the shop), so she is Guest 1.
  await expect(other.getByTestId("cart-sent")).toHaveText(`${anaSent ? "Guest 1" : "Ben"} sent the table’s order as ${orderLabel(order.number)}.`, { timeout: 10_000 });
  await expect(other.getByTestId("basket-bar")).toHaveCount(0);
  // The note sits where the bill was, so it is seen wherever the guest is on the menu.
  await expect(other.getByTestId("cart-sent")).toBeInViewport();
  await picture(other, "3-other-phone-after-send");
  await picture(sender, "4-sender-order-page");
  await expect(tile(page, "5")).toHaveAttribute("data-to-pay", "true", { timeout: 10_000 });
  await picture(page, "5-floor-plan-one-order");
  // Still the one order once both phones have settled.
  expect(await orders()).toHaveLength(1);
  // The guest can close the note.
  await other.getByTestId("cart-sent-close").click();
  await expect(other.getByTestId("cart-sent")).toHaveCount(0);

  // Staff mark the table paid and close it (Mark paid leaves a table open while its food is made, DAN-274): the next party at table 5 starts with an empty cart.
  await other.getByRole("button", { name: /^Add: 81 / }).click();
  await expect(other.getByTestId("basket-bar")).toContainText("1 item");
  await tile(page, "5").click();
  const menu = page.getByTestId("floor-menu");
  await menu.getByTestId("floor-mark-paid").click();
  await menu.getByTestId("floor-pay-yes").click();
  await expect(menu.getByTestId("floor-menu-note")).toHaveText("Table 5 is paid.");
  await menu.getByTestId("floor-close-table").click();
  await menu.getByTestId("floor-close-yes").click();
  await expect(other.getByTestId("table-notice")).toHaveAttribute("data-notice", "closed", { timeout: 10_000 });
  await expect(other.getByTestId("basket-bar")).toHaveCount(0);
  const next = await phone(browser);
  await next.goto(card);
  await expect(next.getByTestId("ordering-for")).toHaveText(/Eat in · Table 5/);
  await expect(next.getByTestId("in-order-81")).toHaveCount(0);
  await expect(next.getByTestId("basket-bar")).toHaveCount(0);
  await expect(next.getByTestId("cart-sent")).toHaveCount(0);
});

const SIX = "t6666666666666666";

/** A guest gives the first name the table knows them by. */
async function nameAt(guest: Page, name: string) {
  await guest.getByTestId("table-guest-edit").click();
  await guest.getByTestId("table-guest-input").fill(name);
  await guest.getByTestId("table-guest-input").press("Enter");
  await expect(guest.getByTestId("table-guest-name")).toHaveText(name);
}

test("a table's cart paid by card waits for the payment: the other phone sees who is paying, going back gives the cart back on both, and a paid one empties with its number", async ({ page, browser }) => {
  test.setTimeout(300_000);
  if (pictures) await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await makeCloudShop(page.request, "cartcard");
  await tableService(page.request, shop);
  await cloudGraphql(page.request, "mutation($p: FloorPlanInput!) { saveFloorPlan(plan: $p) { tables { id } } }", { p: { areas: [], tables: [{ id: SIX, name: "6", areaId: null }] } }, shop.token);
  const codes = await cloudGraphql<{ tableCodes: { tableId: string; code: string }[] }>(page.request, "{ tableCodes { tableId code } }", {}, shop.token);
  const card = `${orderingSite(shop)}/t/${codes.tableCodes[0].code}`;
  const intents = async () => (await stripeAsked()).intents.filter((intent) => intent.account === shop.account);
  // The owner's floor plan, to see the table while a guest pays (DAN-146).
  await openAsOwner(page, shop);
  await page.goto("/shop/floor");
  await expect(tile(page, "6")).toHaveAttribute("data-card-payment", "false");

  const ana = await phone(browser);
  await standInStripe(ana);
  await ana.goto(card);
  await expect(ana.getByTestId("ordering-for")).toHaveText(/Eat in · Table 6/);
  const ben = await phone(browser);
  await standInStripe(ben);
  await ben.goto(card);
  await expect(ben.getByTestId("ordering-for")).toHaveText(/Eat in · Table 6/);

  // Ana adds egg fried rice, names herself, and pays for the table's order by card.
  await ana.getByRole("button", { name: /^Add: 81 / }).click();
  await expect(ben.getByTestId("basket-bar")).toContainText("1 item", { timeout: 10_000 });
  await ana.getByTestId("basket-bar").click();
  await nameAt(ana, "Ana");
  await expect(async () => {
    await checkoutToPay(ana, "Ana", "card");
  }).toPass({ timeout: 30_000 });
  // Her card is refused, so the payment waits: the checkout's last step stays, says why, and has the way back (DAN-242).
  await stripeRefuses(ana, "Your card was declined.");
  await ana.getByTestId("send-order").click();
  await expect(ana.getByTestId("pay-failed")).toHaveText("Your card was declined.", { timeout: 10_000 });
  await expect(ana.getByTestId("checkout-step")).toHaveAttribute("data-step", "pay");
  await expect(ana.getByTestId("pay-back-to-bill").locator("[data-on]")).toHaveText("Back to the bill");
  await expect.poll(async () => (await intents()).length, { timeout: 10_000 }).toBe(1);
  const [anas] = await intents();
  await picture(ana, "1-paying-with-back-to-the-bill");

  // Ben's phone: the cart is still there, and says Ana is paying for it. He cannot add to it or change it.
  await expect(ben.getByTestId("bill-paying-by")).toHaveText("Ana is paying for the table’s order.", { timeout: 10_000 });
  await expect(ben.getByTestId("basket-bar")).toContainText("1 item");
  await picture(ben, "2-other-phone-sees-who-is-paying");
  await ben.getByRole("button", { name: /^Add: 80 / }).click();
  await expect(ben.getByTestId("cart-problem")).toHaveText("Someone at your table is paying for the order. Wait until they have paid or gone back to the bill.");
  await ben.getByTestId("basket-bar").click();
  await expect(ben.getByTestId("cart-sending")).toHaveText("Ana is paying for the table’s order.");
  await expect(line(ben, /Egg fried rice/).getByRole("button", { name: "Add: 81", exact: true })).toBeDisabled();
  await picture(ben, "3-other-phone-locked");

  // The floor plan says table 6 is paying by card, and its menu says who and since when (DAN-146).
  await expect(tile(page, "6")).toHaveAttribute("data-card-payment", "true", { timeout: 10_000 });
  const paying = tile(page, "6").getByTestId("floor-table-card-payment");
  await expect(paying).toHaveText("Paying by card");
  // The words are whole on the tile, not cut short, on a computer and on a phone.
  const whole = () => paying.evaluate((label) => label.scrollWidth <= label.clientWidth && label.getBoundingClientRect().right <= label.closest("button")!.getBoundingClientRect().right);
  expect(await whole()).toBe(true);
  await picture(page, "3a-floor-plan-paying-by-card");
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await whole()).toBe(true);
  await picture(page, "3a-floor-plan-paying-by-card-phone");
  await page.setViewportSize(size);
  await tile(page, "6").click();
  await page.getByTestId("floor-details").click();
  await expect(page.getByTestId("floor-menu-card-payment")).toHaveText(/^Ana is paying for the table’s order by card, since \d{2}:\d{2}\. It goes on the board once paid\.$/);
  await picture(page, "3b-floor-menu-who-is-paying");
  await page.getByTestId("floor-menu-close").click();
  await expect(page.getByTestId("floor-menu")).toHaveCount(0);

  // Ana goes back to the bill: the payment is cancelled, and the cart is as it was on both phones.
  await ana.getByTestId("pay-back-to-bill").click();
  await expect(ana.getByTestId("checkout-step")).toHaveAttribute("data-step", "order", { timeout: 10_000 });
  await expect(line(ana, /Egg fried rice/).getByTestId("line-qty")).toHaveText("1");
  expect((await stripeAsked()).cancelled).toContain(anas.id);
  await expect(ben.getByTestId("cart-sending")).toHaveCount(0, { timeout: 10_000 });
  await expect(line(ben, /Egg fried rice/).getByRole("button", { name: "Add: 81", exact: true })).toBeEnabled();
  await picture(ana, "4-back-to-the-bill");
  await picture(ben, "5-other-phone-unlocked");
  // The floor plan lets go of it too.
  await expect(tile(page, "6")).toHaveAttribute("data-card-payment", "false", { timeout: 10_000 });
  await expect(tile(page, "6").getByTestId("floor-table-card-payment")).toHaveCount(0);

  // Now Ben adds boiled rice and pays for it all; Ana's phone says he is paying.
  await nameAt(ben, "Ben");
  await ben.getByTestId("bill-close").click();
  await ben.getByRole("button", { name: /^Add: 80 / }).click();
  await expect(ben.getByTestId("basket-bar")).toContainText("2 items");
  await ben.getByTestId("basket-bar").click();
  await checkoutToPay(ben, "Ben", "card");
  await ben.getByTestId("send-order").click();
  await expect(ana.getByTestId("cart-sending")).toHaveText("Ben is paying for the table’s order.", { timeout: 10_000 });
  await expect.poll(async () => (await intents()).length, { timeout: 10_000 }).toBe(2);
  const bens = (await intents())[1];

  // Stripe says Ben's payment went through: one order for the shop, and the cart empties with its number on Ana's phone.
  await cardPaid(page.request, bens.id, Number(bens.amount));
  const orders = async () => (await cloudGraphql<{ orders: { number: number; table: string | null; lines: { number: number; qty: number }[] }[] }>(page.request, "{ orders { number table lines { number qty } } }", {}, shop.token)).orders;
  await expect.poll(async () => (await orders()).length, { timeout: 15_000 }).toBe(1);
  const [order] = await orders();
  expect(order.table).toBe("6");
  expect(order.lines.map((entry) => [entry.number, entry.qty]).sort()).toEqual([
    [80, 1],
    [81, 1],
  ]);
  await expect(ana.getByTestId("cart-sent")).toHaveText(`Ben sent the table’s order as ${orderLabel(order.number)}.`, { timeout: 15_000 });
  await expect(ana.getByTestId("basket-bar")).toHaveCount(0);
  await expect(ben).toHaveURL(/\/order\//, { timeout: 15_000 });
  await expect(ben.getByTestId("order-number")).toHaveText(orderLabel(order.number), { timeout: 10_000 });
  await picture(ana, "6-paid-cart-empties-with-number");
  await picture(ben, "7-payer-order-page");
});
