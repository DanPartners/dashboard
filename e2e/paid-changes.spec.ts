import { expect, test, type Page } from "@playwright/test";
import { boxOf, changeAnswers, cloudGraphql, cloudShopOn, cloudShopSkip, customerOrder, customerTransfer, fakeStripe, makeCloudShop, openAsOwner, paidCardOrder, takesTransfers, type CloudShop } from "./cloud-shop";

/**
 * The money of a paid order that is changed or called off (DAN-273), on shops
 * of the spec's own in a local Dan cloud: the difference and Settled, what
 * the owner is told before a change is saved, and what goes back, and how,
 * when the order is turned down.
 */
test.skip(!cloudShopOn, cloudShopSkip);
test.describe.configure({ timeout: 150_000 });

const refundsFail = (account: string) => fetch(`${fakeStripe}/__refunds/fail?account=${account}`, { method: "POST" });
const screen = (page: Page) => page.getByTestId("order-screen").filter({ visible: true });
const difference = (page: Page) => screen(page).getByTestId("paid-difference");
const settled = (page: Page) => screen(page).getByTestId("settle-difference");

/** An order of two egg fried rice, £7.80, paid at the counter. Its id. */
async function cashOrder(page: Page, shop: CloudShop): Promise<string> {
  const made = await cloudGraphql<{ createOrder: { id: string } }>(
    page.request,
    "mutation($i: CreateOrderInput!) { createOrder(input: $i) { id } }",
    { i: { source: "counter", fulfilment: "collection", customerName: "Mr Chan", phone: "", lines: [{ number: 81, qty: 2 }], pay: "paid" } },
    shop.token,
  );
  return made.createOrder.id;
}

/** The owner has it changed, on another device, to so many egg fried rice at £3.90. */
const change = (page: Page, shop: CloudShop, id: string, qty: number) =>
  cloudGraphql(page.request, "mutation($id: ID!, $i: OrderEditInput!) { editOrder(id: $id, input: $i) { id } }", { id, i: { lines: [{ number: 81, qty }] } }, shop.token);
/** Settled pressed on another device. */
const settle = (page: Page, shop: CloudShop, id: string, differencePence: number) =>
  cloudGraphql(page.request, "mutation($id: ID!, $d: Int!) { settleDifference(id: $id, differencePence: $d) { id } }", { id, d: differencePence }, shop.token);

async function openOrder(page: Page, shop: CloudShop, id: string) {
  await openAsOwner(page, shop);
  await page.goto(`/shop/orders/${id}`);
  await expect(screen(page)).toBeVisible({ timeout: 20_000 });
}

async function inChinese(page: Page) {
  await page.evaluate(() => {
    const kept = JSON.parse(localStorage.getItem("dan.v1")!) as object;
    localStorage.setItem("dan.v1", JSON.stringify({ ...kept, locale: "zh-Hant" }));
  });
  await page.reload();
}

