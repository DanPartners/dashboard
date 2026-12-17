import { expect, test, type APIRequestContext } from "@playwright/test";
import { boardOrders, caller, cardPaid, cloud, cloudShopOn, cloudShopSkip, customerSite, makeCloudShop, signInOwner, type CloudShop } from "./cloud-shop";

/**
 * The customer's name and phone, added after the order went (RK, 17 Dec 2026,
 * DAN-165). An order that could go without them (paid as it is placed, or
 * brought to a table) goes to the kitchen first; the customer adds them on
 * the order's page, and the shop's screens show them at once, by the
 * customer. A printed ticket is not printed again. End to end through a real
 * Dan cloud, on a shop of its own, with the stand-in Stripe.
 */
test.skip(!cloudShopOn, cloudShopSkip);

/** The ordering site's own calls on the shop's customer API. */
async function asCustomer<T>(request: APIRequestContext, shop: CloudShop, query: string, variables: Record<string, unknown>, from = caller()) {
  const answer = await request.post(`${cloud}/graphql?shop=${shop.address}`, { headers: { origin: customerSite, "do-connecting-ip": from }, data: { query, variables } });
  const body = (await answer.json()) as { data?: T; errors?: { message: string }[] };
  expect(body.errors, JSON.stringify(body.errors)).toBeUndefined();
  return body.data!;
}

test("a card order sent without a name or phone: the customer adds them after, and the open ticket, its history and Activity say so (DAN-165)", async ({ page, request }) => {
  const shop = await makeCloudShop(request, "details-after");
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);
  // Let the live channel open.
  await page.waitForTimeout(1000);

  // Paid by card as it is placed, with no name or phone: it reaches the board once Stripe says it is paid.
  const placed = await asCustomer<{ placeOrder: { token: string; order: { totalPence: number; clientSecret: string } } }>(
    request,
    shop,
    "mutation($i: PlaceOrderInput!) { placeOrder(input: $i) { token order { totalPence clientSecret } } }",
    { i: { customerName: "", phone: "", notes: "No onions", lines: [{ number: 81, qty: 1 }], payWith: "card", allergensConfirmed: true } },
  );
  const { token, order } = placed.placeOrder;
  await cardPaid(request, order.clientSecret.split("_secret")[0], order.totalPence);
  await expect.poll(async () => (await boardOrders(request, shop)).length, { timeout: 15_000 }).toBe(1);
  const [onBoard] = await boardOrders(request, shop);
  expect(onBoard.customerName).toBe("");
  const ticket = page.locator(`section[data-column] article[data-order-id="${onBoard.id}"]`).filter({ visible: true });
  await expect(ticket).toBeVisible({ timeout: 20_000 });
  await expect(ticket).not.toContainText("Sam Lee");

  // The customer adds them on the order's page: the open ticket shows them, with no reload.
  const set = "mutation($t: String!, $n: String!, $p: String!) { setMyDetails(token: $t, customerName: $n, phone: $p) { customerName phone detailsOpen } }";
  const given = await asCustomer<{ setMyDetails: { customerName: string; detailsOpen: boolean } }>(request, shop, set, { t: token, n: "Sam Lee", p: "07700 900123" });
  expect(given.setMyDetails).toMatchObject({ customerName: "Sam Lee", detailsOpen: true });
  await expect(ticket).toContainText("Sam Lee", { timeout: 10_000 });
  await page.screenshot({ path: test.info().outputPath("board-details-given.png") });

  // The order's history: a change by the customer, in the page's words.
  await page.goto(`/shop/orders/${onBoard.id}`);
  const screen = page.getByTestId("order-screen").filter({ visible: true });
  await expect(screen).toContainText("07700 900123");
  await screen.getByTestId("order-open-record").click();
  const entry = screen.getByTestId("order-record").getByTestId("record-entry").first();
  await expect(entry).toHaveAttribute("data-kind", "edit");
  await expect(entry.getByTestId("record-by")).toHaveText("Online customer");
  await expect(entry).toContainText("Name: (empty) → Sam Lee");
  await screen.getByTestId("order-record").screenshot({ path: test.info().outputPath("history-by-customer.png") });

  // Settings, Activity: by the online customer, on this order.
  await page.goto("/shop/settings/activity");
  const line = page.getByTestId("activity-entry").filter({ visible: true }).filter({ hasText: "Gave their name and phone" }).first();
  await expect(line).toContainText("Online customer");
});
