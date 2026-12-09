import { expect, test, type Browser, type Page } from "@playwright/test";
import { checkoutToPay, cloud, cloudGraphql, cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, orderingSite, tableService } from "./cloud-shop";

/*
 * A table's shared cart (DAN-136), across two guests' phones, the shop's
 * local Dan cloud and the dashboard. What one phone adds is on the other's
 * bill at once, each line saying who added it; anyone changes any line; a
 * guest can give a first name. A change made to a cart that has moved on is
 * refused. Both phones press Send together and the shop gets one order; the
 * cart empties on both, and the other phone says who sent it. Closing the
 * table ends the cart: the next party starts with an empty one.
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
  await expect(line(ben, /Egg fried rice/)).toContainText("2 ×");
  await ben.getByTestId("bill-close").click();
  await ben.getByRole("button", { name: /^Add: 80 / }).click();
  await expect(ben.getByTestId("basket-bar")).toContainText("3 items");

  // Ana's bill: both lines, saying who added each, and the note that the bill is the table's.
  await expect(ana.getByTestId("basket-bar")).toContainText("3 items", { timeout: 10_000 });
  await ana.getByTestId("basket-bar").click();
  await expect(line(ana, /Egg fried rice/)).toContainText("2 ×");
  await expect(line(ana, /Egg fried rice/).getByTestId("line-by")).toHaveText("Added by you");
  await expect(line(ana, /Boiled rice/).getByTestId("line-by")).toHaveText("Added by Ben");
  await expect(ana.getByTestId("checkout-table")).toContainText("Everyone at this table adds to this bill, and anyone can send it.");
  await picture(ana, "2-shared-bill-who-added");

  // A change made to the cart as it was before is refused: the cart has moved on.
  const stale = await fromPhone(ben, shop.address, "mutation($token: String!, $v: Int!, $l: String!) { setTableCartLine(token: $token, version: $v, lineId: $l, qty: 0) { cart { version } } }", { v: 0, l: "anything" });
  expect(stale.errors?.[0]?.extensions?.code).toBe("cart_changed");
  await expect(line(ana, /Boiled rice/)).toHaveCount(1);

  // Both phones go to the last step and press Send together: one order.
  await checkoutToPay(ana, "Ana");
  await ana.getByTestId("pay-at_shop").check();
  await ben.getByTestId("basket-bar").click();
  await checkoutToPay(ben, "Ben");
  await ben.getByTestId("pay-at_shop").check();
  await Promise.all([ana.getByTestId("send-order").click(), ben.getByTestId("send-order").click()]);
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
  await expect(sender.getByTestId("order-number")).toHaveText(`#${order.number}`, { timeout: 10_000 });
  // It names the sender as the table knows them: Ana gave no name at the table (the name at checkout is for the shop), so she is Guest 1.
  await expect(other.getByTestId("cart-sent")).toHaveText(`${anaSent ? "Guest 1" : "Ben"} sent the table's order, number ${order.number}.`, { timeout: 10_000 });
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

  // Staff mark the table paid: it closes, and the next party at table 5 starts with an empty cart.
  await other.getByRole("button", { name: /^Add: 81 / }).click();
  await expect(other.getByTestId("basket-bar")).toContainText("1 item");
  await tile(page, "5").click();
  const menu = page.getByTestId("floor-menu");
  await menu.getByTestId("floor-mark-paid").click();
  await menu.getByTestId("floor-pay-yes").click();
  await expect(other.getByTestId("table-notice")).toHaveAttribute("data-notice", "closed", { timeout: 10_000 });
  await expect(other.getByTestId("basket-bar")).toHaveCount(0);
  const next = await phone(browser);
  await next.goto(card);
  await expect(next.getByTestId("ordering-for")).toHaveText(/Eat in · Table 5/);
  await expect(next.getByTestId("in-order-81")).toHaveCount(0);
  await expect(next.getByTestId("basket-bar")).toHaveCount(0);
  await expect(next.getByTestId("cart-sent")).toHaveCount(0);
});
