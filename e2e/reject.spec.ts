import { expect, test } from "@playwright/test";
import { boardOrders, cloudShopOn, cloudShopSkip, fakeStripe, makeCloudShop, paidCardOrder, refundSettled, signInOwner, stripeAsked } from "./cloud-shop";

/**
 * Reject on a new ticket (RK, 7 Dec 2026, DAN-131): Dan never holds a
 * payment. The card is charged when the customer orders; the owner can turn a
 * new order down from its ticket, and the card is refunded in full. End to end
 * through a real Dan cloud, on a shop of its own, with the stand-in Stripe in
 * e2e/stand-ins/fake-stripe.mjs. Never the real Stripe.
 */
/** How the stand-in answers this shop's refunds: other specs' shops are not affected. */
const refundsAs = (account: string, as: "ok" | "pending") => fetch(`${fakeStripe}/__refunds/${as}?account=${account}`, { method: "POST" });

test("the owner rejects a new card order from its ticket: refunded in full, logged; a refund Stripe holds shows until Stripe makes it", async ({ page, request }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(240_000);
  const shop = await makeCloudShop(request, "reject");
  const stamp = Date.now().toString(36);
  const name = `Reject ${stamp}`;
  const paid = await paidCardOrder(request, shop, name);
  const id = (await boardOrders(request, shop)).find((order) => order.customerName === name)!.id;

  await page.setViewportSize({ width: 1280, height: 1000 });
  await signInOwner(page, shop);
  const onBoard = (who: string) => page.locator("section[data-column] article").filter({ visible: true }).filter({ hasText: who });
  const docket = onBoard(name);
  await expect(docket).toBeVisible({ timeout: 20_000 });
  const number = (await docket.getByTestId("docket-number").textContent())!.trim();

  // One question: what happens to the money, and that the customer is told.
  await docket.getByTestId("docket-reject").click();
  const confirm = docket.getByTestId("reject-confirm");
  await expect(confirm).toHaveAttribute("data-refund", "card");
  await expect(confirm).toContainText("£7.80 will be refunded to the customer's card, in full.");
  await expect(confirm).toContainText("The customer is told the shop could not take it.");
  await expect(confirm.getByTestId("reject-yes")).toHaveText(`Yes, reject ${number} and refund £7.80`);
  // Keep: nothing changes.
  await confirm.getByTestId("reject-keep").click();
  await expect(docket.getByTestId("docket-reject")).toBeVisible();
  expect((await stripeAsked()).refunds.filter((refund) => refund.paymentIntent === paid.intent)).toHaveLength(0);

  await docket.getByTestId("docket-reject").click();
  await confirm.getByTestId("reject-yes").click();
  // It leaves the board at once, on this tablet and every other.
  await expect(onBoard(name)).toHaveCount(0);

  // Its page says it was turned down, and the cloud refunds the card through Stripe, once.
  await page.goto(`/shop/orders/${id}`);
  const screen = page.getByTestId("order-screen").filter({ visible: true });
  await expect(screen.getByTestId("order-cancelled-note")).toContainText("Turned down while it was new. The customer was told the shop could not take it.");
  await expect(screen.getByTestId("docket-cancelled")).toHaveText("Rejected");
  const note = screen.getByTestId("refund-note");
  await expect(note).toHaveAttribute("data-refund", "refunded", { timeout: 60_000 });
  await expect(note).toHaveText("£7.80 refunded to the card.");
  await screen.getByTestId("order-open-record").click();
  const entry = screen.getByTestId("order-record").getByTestId("record-entry").first();
  await expect(entry).toHaveAttribute("data-kind", "reject");
  await expect(entry).toContainText("Rejected (it was in New)");
  await expect(entry).toContainText("Card refund asked for: £7.80");
  const refunds = (await stripeAsked()).refunds.filter((refund) => refund.paymentIntent === paid.intent);
  expect(refunds).toHaveLength(1);
  // Dan took no fee on it (the launch offer), so none is asked back: Stripe would refuse the whole refund (DAN-207).
  expect(refunds[0]).toMatchObject({ status: "succeeded", amount: 780, feeRefunded: false, account: shop.account });

  // A refund Stripe holds as pending (the shop's Stripe balance is short): shown as waiting, then made.
  await refundsAs(shop.account, "pending");
  const held = `Held ${stamp}`;
  const second = await paidCardOrder(request, shop, held);
  const heldId = (await boardOrders(request, shop)).find((order) => order.customerName === held)!.id;
  await page.goto("/shop/orders");
  await expect(onBoard(held)).toBeVisible({ timeout: 20_000 });
  const heldNumber = (await onBoard(held).getByTestId("docket-number").textContent())!.trim();
  await onBoard(held).getByTestId("docket-reject").click();
  await onBoard(held).getByTestId("reject-yes").click();
  await expect(onBoard(held)).toHaveCount(0);
  await page.goto(`/shop/orders/${heldId}`);
  await expect(note).toHaveAttribute("data-refund", "held", { timeout: 60_000 });
  await expect(note).toHaveText("£7.80 is waiting at Stripe to go back to the card, usually because the Stripe balance is too low for now. This line changes when it is done.");
  await refundSettled(request, second.intent, "succeeded");
  await expect(note).toHaveAttribute("data-refund", "refunded", { timeout: 20_000 });

  // Settings, Activity: who rejected each, and each refund as Dan made it.
  await page.goto("/shop/settings/activity");
  const what = page.getByTestId("activity-what").filter({ visible: true });
  await expect(what.filter({ hasText: `Rejected order ${number}` })).toHaveCount(1);
  await expect(what.filter({ hasText: `Refunded to the card ${number} · £7.80` })).toHaveCount(1);
  await expect(what.filter({ hasText: `Refund waiting at Stripe ${heldNumber} · £7.80` })).toHaveCount(1);
  await expect(what.filter({ hasText: `Refunded to the card ${heldNumber} · £7.80` })).toHaveCount(1);
  await expect(page.locator('[data-testid="activity-entry"][data-action="card_refunded"]').filter({ visible: true }).first().getByTestId("activity-who")).toHaveText("Dan");
});

test("once a ticket has left New it has no Reject: it is cancelled from its page", async ({ page, request }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(120_000);
  const shop = await makeCloudShop(request, "reject-moved");
  const name = `Taken ${Date.now().toString(36)}`;
  await paidCardOrder(request, shop, name);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await signInOwner(page, shop);
  const docket = page.locator("section[data-column] article").filter({ visible: true }).filter({ hasText: name });
  await expect(docket.getByTestId("docket-reject")).toBeVisible({ timeout: 20_000 });
  await docket.getByRole("button", { name: "Accept" }).click();
  await expect(docket.getByRole("button", { name: /Ready/ })).toBeVisible();
  await expect(docket.getByTestId("docket-reject")).toHaveCount(0);
});
