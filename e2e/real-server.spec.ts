import { expect, test, type Page } from "@playwright/test";

/**
 * Runs the dashboard against a real Dan shop server, not the demo.
 *
 * Opt in by pointing it at a server set up with the Golden Dragon menu
 * (`dan-server init --demo`) whose DAN_ALLOWED_ORIGINS includes
 * http://localhost:3000:
 *
 *   DAN_E2E_SERVER_URL=http://127.0.0.1:2283 DAN_E2E_OWNER_EMAIL=… \
 *   DAN_E2E_OWNER_PASSWORD=… npx playwright test real-server
 *
 * It changes data on that server (an order, a price), so never point it at a
 * shop in service. Only the owner signs in: there are no staff PINs (DAN-94).
 */
const server = process.env.DAN_E2E_SERVER_URL;
const ownerEmail = process.env.DAN_E2E_OWNER_EMAIL ?? "";
const ownerPassword = process.env.DAN_E2E_OWNER_PASSWORD ?? "";
/** The shop's public API and the customer site's address, for placing an online order. */
const publicApi = process.env.DAN_E2E_PUBLIC_URL;
/** The shop the customer's calls name on the cloud's one address (DAN-45). */
const shopName = process.env.DAN_E2E_SHOP ?? "goldendragon";
const customerSite = process.env.DAN_E2E_CUSTOMER_ORIGIN ?? "http://localhost:3001";

test.skip(!server, "Set DAN_E2E_SERVER_URL to run against a real shop server.");

async function connect(page: Page) {
  await page.goto("/connect");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
  await page.getByLabel("Shop server").fill(server!);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Golden Dragon" })).toBeVisible();
}

test("the owner sees sales and edits a dish", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await connect(page);
  await page.getByLabel("Email").fill(ownerEmail);
  await page.getByLabel("Password").fill(ownerPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await expect(page.getByTestId("signed-in-as")).toContainText("Owner");

  await page.getByRole("link", { name: /^Sales/ }).click();
  await expect(page.getByText("Takings")).toBeVisible();

  await page.getByRole("link", { name: /^Menu/ }).click();
  await expect(page.getByTestId("menu-counter-note")).toHaveCount(0);
  await page.getByRole("button", { name: /Rice/ }).first().click();
  await page.getByRole("button", { name: /Boiled rice/ }).first().click();
  const price = page.getByLabel("Price");
  await price.fill("3.20");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Boiled rice/ }).first()).toContainText("£3.20");
});

test("an online order reaches an open tablet live, with no refresh", async ({ page }) => {
  test.skip(!publicApi, "Set DAN_E2E_PUBLIC_URL to the shop's public API to run this.");
  await page.setViewportSize({ width: 1280, height: 900 });
  await connect(page);
  await page.getByLabel("Email").fill(ownerEmail);
  await page.getByLabel("Password").fill(ownerPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  // Let the live channel open.
  await page.waitForTimeout(1000);

  const customer = `Live ${Date.now()}`;
  const placed = await page.request.post(`${publicApi}/graphql?shop=${shopName}`, {
    headers: { origin: customerSite },
    data: {
      query: "mutation($i: PlaceOrderInput!) { placeOrder(input: $i) { order { number } } }",
      variables: { i: { customerName: customer, phone: "07700 900555", lines: [{ number: 81, qty: 1 }], payWith: "at_shop", allergensConfirmed: true } },
    },
  });
  // The customer API limits orders from one address: a rerun too soon is refused here, plainly.
  expect((await placed.json()) as { errors?: unknown }).not.toHaveProperty("errors");

  // No reload, no waiting for a timer: it is pushed.
  const docket = page.locator("article", { hasText: customer });
  // Through the cloud, then the shop server's sync: a few seconds.
  await expect(docket).toBeVisible({ timeout: 10_000 });
  await expect(docket.getByTestId("docket-payment")).toContainText("To pay at the shop");
  // The cloud leaves the number to the shop server, which gives it on arrival.
  await expect(docket.getByTestId("docket-number")).toHaveText(/^#\d+$/);
});

test("an order from a table's link shows its table and is marked served", async ({ page }) => {
  test.skip(!publicApi, "Set DAN_E2E_PUBLIC_URL to the shop's public API to run this.");
  await page.setViewportSize({ width: 1280, height: 900 });
  await connect(page);
  await page.getByLabel("Email").fill(ownerEmail);
  await page.getByLabel("Password").fill(ownerPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await page.waitForTimeout(1000);

  const customer = `Table ${Date.now()}`;
  await page.request.post(`${publicApi}/graphql?shop=${shopName}`, {
    headers: { origin: customerSite },
    data: {
      query: "mutation($i: PlaceOrderInput!) { placeOrder(input: $i) { order { number } } }",
      variables: { i: { customerName: customer, phone: "07700 900777", lines: [{ number: 81, qty: 1 }], payWith: "at_shop", allergensConfirmed: true, table: "7" } },
    },
  });

  const docket = page.locator("article", { hasText: customer });
  // Through the cloud, then the shop server's sync: a few seconds.
  await expect(docket).toBeVisible({ timeout: 10_000 });
  await expect(docket.getByTestId("docket-table")).toHaveText("Eat in · Table 7");
  await docket.getByRole("button", { name: "Accept", exact: true }).click();
  // A person's pause: taps in the moment after a change count as a double tap.
  // (The quiet moment starts again when the change has landed, and that takes a real server a moment.)
  await page.waitForTimeout(1500);
  await docket.getByRole("button", { name: "Ready", exact: true }).click();
  await expect(docket.getByRole("button", { name: "Served", exact: true })).toBeVisible();
});
