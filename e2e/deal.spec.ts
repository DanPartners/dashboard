import { expect, test } from "@playwright/test";
import { checkoutToPay, cloudShopOn, cloudShopSkip, makeCloudShop, orderingSite, signInOwner, standInStripe, stripeAsked, TERMS_VERSION } from "./cloud-shop";
import { openSettings } from "./settings";

/**
 * Dan's deal and terms, end to end, on a shop of its own in a local Dan
 * cloud (e2e/cloud-shop.ts): its Stripe account connected and ready through
 * the stand-in, Dan's terms accepted while joining, and Dan's deal not
 * accepted yet. Never the real Stripe.
 */
test("card payments wait for the owner to accept Dan's deal; then customers can pay by card", async ({ page, browser, request }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(150_000);
  const shop = await makeCloudShop(request, "deal", { acceptDeal: false });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);
  await openSettings(page, "account");

  // Stripe is ready, but cards wait for the deal.
  await expect(page.getByTestId("payments-waiting-terms")).toBeVisible({ timeout: 15_000 });
  // The deal from Stripe (DAN-41): the launch offer, then 0.5% + 10p, capped at £1.
  await expect(page.getByTestId("deal-words")).toHaveText(
    /^Launch offer: your first 100 orders paid online each month are free of any Dan fee, until \d{1,2} \w+ \d{4}\. Otherwise, Dan's fee is 0\.5% \+ 10p on each order paid online, at most £1\.00\.$/,
  );
  await expect(page.getByTestId("deal-offer-usage")).toHaveText(/^\d+ of 100 free orders used this month \(until \d{1,2} \w+ \d{4}\)$/);
  // The owner accepted the terms while joining: the box asks for the deal alone, and says which terms go with it (DAN-288).
  await expect(page.getByTestId("deal-accept")).toContainText("Accept this deal for your shop. Customers can pay by card once you do.");
  await expect(page.getByTestId("deal-accept").locator("label").filter({ has: page.getByTestId("deal-agree") })).toHaveText(
    new RegExp(`^I agree to this deal for the shop\\. Dan's terms for shops, version ${TERMS_VERSION}, accepted on \\d{1,2} \\w+ \\d{4}, apply to it\\.$`),
  );
  await expect(page.getByTestId("deal-accept").getByTestId("terms-text")).toHaveCount(0);
  // The terms themselves are there to read below.
  await page.getByTestId("dan-terms").getByText("Read the terms").click();
  await expect(page.getByTestId("dan-terms").getByTestId("terms-text")).toContainText("You are the seller and the merchant of record");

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

test("an owner who has not accepted the terms in force reads them with the deal", async ({ page, request }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  const shop = await makeCloudShop(request, "dealterms", { acceptDeal: false });
  // As the cloud answers when the terms have changed since the owner accepted them.
  await page.route("**/graphql", async (route) => {
    if (!(route.request().postData() ?? "").includes("danTerms")) return route.continue();
    const answer = await route.fetch();
    const body = await answer.json();
    body.data.danTerms.accepted.termsVersion = "an-older-one";
    return route.fulfill({ response: answer, json: body });
  });
  await signInOwner(page, shop);
  await openSettings(page, "account");
  const box = page.getByTestId("deal-accept");
  await expect(box).toContainText("Read Dan's terms and accept them for your shop. Customers can pay by card once you do.", { timeout: 15_000 });
  await expect(box.getByTestId("terms-text")).toContainText("You are the seller and the merchant of record");
  await expect(box).toContainText("I have read these terms and agree to them, and to the deal above, for the shop.");
});
