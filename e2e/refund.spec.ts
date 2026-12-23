import { expect, test } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, fakeStripe, makeCloudShop, paidCardOrder, signInOwner, stripeAsked } from "./cloud-shop";

/**
 * The owner cancels an order paid by card, and the card is refunded: end to
 * end through a real Dan cloud, on a shop of its own (e2e/cloud-shop.ts),
 * with the stand-in Stripe in e2e/stand-ins/fake-stripe.mjs. Never the real
 * Stripe. The stand-in takes no card: the test sends the cloud Stripe's own
 * "payment succeeded" notice, signed with the webhook secret the cloud was
 * given.
 */
/** How the stand-in answers this shop's refunds: other specs' shops are not affected. */
const refundsFail = (account: string, fail: boolean) => fetch(`${fakeStripe}/__refunds/${fail ? "fail" : "ok"}?account=${account}`, { method: "POST" });

test("the owner cancels a card order: the cloud refunds the card through Stripe, once; a refund Stripe cannot make is shown", async ({ page, request }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(180_000);
  const shop = await makeCloudShop(request, "refund");
  const stamp = Date.now().toString(36);
  const name = `Refund ${stamp}`;
  const paid = await paidCardOrder(request, shop, name);
  expect(paid.totalPence).toBe(780);

  // The paid order reaches the shop's board through the cloud.
  await page.setViewportSize({ width: 1280, height: 1000 });
  await signInOwner(page, shop);
  const onBoard = (who: string) => page.locator("section[data-column] article").filter({ visible: true }).filter({ hasText: who });
  await expect(onBoard(name)).toBeVisible({ timeout: 20_000 });
  await expect(onBoard(name).getByTestId("docket-payment")).toHaveText("Paid");
  await onBoard(name).getByTestId("docket-number").click();

  // The order's page shows one section at a time (DAN-77).
  const screen = page.getByTestId("order-screen").filter({ visible: true });
  const open = async (section: "cancel" | "record") => {
    await screen.getByTestId(`order-open-${section}`).click();
    await expect(screen).toHaveAttribute("data-section", section);
  };
  const toOrder = async () => {
    await screen.getByTestId("order-back").click();
    await expect(screen).toHaveAttribute("data-section", "order");
  };

  // What will be refunded is said first; the second tap names it.
  await open("cancel");
  const cancel = screen.getByTestId("order-cancel");
  await expect(cancel.getByTestId("cancel-plan")).toContainText("£7.80 will be refunded to the customer's card, in full.");
  await cancel.getByTestId("cancel-start").click();
  await expect(cancel.getByTestId("cancel-confirm")).toHaveText(/and refund £7\.80$/);
  expect((await stripeAsked()).refunds.filter((refund) => refund.paymentIntent === paid.intent)).toHaveLength(0);
  await cancel.getByTestId("cancel-confirm").click();
  await expect(screen.getByTestId("order-cancelled-note")).toBeVisible();

  // The cloud sees the cancel, refunds the payment through Stripe, and this tablet is told with no reload.
  const note = screen.getByTestId("refund-note");
  await expect(note).toBeVisible();
  await expect(note).toHaveAttribute("data-refund", "refunded", { timeout: 60_000 });
  await expect(note).toHaveText("£7.80 refunded to the card.");
  await open("record");
  await expect(screen.getByTestId("order-record").getByTestId("record-entry").first()).toContainText("Card refund asked for: £7.80");
  await toOrder();
  // Once, in full, on the shop's own Stripe account. Dan took no fee on it (the launch offer), so none is asked back:
  // Stripe would refuse the whole refund (DAN-207).
  await page.waitForTimeout(12_000);
  const refunds = (await stripeAsked()).refunds.filter((refund) => refund.paymentIntent === paid.intent);
  expect(refunds).toHaveLength(1);
  expect(refunds[0]).toMatchObject({ status: "succeeded", amount: 780, feeRefunded: false, account: shop.account });

  // A refund Stripe cannot make: the order says so, and so does the Orders page.
  await refundsFail(shop.account, true);
  const second = `Refund fails ${stamp}`;
  await paidCardOrder(request, shop, second);
  await screen.getByRole("link", { name: "Back to orders" }).click();
  await expect(onBoard(second)).toBeVisible({ timeout: 20_000 });
  const number = (await onBoard(second).getByTestId("docket-number").textContent())!.trim();
  await onBoard(second).getByTestId("docket-number").click();
  await expect(screen.getByRole("heading", { name: `Order ${number}` })).toBeVisible();
  await open("cancel");
  await cancel.getByTestId("cancel-start").click();
  await cancel.getByTestId("cancel-confirm").click();
  await expect(note).toHaveAttribute("data-refund", "failed", { timeout: 60_000 });
  await expect(note).toHaveText("The card refund failed. Refund this in Stripe: £7.80.");
  await screen.getByRole("link", { name: "Back to orders" }).click();
  await expect(page.getByTestId("refund-failed").filter({ visible: true })).toContainText(number);
});