test("Settled takes the difference away on every device, and the record keeps who pressed it and the sum; changed again, only the new one shows", async ({ page, context }) => {
  const shop = await makeCloudShop(page.request, "settled");
  const id = await cashOrder(page, shop);
  await openOrder(page, shop, id);
  await expect(difference(page)).toHaveCount(0);

  // Before a change to a paid order is saved, its details or its items: the customer is asked, and the money is the owner's to settle.
  await screen(page).getByTestId("order-open-details").click();
  const ask = "Ask the customer before you change a paid order. Dan does not collect or refund the difference: do that yourself, in person or in Stripe.";
  await expect(screen(page).getByTestId("edit-paid-ask")).toHaveText(ask);
  await screen(page).getByTestId("order-back").click();
  await screen(page).getByTestId("order-open-items").click();
  await expect(screen(page).getByTestId("edit-paid-ask")).toHaveText(ask);
  const said = await boxOf(screen(page).getByTestId("edit-paid-ask"));
  const save = screen(page).getByRole("button", { name: "Save changes" });
  expect(said.y + said.height).toBeLessThanOrEqual((await boxOf(save)).y);
  await screen(page).locator('[data-testid="edit-line"][data-number="81"]').getByRole("button", { name: "−" }).click();
  await expect(difference(page)).toContainText("£3.90 to refund");
  // Nothing to settle before it is saved.
  await expect(settled(page)).toHaveCount(0);
  await save.click();
  await expect(screen(page).getByTestId("edit-status")).toContainText("Saved.");
  await screen(page).getByTestId("order-back").click();
  await expect(difference(page).locator("p")).toHaveText("Paid: £7.80. Bill is now £3.90. £3.90 to refund.");

  // Only on the order's own page; the board shows the line, and loses it with everyone.
  const other = await context.newPage();
  await other.goto("/shop/orders");
  const ticket = other.locator(`article[data-order-id="${id}"]`).filter({ visible: true });
  await expect(ticket.getByTestId("paid-difference")).toBeVisible({ timeout: 20_000 });
  await expect(ticket.getByTestId("settle-difference")).toHaveCount(0);
  await expect(settled(page)).toHaveText("Settled");
  await settled(page).click();
  await expect(difference(page)).toHaveCount(0);
  await expect(ticket.getByTestId("paid-difference")).toHaveCount(0);

  // Changed again: £3.90 is what the shop holds, and only the new difference shows.
  await change(page, shop, id, 2);
  await expect(difference(page).locator("p")).toHaveText("Paid: £3.90. Bill is now £7.80. £3.90 to collect.");
  await page.waitForTimeout(1000); // past the moment in which a double tap counts once
  await settled(page).click();
  await expect(difference(page)).toHaveCount(0);

  await screen(page).getByTestId("order-open-record").click();
  const entries = screen(page).locator('[data-testid="record-entry"][data-kind="settle"]');
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toContainText("£3.90 collected");
  await expect(entries.last()).toContainText("£3.90 given back");
  await expect(entries.last().getByTestId("record-by")).toHaveText("Mei Chan");
  await inChinese(page);
  await screen(page).getByTestId("order-open-record").click();
  await expect(entries.first()).toContainText("已收取 £3.90", { timeout: 20_000 });
  await expect(entries.last()).toContainText("已退回 £3.90");
  await page.goto("/shop/settings/activity");
  const done = page.locator('[data-testid="activity-entry"][data-action="difference_settled"]').filter({ visible: true });
  await expect(done).toHaveCount(2, { timeout: 20_000 });
  await expect(done.last()).toContainText("已退回 £3.90");
});

test("Settled pressed twice counts once, and one for a sum that is another by now is refused, with the new sum shown", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "settletwice");
  const id = await cashOrder(page, shop);
  await change(page, shop, id, 1);
  await openOrder(page, shop, id);
  await expect(difference(page)).toContainText("£3.90 to refund");

  // Its press reaches the cloud after another device changed the order.
  let meanwhile: (() => Promise<unknown>) | null = () => change(page, shop, id, 3);
  await page.route("**/graphql", async (route) => {
    if (!((route.request().postDataJSON() as { query?: string } | null)?.query ?? "").includes("settleDifference")) return route.fallback();
    await meanwhile?.();
    await route.fallback();
  });
  await settled(page).click();
  await expect(page.getByTestId("settle-problem")).toHaveText("This order has changed since. The sum here is the one now.");
  await expect(difference(page).locator("p").first()).toHaveText("Paid: £7.80. Bill is now £11.70. £3.90 to collect.");
  // It was said of that sum: with another one there, it goes.
  await change(page, shop, id, 4);
  await expect(difference(page).locator("p").first()).toHaveText("Paid: £7.80. Bill is now £15.60. £7.80 to collect.");
  await expect(page.getByTestId("settle-problem")).toHaveCount(0);

  // The same sum settled on another device a moment before: the press says nothing went wrong, and it counts once.
  meanwhile = () => settle(page, shop, id, 780);
  await page.waitForTimeout(1000); // past the moment in which a double tap counts once
  await settled(page).click();
  await expect(difference(page)).toHaveCount(0);
  const { orderEdits } = await cloudGraphql<{ orderEdits: { kind: string; settledPence: number | null }[] }>(page.request, "query($id: ID!) { orderEdits(orderId: $id) { kind settledPence } }", { id }, shop.token);
  expect(orderEdits.filter((edit) => edit.kind === "settle").map((edit) => edit.settledPence)).toEqual([780]);
});

