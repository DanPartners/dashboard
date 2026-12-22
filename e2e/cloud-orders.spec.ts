import { expect, test, type Page } from "@playwright/test";
import { cloud, cloudGraphql, cloudShopOn, cloudShopSkip, counterOrder, customerSite, makeCloudShop, signInOwner, type CloudShop } from "./cloud-shop";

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

test("with no takings yet this hour, nothing stands over the hour in the Sales chart (DAN-190)", async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  // The day's only order is cancelled: the day has its chart, and every hour of it is empty.
  const { id } = await counterOrder(request, shop, { pay: "later" });
  await cloudGraphql(request, "mutation($id: ID!) { cancelOrder(id: $id) { id } }", { id }, shop.token);
  await signInOwner(page, shop);
  await page.getByRole("link", { name: /^Sales/ }).click();
  const now = page.getByTestId("sales-chart").locator("li[data-current]");
  await expect(now).toBeVisible();
  // The figure goes over the hour's bar once there is one. A stray red dot stood there before.
  await expect(now.locator(":scope > span").first()).toHaveText("");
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
  await expect(docket.getByTestId("docket-payment")).toHaveText("To pay");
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
  await expect(page.locator("section[data-column='new'] article[data-to-pay='false']", { hasText: customer })).toBeVisible();
  await docket.getByRole("button", { name: "Accept", exact: true }).click();
  // A person's pause: taps in the moment after a change count as a double tap.
  await page.waitForTimeout(1500);
  await docket.getByRole("button", { name: "Ready", exact: true }).click();
  await page.waitForTimeout(1500);
  await docket.getByRole("button", { name: "Served", exact: true }).click();
  await expect(page.locator("section[data-column='completed'] article", { hasText: customer })).toBeVisible();
});

