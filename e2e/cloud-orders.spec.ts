import { expect, test, type Page } from "@playwright/test";
import { cloud, cloudGraphql, cloudShopOn, cloudShopSkip, customerSite, makeCloudShop, signInOwner, type CloudShop } from "./cloud-shop";

/**
 * The dashboard against a real Dan cloud, not the demo: the owner's own
 * shop (e2e/cloud-shop.ts), its sales and menu, and orders from customers
 * arriving live. It changes that shop's data (orders, a price, the way of
 * service), and the shop is made for this file alone.
 */
test.skip(!cloudShopOn, cloudShopSkip);
// One shop, in order: the sales at the end count the orders before them.
test.describe.configure({ mode: "serial" });

let shop: CloudShop;
test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext();
  shop = await makeCloudShop(request, "orders");
  await request.dispose();
});

/** A customer's order through the shop's customer API, to pay at the shop. */
async function placeOrder(page: Page, customerName: string, phone: string, extra: Record<string, unknown> = {}) {
  const placed = await page.request.post(`${cloud}/graphql?shop=${shop.address}`, {
    headers: { origin: customerSite },
    data: {
      query: "mutation($i: PlaceOrderInput!) { placeOrder(input: $i) { order { number } } }",
      variables: { i: { customerName, phone, lines: [{ number: 81, qty: 1 }], payWith: "at_shop", allergensConfirmed: true, ...extra } },
    },
  });
  // A refusal from the customer API (a closed shop, a limit) shows here, plainly.
  expect((await placed.json()) as { errors?: unknown }).not.toHaveProperty("errors");
}

test("the owner edits an item", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);
  await expect(page.getByTestId("signed-in-as")).toContainText("Owner");

  await page.getByRole("link", { name: /^Menu/ }).click();
  await page.getByRole("button", { name: /Rice/ }).first().click();
  await page.getByRole("button", { name: /Boiled rice/ }).first().click();
  // The item's own price box: the menu import's CSV hint also says "price" (DAN-144).
  await page.getByRole("textbox", { name: /^Price/ }).fill("3.20");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Boiled rice/ }).first()).toContainText("£3.20");
});

test("an online order reaches an open tablet live, with no refresh, numbered at once", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);
  // Let the live channel open.
  await page.waitForTimeout(1000);

  const customer = `Live ${Date.now()}`;
  await placeOrder(page, customer, "07700 900555");
  // No reload, no waiting for a timer: the cloud pushes it.
  const docket = page.locator("article", { hasText: customer });
  await expect(docket).toBeVisible({ timeout: 10_000 });
  await expect(docket.getByTestId("docket-payment")).toContainText("To pay at the shop");
  // The cloud numbers an order as it is placed (DAN-94).
  await expect(docket.getByTestId("docket-number")).toHaveText(/^#\d+$/);
});

test("an order from a table's link shows its table and is marked served", async ({ page, request }) => {
  // One way of service (DAN-89): this shop changes to table service for this test.
  await cloudGraphql(request, "mutation($s: OrderingSettingsInput!) { updateOrderingSettings(settings: $s) { __typename } }", {
    s: {
      till: true, table: true, collection: false, delivery: false, uberDirect: false, payInPerson: true, stripe: true, bankTransfer: false,
      payments: { table: { inPerson: true, card: true, bankTransfer: false }, collection: { inPerson: true, card: true, bankTransfer: false }, delivery: { inPerson: false, card: true, bankTransfer: false } },
    },
  }, shop.token);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);
  await page.waitForTimeout(1000);

  // A phone orders at a table only once it has joined it with the table's code (DAN-130).
  await cloudGraphql(request, "mutation($p: FloorPlanInput!) { saveFloorPlan(plan: $p) { tables { id } } }", {
    p: { areas: [], tables: [{ id: "t7777777777777777", name: "7", areaId: null }] },
  }, shop.token);
  const codes = await cloudGraphql<{ tableCodes: { code: string }[] }>(request, "{ tableCodes { code } }", {}, shop.token);
  const joined = await page.request.post(`${cloud}/graphql?shop=${shop.address}`, {
    headers: { origin: customerSite },
    data: { query: "mutation($c: String) { joinTable(code: $c) { token } }", variables: { c: codes.tableCodes[0].code } },
  });
  const { data } = (await joined.json()) as { data: { joinTable: { token: string } } };

  const customer = `Table ${Date.now()}`;
  await placeOrder(page, customer, "07700 900777", { tableToken: data.joinTable.token });
  const docket = page.locator("article", { hasText: customer });
  await expect(docket).toBeVisible({ timeout: 10_000 });
  await expect(docket.getByTestId("docket-table")).toHaveText("Eat in · Table 7");
  // A table pays at the counter first (DAN-118): no Accept until it is marked Paid.
  await expect(docket.getByRole("button", { name: "Accept", exact: true })).toHaveCount(0);
  await docket.getByTestId("docket-paid").click();
  await expect(page.locator("[data-split='paid'] article", { hasText: customer })).toBeVisible();
  await docket.getByRole("button", { name: "Accept", exact: true }).click();
  // A person's pause: taps in the moment after a change count as a double tap.
  await page.waitForTimeout(1500);
  await docket.getByRole("button", { name: "Ready", exact: true }).click();
  await page.waitForTimeout(1500);
  await docket.getByRole("button", { name: "Served", exact: true }).click();
  await expect(page.locator("section[data-column='completed'] article", { hasText: customer })).toBeVisible();
});

test("the day's sales count the orders taken", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);
  await page.getByRole("link", { name: /^Sales/ }).click();
  // The two orders above, one egg fried rice each.
  await expect(page.locator("dt", { hasText: "Takings" }).locator("xpath=following-sibling::dd")).toHaveText("£7.80");
});