test("refused with the new sum not to be read, Settled does not call the old one new; the next press that reads it does", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "settlestale");
  const id = await cashOrder(page, shop);
  await change(page, shop, id, 1);
  // Once the page is open the live channel says nothing, and after the refusal no order can be read.
  let quiet = false;
  await page.routeWebSocket(/graphql\/ws/, (socket) => {
    const cloud = socket.connectToServer();
    cloud.onMessage((message) => {
      if (!quiet) socket.send(message);
    });
  });
  let down = false;
  let first = true;
  await openOrder(page, shop, id);
  await expect(difference(page)).toContainText("£3.90 to refund");
  quiet = true;
  await page.route("**/graphql", async (route) => {
    const query = (route.request().postDataJSON() as { query?: string } | null)?.query ?? "";
    if (query.includes("settleDifference")) {
      if (first) await change(page, shop, id, 3);
      down = first;
      first = false;
    } else if (down) return route.abort();
    await route.fallback();
  });
  await settled(page).click();
  await expect(page.getByTestId("settle-problem")).toHaveText("This order has changed since, and the new sum could not be read. Press Settled again.");
  await expect(difference(page)).toContainText("£3.90 to refund");
  await page.waitForTimeout(1000);
  await settled(page).click();
  await expect(difference(page).locator("p").first()).toHaveText("Paid: £7.80. Bill is now £11.70. £3.90 to collect.");
  await expect(page.getByTestId("settle-problem")).toHaveText("This order has changed since. The sum here is the one now.");
});

test("a card payment that has gone back in full already: calling the order off does not say that nothing was paid online", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "allback");
  await paidCardOrder(page.request, shop, "Carol");
  const { orders } = await cloudGraphql<{ orders: { id: string; totalPence: number }[] }>(page.request, "{ orders { id totalPence } }", {}, shop.token);
  await openAsOwner(page, shop);
  // As the cloud answers once the whole sum has gone back and is settled.
  await changeAnswers(page, (text) => text.replace(/"giveBack":\{[^}]*\}/g, '"giveBack":null').replace(/"settledPence":null/g, `"settledPence":${-orders[0].totalPence}`));
  await page.goto(`/shop/orders/${orders[0].id}`);
  await screen(page).getByTestId("order-open-cancel").click();
  await expect(screen(page).getByTestId("cancel-plan")).toContainText("The payment has already gone back in full, so there is nothing to refund.");
  await inChinese(page);
  await screen(page).getByTestId("order-open-cancel").click();
  await expect(screen(page).getByTestId("cancel-plan")).toContainText("款項已全數退回，不用再退款。");
});

test("an order paid at the counter: the owner is told to give the money back, before it is turned down and on it afterwards, and no old difference stays", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "cashback");
  // Ordered online to pay at the counter, and paid there while it is still New: that is when it can be turned down.
  await customerOrder(page.request, shop.address, { name: "Mr Chan", lines: [{ number: 81, qty: 2 }] });
  const { orders } = await cloudGraphql<{ orders: { id: string }[] }>(page.request, "{ orders { id } }", {}, shop.token);
  const id = orders[0].id;
  await cloudGraphql(page.request, "mutation($id: ID!) { markOrderPaid(id: $id) { id } }", { id }, shop.token);
  await change(page, shop, id, 1);
  await openAsOwner(page, shop);
  const ticket = page.locator(`article[data-order-id="${id}"]`).filter({ visible: true });
  await ticket.getByTestId("docket-reject").click();
  await expect(ticket.getByTestId("reject-confirm")).toContainText("Paid at the counter: £7.80. Give this back to the customer yourself.");
  await expect(ticket.getByTestId("reject-confirm")).not.toContainText("nothing to refund");
  await ticket.getByTestId("reject-yes").click();
  await page.goto(`/shop/orders/${id}`);
  const note = screen(page).getByTestId("counter-note");
  await expect(note).toHaveText("Paid at the counter: £7.80. Give this back to the customer yourself.", { timeout: 20_000 });
  await expect(difference(page)).toHaveCount(0);
  await expect(screen(page).getByTestId("refund-note")).toHaveCount(0);
  await inChinese(page);
  await expect(note).toHaveText("已在櫃檯付款：£7.80。請自行退還給顧客。", { timeout: 20_000 });

  // Placed long ago and cancelled now: the money is still to go back.
  await changeAnswers(page, (text) => text.replace(/"createdAt":"[^"]*"/g, '"createdAt":"2026-12-01T18:00:00.000Z"'));
  await page.reload();
  await expect(screen(page).getByTestId("order-cancelled-note")).toBeVisible({ timeout: 20_000 });
  await expect(note).toHaveText("已在櫃檯付款：£7.80。請自行退還給顧客。");
});