test("the day's sales count the orders taken", async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);
  await page.getByRole("link", { name: /^Sales/ }).click();
  // The two orders above, one egg fried rice each.
  await expect(page.locator("dt", { hasText: "Takings" }).locator("xpath=following-sibling::dd")).toHaveText("£7.80");

  // The chart reads out one hour's takings: this hour's, until another is picked with a pointer or the arrow keys (DAN-191).
  const hours = page.getByTestId("sales-chart-scrub");
  const readOut = page.getByTestId("sales-chart-read");
  const current = page.locator("[data-testid='sales-chart'] li[data-current='true']");
  await expect(current).toHaveAttribute("data-read", "true");
  await expect(hours).toHaveAttribute("aria-valuetext", /^\d{2}:00: £\d+\.\d{2}$/);
  const thisHour = (await hours.getAttribute("aria-valuetext"))!;
  const at = Number(await hours.getAttribute("aria-valuenow"));
  await expect(readOut).toContainText(thisHour.slice(0, 5));
  // An hour still to come cannot be picked.
  await hours.focus();
  await page.keyboard.press("ArrowRight");
  await expect(hours).toHaveAttribute("aria-valuetext", thisHour);
  // Just after midnight there is no hour before to pick.
  if (at > 0) {
    await page.keyboard.press("ArrowLeft");
    await expect(hours).toHaveAttribute("aria-valuenow", String(at - 1));
    await expect(readOut).toContainText(`${String(Number(thisHour.slice(0, 2)) - 1).padStart(2, "0")}:00`);
    await expect(current).not.toHaveAttribute("data-read", "true");
    // The mouse picks the bar it is over, and gives the figure back to this hour when it leaves.
    await hours.hover({ position: { x: 6, y: 80 } });
    await expect(hours).toHaveAttribute("aria-valuenow", "0");
    await page.getByRole("heading", { name: /^Sales/ }).filter({ visible: true }).hover();
    await expect(hours).toHaveAttribute("aria-valuetext", thisHour);
  }

  // The page takes the whole of the content's width (RK, 20 Dec 2026, DAN-174: it stopped at 48rem before),
  // as a main column and a rail (RK, 21 Dec 2026, DAN-185): the figures, the chart, the rings and the order
  // split are the main column; the rail starts at Best sellers, with the two Dan Pro cards under it.
  type Box = { x: number; y: number; width: number; height: number };
  const box = async (testId: string, nth = 0): Promise<Box> => (await page.getByTestId(testId).filter({ visible: true }).nth(nth).boundingBox())!;
  const rightOf = (b: Box) => b.x + b.width;
  const bottomOf = (b: Box) => b.y + b.height;
  const content = (await page.getByRole("main").boundingBox())!;
  // The page's own edges: the frame pads the content by 2rem from a tablet up.
  const edge = content.x + content.width - 32;
  const main = await box("sales-main");
  const rail = await box("sales-rail");
  expect(Math.abs(main.x - (content.x + 32))).toBeLessThanOrEqual(2);
  expect(rail.x).toBeGreaterThanOrEqual(rightOf(main));
  expect(Math.abs(rail.y - main.y)).toBeLessThanOrEqual(1);
  expect(edge - rightOf(rail)).toBeLessThanOrEqual(2);
  expect(main.width).toBeGreaterThan(rail.width);
  // The main column, top to bottom, each part as wide as the column.
  const inMain = ["sales-figures", "sales-chart", "sales-status", "sales-payment", "sales-split"];
  for (const id of inMain) await expect(page.getByTestId("sales-main").getByTestId(id)).toBeVisible();
  for (const whole of ["sales-figures", "sales-chart", "sales-split"]) expect(rightOf(main) - rightOf(await box(whole))).toBeLessThanOrEqual(2);
  for (let at = 1; at < inMain.length; at += 1) expect((await box(inMain[at])).y).toBeGreaterThanOrEqual(bottomOf(await box(inMain[at - 1])));
  // The rail: Best sellers at its top, then the two Dan Pro cards, one under the other.
  const railOf = page.getByTestId("sales-rail");
  await expect(railOf.getByTestId("sales-top")).toBeVisible();
  await expect(railOf.getByTestId("pro-feature")).toHaveCount(2);
  await expect(page.getByTestId("sales-main").getByTestId("sales-top")).toHaveCount(0);
  const best = await box("sales-top");
  expect(Math.abs(best.y - rail.y)).toBeLessThanOrEqual(1);
  expect((await box("pro-feature", 0)).y).toBeGreaterThanOrEqual(bottomOf(best));
  expect((await box("pro-feature", 1)).y).toBeGreaterThanOrEqual(bottomOf(await box("pro-feature", 0)));
  for (const card of [best, await box("pro-feature", 0), await box("pro-feature", 1)]) {
    expect(card.x).toBeGreaterThanOrEqual(rail.x - 1);
    expect(rightOf(card)).toBeLessThanOrEqual(rightOf(rail) + 1);
  }
  // On a small laptop with a busy day's figures (a big order at the counter, counted live), the page has
  // less than 56rem beside the side menu: the rail goes under the main column, and nothing runs off the
  // right edge (a ring's key did before).
  await counterOrder(request, shop, { lines: [{ number: 81, qty: 40 }] });
  await expect(page.locator("dt", { hasText: "Takings" }).locator("xpath=following-sibling::dd")).toHaveText("£163.80");
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(page.getByTestId("side-menu")).toBeVisible();
  await expect.poll(async () => (await box("sales-rail")).y).toBeGreaterThanOrEqual(bottomOf(await box("sales-main")));
  expect(Math.abs((await box("sales-rail")).x - (await box("sales-main")).x)).toBeLessThanOrEqual(1);
  expect((await box("sales-payment")).y).toBeGreaterThan((await box("sales-status")).y);
  expect(rightOf(await box("sales-payment-legend"))).toBeLessThanOrEqual(1024 - 32);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1024);
  // On a phone, one column in the same order, and nothing wider than the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("phone-menu-button")).toBeVisible();
  const down = ["sales-figures", "sales-chart", "sales-status", "sales-payment", "sales-split", "sales-top"];
  for (let at = 1; at < down.length; at += 1) {
    const [first, second] = [await box(down[at - 1]), await box(down[at])];
    expect(second.y).toBeGreaterThanOrEqual(bottomOf(first));
    expect(Math.abs(second.x - first.x)).toBeLessThanOrEqual(1);
  }
  expect((await box("pro-feature", 0)).y).toBeGreaterThanOrEqual(bottomOf(await box("sales-top")));
  expect((await box("pro-feature", 1)).y).toBeGreaterThanOrEqual(bottomOf(await box("pro-feature", 0)));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
