import { expect, test } from "@playwright/test";
import { checkoutToPay, cloudShopOn, cloudShopSkip, makeCloudShop, orderingSite, signInOwner, standInStripe, stripeAsked, TERMS_VERSION } from "./cloud-shop";
import { openSettings } from "./settings";

/**
 * Dan's deal and terms, end to end, on a shop of its own in a local Dan
 * cloud (e2e/cloud-shop.ts): its Stripe account connected and ready through
 * the stand-in, and Dan's deal not accepted yet. Never the real Stripe.
 */
test("card payments wait for the owner to accept Dan's terms and deal; then customers can pay by card", async ({ page, browser, request }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(150_000);
  const shop = await makeCloudShop(request, "deal", { acceptDeal: false });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);
  await openSettings(page, "account");

  // Stripe is ready, but cards wait for the terms.
  await expect(page.getByTestId("payments-waiting-terms")).toBeVisible({ timeout: 15_000 });
  // The deal from Stripe (DAN-41): the launch offer, then 0.5% + 10p, capped at £1.
  await expect(page.getByTestId("deal-words")).toHaveText(
    /^Launch offer: your first 100 orders paid online each month are free of any Dan fee, until \d{1,2} \w+ \d{4}\. Otherwise, Dan's fee is 0\.5% \+ 10p on each order paid online, at most £1\.00\.$/,
  );
  await expect(page.getByTestId("deal-offer-usage")).toHaveText(/^\d+ of 100 free orders used this month \(until \d{1,2} \w+ \d{4}\)$/);
  await expect(page.getByTestId("deal-accept").getByTestId("terms-text")).toContainText("You are the seller and the merchant of record");

  // The ordering site offers no card yet.
  const customer = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await standInStripe(customer);
  await customer.goto(orderingSite(shop));
  await customer.getByRole("button", { name: /^Add: 81/ }).click();
  await customer.goto(`${orderingSite(shop)}/checkout`);
  // Paying at the shop is the only way.
  await customer.getByTestId("checkout-next").click();
  await expect(customer.getByTestId("checkout-method").getByRole("button")).toHaveCount(1);
  await expect(customer.getByTestId("pay-card")).toHaveCount(0);
  await checkoutToPay(customer, "Kai");
  await expect(customer.getByTestId("checkout-step")).toHaveAttribute("data-pay", "at_shop");
  await expect(customer.getByTestId("stripe-methods")).toHaveCount(0);

  // Accepting needs a name and the tick.
  await page.getByTestId("deal-accept-button").click();
  await expect(page.getByTestId("deal-accept")).toContainText("Type your name and tick the box");
  await page.getByLabel("Your full name").fill("Mei Chan");
  await page.getByTestId("deal-agree").check();
  await page.getByTestId("deal-accept-button").click();
  await expect(page.getByTestId("payments-waiting-terms")).toHaveCount(0);
  await expect(page.getByTestId("deal-accepted")).toContainText(`Mei Chan (${shop.email})`);
  await expect(page.getByTestId("deal-accepted")).toContainText(`Terms version ${TERMS_VERSION}`);
  await expect(page.getByTestId("deal-accept")).toHaveCount(0);
  // Dan charges nothing else: there is no shop server to buy (DAN-94).
  await expect(page.getByTestId("nothing-else")).toHaveText("Dan charges nothing else today.");

  // Integrations says Stripe is connected; its page says cards are on and Stripe pays the shop's bank.
  await openSettings(page, "integrations");
  await expect(page.locator('[data-integration="stripe"]').filter({ visible: true })).toHaveAttribute("data-state", "connected");
  await page.locator('[data-integration="stripe"]').filter({ visible: true }).click();
  await expect(page.getByTestId("payments-on")).toBeVisible();
  await expect(page.getByTestId("stripe-cards")).toHaveText("On");
  await expect(page.getByTestId("stripe-payouts")).toHaveText("On");
  await expect(page.getByTestId("stripe-dashboard")).toHaveAttribute("href", "https://dashboard.stripe.com/");

  // Customers can pay by card now, on the shop's own account, with no Dan fee in the free orders.
  await expect(async () => {
    await customer.goto(`${orderingSite(shop)}/checkout`);
    await checkoutToPay(customer, "Kai", "card");
  }).toPass({ timeout: 30_000 });
  await customer.getByTestId("send-order").click();
  // Only this shop's account: other specs make payments on the same stand-in at the same time.
  await expect(async () => {
    const mine = (await stripeAsked()).intents.filter((intent) => intent.account === shop.account);
    expect(mine.at(-1)).toMatchObject({ fee: null });
  }).toPass({ timeout: 15_000 });
});
