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
  // The two orders above, one egg fried rice each. A shop in its first week has nothing to compare with, and says so (DAN-224).
  const figures = page.getByTestId("sales-figures");
  await expect(figures.getByTestId("sales-takings")).toHaveText("£7.80");
  await expect(figures).toContainText("Your first week of orders: nothing to compare with yet.");
  await expect(figures.getByTestId("sales-busiest")).toHaveText(/^Busiest hour\d{2}:00(1 order|2 orders) · £\d+\.\d{2}$/);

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
  // as a main column and a rail (RK, 21 Dec 2026, DAN-185): the figures and then the detail down the main
  // column, and Best sellers alone in the rail. What Dan has not built is not on the page (DAN-224).
  await expect(page.getByTestId("pro-feature")).toHaveCount(0);
  type Box = { x: number; y: number; width: number; height: number };
  const box = async (testId: string, nth = 0): Promise<Box> => (await page.getByTestId(testId).filter({ visible: true }).nth(nth).boundingBox())!;
  const rightOf = (b: Box) => b.x + b.width;
  const bottomOf = (b: Box) => b.y + b.height;
  const content = (await page.getByRole("main").boundingBox())!;
  // The page's own edges: the frame pads the content by 2rem from a tablet up.
  const edge = content.x + content.width - 32;
  const lead = await box("sales-lead");
  const main = await box("sales-main");
  const rail = await box("sales-rail");
  expect(Math.abs(lead.x - (content.x + 32))).toBeLessThanOrEqual(2);
  expect(Math.abs(main.x - lead.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(main.width - lead.width)).toBeLessThanOrEqual(1);
  expect(rail.x).toBeGreaterThanOrEqual(rightOf(main));
  expect(Math.abs(rail.y - lead.y)).toBeLessThanOrEqual(1);
  expect(edge - rightOf(rail)).toBeLessThanOrEqual(2);
  expect(main.width).toBeGreaterThan(rail.width);
  // The detail comes straight after the figures, however tall the rail beside them is.
  expect(Math.abs(main.y - bottomOf(lead) - 16)).toBeLessThanOrEqual(1);
  // The main column, top to bottom, each part as wide as the column.
  const inMain = ["sales-chart", "sales-payment", "sales-status", "sales-split"];
  for (const id of inMain) await expect(page.getByTestId("sales-main").getByTestId(id)).toBeVisible();
  for (const whole of ["sales-figures", "sales-chart", "sales-split"]) expect(rightOf(main) - rightOf(await box(whole))).toBeLessThanOrEqual(2);
  for (let at = 1; at < inMain.length; at += 1) expect((await box(inMain[at])).y).toBeGreaterThanOrEqual(bottomOf(await box(inMain[at - 1])));
  // The takings go across the column, over the orders, the average bill and the busiest hour in a row.
  const takings = (await figures.locator(":scope > div").first().boundingBox())!;
  const busiest = await box("sales-busiest");
  expect(rightOf(main) - rightOf(takings)).toBeLessThanOrEqual(2);
  expect(busiest.y).toBeGreaterThanOrEqual(bottomOf(takings));
  expect(rightOf(main) - rightOf(busiest)).toBeLessThanOrEqual(2);
  // The rail is Best sellers.
  await expect(page.getByTestId("sales-rail").getByTestId("sales-top")).toBeVisible();
  const best = await box("sales-top");
  expect(Math.abs(best.y - rail.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(best.width - rail.width)).toBeLessThanOrEqual(1);
  // On a small laptop with a busy day's figures (a big order at the counter, counted live), the page has
  // less than 56rem beside the side menu: one column, with Best sellers between the figures and the detail
  // (DAN-224), and nothing runs off the right edge (a ring's key did before).
  await counterOrder(request, shop, { lines: [{ number: 81, qty: 40 }] });
  await expect(figures.getByTestId("sales-takings")).toHaveText("£163.80");
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(page.getByTestId("side-menu")).toBeVisible();
  await expect.poll(async () => (await box("sales-rail")).y).toBeGreaterThanOrEqual(bottomOf(await box("sales-lead")));
  expect((await box("sales-main")).y).toBeGreaterThanOrEqual(bottomOf(await box("sales-rail")));
  expect(Math.abs((await box("sales-rail")).x - (await box("sales-main")).x)).toBeLessThanOrEqual(1);
  expect((await box("sales-status")).y).toBeGreaterThan((await box("sales-payment")).y);
  expect(rightOf(await box("sales-payment-legend"))).toBeLessThanOrEqual(1024 - 32);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1024);
  // On a phone, one column in the same order, and nothing wider than the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("phone-menu-button")).toBeVisible();
  const down = ["sales-figures", "sales-top", "sales-chart", "sales-payment", "sales-status", "sales-split"];
  for (let at = 1; at < down.length; at += 1) {
    const [first, second] = [await box(down[at - 1]), await box(down[at])];
    expect(second.y).toBeGreaterThanOrEqual(bottomOf(first));
    expect(Math.abs(second.x - first.x)).toBeLessThanOrEqual(1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("the first line says whether the takings are up or down on last week by this time (DAN-224)", async ({ page, request }) => {
  // The shop above is new and has no last week, so what last week took is given here. The cloud's own tests check how it is worked out.
  type Then = { orderCount: number; totalPence: number } | null;
  let then: { today: Then; week: Then } | null = { today: { orderCount: 3, totalPence: 10_000 }, week: { orderCount: 30, totalPence: 100_000 } };
  await page.route("**/graphql", async (route) => {
    const query = (route.request().postDataJSON() as { query?: string } | null)?.query ?? "";
    if (!query.startsWith("query LastWeek")) return route.fallback();
    if (!then) return route.fulfill({ status: 503, json: {} });
    await route.fulfill({ json: { data: { today: { lastWeek: then.today }, week: { lastWeek: then.week } } } });
  });
  const today = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "long" }).format(new Date());
  await page.setViewportSize({ width: 390, height: 844 });
  await signInOwner(page, shop);
  await page.goto("/shop/sales");
  const figures = page.getByTestId("sales-figures");
  // £163.80 so far today, from the test above.
  await expect(figures).toContainText(`Up £63.80 on last ${today}`);
  await expect(figures).toContainText(`£100.00 by this time last ${today}`);
  // An order as the page is open moves the answer with the takings.
  await counterOrder(request, shop, {});
  await expect(figures.getByTestId("sales-takings")).toHaveText("£167.70");
  await expect(figures).toContainText(`Up £67.70 on last ${today}`);
  // This week has its own answer, ready at once.
  await page.getByRole("button", { name: "This week" }).click();
  await expect(figures).toContainText("Down £832.30 on last week");
  await expect(figures).toContainText("£1,000.00 by this time last week");
  await expect(figures.getByTestId("sales-busiest")).toContainText(/(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{2}:00/);
  // Last week had no order by this time: said so, never as a rise from nothing.
  then = { today: { orderCount: 0, totalPence: 0 }, week: null };
  await page.reload();
  await expect(figures).toContainText(`No orders by this time last ${today}.`);
  await expect(figures).not.toContainText(/Up £|Down £/);
  await page.getByRole("button", { name: "This week" }).click();
  await expect(figures).toContainText("Your first week of orders: nothing to compare with yet.");
  // Not known: the takings alone, with no words about last week.
  then = null;
  await page.reload();
  await expect(figures.getByTestId("sales-takings")).toHaveText("£167.70");
  await expect(figures).not.toContainText(/last (week|\w+day)|first week/);
});

test("before the day's first order, the page says so, and what last week had by now (DAN-224)", async ({ page, playwright }) => {
  const own = await playwright.request.newContext();
  const quiet = await makeCloudShop(own, "quiet");
  await own.dispose();
  let then: { orderCount: number; totalPence: number } | null = null;
  await page.route("**/graphql", async (route) => {
    const query = (route.request().postDataJSON() as { query?: string } | null)?.query ?? "";
    if (!query.startsWith("query LastWeek")) return route.fallback();
    await route.fulfill({ json: { data: { today: { lastWeek: then }, week: { lastWeek: then } } } });
  });
  const today = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "long" }).format(new Date());
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, quiet);
  await page.goto("/shop/sales");
  const figures = page.getByTestId("sales-figures");
  await expect(figures.getByTestId("sales-takings")).toHaveText("£0.00");
  await expect(figures).toContainText("No orders yet today.");
  await expect(figures).not.toContainText(/last|first week/);
  // Nothing sold: no other figure, no chart and no empty rail.
  for (const id of ["sales-busiest", "sales-rail", "sales-main"]) await expect(page.getByTestId(id)).toHaveCount(0);
  then = { orderCount: 2, totalPence: 4410 };
  await page.reload();
  await expect(figures).toContainText(`£44.10 by this time last ${today}`);
  await expect(figures).not.toContainText("Down");
  await page.getByRole("button", { name: "This week" }).click();
  await expect(figures).toContainText("No orders yet this week.");
  await expect(figures).toContainText("£44.10 by this time last week");
});