test("a part given back and settled, then called off: the card gets the rest, and a refund that fails names the rest", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "restback");
  for (const fails of [false, true]) {
    const name = fails ? "Fails" : "Works";
    if (fails) await refundsFail(shop.account);
    await paidCardOrder(page.request, shop, name);
    const { orders } = await cloudGraphql<{ orders: { id: string; customerName: string }[] }>(page.request, "{ orders { id customerName } }", {}, shop.token);
    const id = orders.find((order) => order.customerName === name)!.id;
    await change(page, shop, id, 1);
    await settle(page, shop, id, -390);
    await openOrder(page, shop, id);
    await screen(page).getByTestId("order-open-cancel").click();
    await expect(screen(page).getByTestId("cancel-plan")).toContainText("£3.90 will be refunded to the customer's card.");
    await screen(page).getByTestId("cancel-start").click();
    await expect(screen(page).getByTestId("cancel-confirm")).toHaveText(/and refund £3\.90$/);
    await screen(page).getByTestId("cancel-confirm").click();
    await expect(screen(page).getByTestId("refund-note")).toHaveText(fails ? "The refund of £3.90 failed. Try it in Stripe. If it cannot go back that way, pay the customer another way." : "£3.90 refunded to the card.", { timeout: 60_000 });
    await expect(screen(page).getByTestId("counter-note")).toHaveCount(0);
  }
});

test("a transfer with more collected at the counter: two lines, one for each way the money goes back", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "bothways");
  await takesTransfers(page.request, shop);
  const reference = await customerTransfer(page.request, shop, { name: "Carol" });
  const { awaitingPayments } = await cloudGraphql<{ awaitingPayments: { id: string }[] }>(page.request, "{ awaitingPayments { id } }", {}, shop.token);
  await cloudGraphql(page.request, "mutation($id: ID!) { markBankTransferPaid(id: $id) { id } }", { id: awaitingPayments[0].id }, shop.token);
  const { orders } = await cloudGraphql<{ orders: { id: string }[] }>(page.request, "{ orders { id } }", {}, shop.token);
  await change(page, shop, orders[0].id, 2);
  await settle(page, shop, orders[0].id, 390);
  await openOrder(page, shop, orders[0].id);
  await screen(page).getByTestId("order-open-cancel").click();
  const byTransfer = `Paid by bank transfer, reference ${reference}. Return this to the customer yourself: £3.90.`;
  const byHand = "Paid at the counter: £3.90. Give this back to the customer yourself.";
  const plan = screen(page).getByTestId("cancel-plan").getByRole("listitem");
  await expect(plan.nth(0)).toHaveText(byTransfer);
  await expect(plan.nth(1)).toHaveText(byHand);
  await screen(page).getByTestId("cancel-start").click();
  await screen(page).getByTestId("cancel-confirm").click();
  await expect(screen(page).getByTestId("refund-note")).toHaveText(byTransfer);
  await expect(screen(page).getByTestId("counter-note")).toHaveText(byHand);
});
