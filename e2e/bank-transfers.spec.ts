import { expect, test, type Page } from "@playwright/test";
import { boxOf, changeAnswers, cloudGraphql, cloudShopOn, cloudShopSkip, customerOrder, customerTransfer, makeCloudShop, openAsOwner, takesTransfers, type CloudShop } from "./cloud-shop";

/**
 * Bank transfers that wait for the money, and the late ones (DAN-272), on a
 * shop of the spec's own in a local Dan cloud (e2e/cloud-shop.ts). A real
 * transfer lapses after 30 minutes: where a test needs one that has, the
 * cloud's answer is passed on with its state changed, and the rest is real.
 */
test.skip(!cloudShopOn, cloudShopSkip);

const TWO = "t2222222222222222";
const card = (page: Page) => page.getByTestId("awaiting-transfers");
const waiting = (page: Page, reference: string) => page.getByTestId("awaiting-transfer").filter({ hasText: reference });
const late = (page: Page, reference: string) => page.getByTestId("late-transfer").filter({ hasText: reference });
const beside = (page: Page) => page.getByTestId("side-menu").getByRole("link", { name: /^Orders/ });
const played = (page: Page) => page.evaluate(() => ((window as unknown as { __danSounds?: { key: string }[] }).__danSounds ?? []).map((entry) => entry.key));

async function transferShop(page: Page, label: string): Promise<CloudShop> {
  const shop = await makeCloudShop(page.request, label);
  await takesTransfers(page.request, shop);
  await cloudGraphql(page.request, "mutation($p: FloorPlanInput!) { saveFloorPlan(plan: $p) { tables { id } } }", { p: { areas: [], tables: [{ id: TWO, name: "2", areaId: null }] } }, shop.token);
  return shop;
}

/** From now on the page is told that the time of every transfer that waits has run out. `sentAt`: when they were sent. */
const timeRanOut = (page: Page, sentAt?: string) =>
  changeAnswers(
    page,
    (text) => {
      const body = JSON.parse(text) as { data: { awaitingPayments: { state: string; createdAt: string }[] } };
      for (const entry of body.data.awaitingPayments) {
        if (entry.state === "awaiting") entry.state = "expired";
        if (sentAt) entry.createdAt = sentAt;
      }
      return JSON.stringify(body);
    },
    "awaitingPayments",
  );

test("one that starts to wait is told on any page: the banner, the number beside Orders, and one sound", async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await transferShop(page, "waits");
  await customerOrder(page.request, shop.address, { name: "At the counter" });
  await openAsOwner(page, shop);
  // The order in New is counted (DAN-267).
  await expect(beside(page).getByTestId("nav-count")).toContainText("1");
  // Read out for what it counts: orders in New, and transfers that wait.
  await expect(beside(page).getByTestId("nav-count").locator(".sr-only")).toHaveText("New orders and bank transfers to check: 1");
  // A tap lets the browser play the sound; then the owner goes to Menu.
  await page.getByRole("heading", { name: "Orders" }).click();
  await expect(page.getByTestId("sounds-mute").filter({ visible: true })).toHaveAttribute("data-unlocked", "true");
  await page.getByTestId("side-menu").getByRole("link", { name: /^Menu/ }).click();
  await expect(page).toHaveURL(/\/shop\/menu$/);

  const reference = await customerTransfer(page.request, shop, { lines: [{ number: 42, qty: 1 }] });
  await expect(page.getByTestId("order-toast")).toHaveText(new RegExp(`^Bank transfer waiting: ${reference}, £8\\.10\\. Check the bank before \\d\\d:\\d\\d\\.$`), { timeout: 5_000 });
  await expect(beside(page).getByTestId("nav-count")).toContainText("2");
  await expect.poll(() => played(page)).toHaveLength(1);
  expect((await played(page))[0]).toMatch(/^transfer\|/);

  // The usual few seconds, once: not again at the next looks, nor after a reload.
  await expect(page.getByTestId("order-toast")).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(11_000);
  await expect(page.getByTestId("order-toast")).toHaveCount(0);
  expect(await played(page)).toHaveLength(1);
  await page.reload();
  await expect(beside(page).getByTestId("nav-count")).toContainText("2", { timeout: 20_000 });
  await expect(page.getByTestId("order-toast")).toHaveCount(0);

  // The banner leads to Orders, where it waits. Paid is one new order, not two things.
  await beside(page).click();
  await waiting(page, reference).getByRole("button", { name: "Paid", exact: true }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator("section[data-column='new'] article[data-order-id]").filter({ visible: true })).toHaveCount(2);
  await expect(beside(page).getByTestId("nav-count")).toContainText("2");
});

test("Not received asks once, and Paid still takes it; the reference stays with the order", async ({ page }) => {
  test.setTimeout(150_000);
  const shop = await transferShop(page, "ended");
  const reference = await customerTransfer(page.request, shop, { name: "Carol", tableId: TWO });
  await openAsOwner(page, shop);
  const row = waiting(page, reference);
  await row.getByRole("button", { name: "Not received", exact: true }).click();
  await expect(row.getByTestId("awaiting-end").locator("p")).toHaveText(`End ${reference}, £3.90? The customer is told the money did not arrive.`);
  await row.getByRole("button", { name: "Keep waiting", exact: true }).click();
  await expect(row.getByRole("button", { name: "Paid", exact: true })).toBeVisible();

  // The second tap of a double tap does not answer the question it opened.
  await page.waitForTimeout(1_000);
  await row.getByRole("button", { name: "Not received", exact: true }).click();
  await row.getByTestId("awaiting-end-yes").click();
  await expect(row).toBeVisible();
  await page.waitForTimeout(1_000);
  await row.getByRole("button", { name: "Mark not received", exact: true }).click();

  // It stays on the card, under those whose time ran out, and says that somebody here ended it.
  await expect(row).toHaveCount(0);
  await expect(page.getByTestId("late-transfers").getByRole("heading")).toHaveText("Time ran out. Did the money come late?");
  const ended = late(page, reference);
  await expect(ended).toContainText("Marked not received");
  await expect(ended.getByTestId("late-when")).toHaveText(/^Eat in · Table 2 · sent \d\d:\d\d$/);
  await expect(ended.getByRole("button")).toHaveText(["Paid"]);
  // It waits for nobody: not counted beside Orders.
  await expect(beside(page).getByTestId("nav-count")).toHaveCount(0);
  await page.reload();
  await expect(ended).toBeVisible({ timeout: 20_000 });

  // The money came after all: one order, with its reference on its own page.
  await ended.getByRole("button", { name: "Paid", exact: true }).click();
  await expect(card(page)).toHaveCount(0);
  const ticket = page.locator("section[data-column='new'] article[data-order-id]").filter({ visible: true });
  await expect(ticket).toHaveCount(1);
  const id = (await ticket.getAttribute("data-order-id"))!;
  await page.goto(`/shop/orders/${id}`);
  await expect(page.getByTestId("order-bank-reference")).toHaveText(`Paid by bank transfer, reference ${reference}.`, { timeout: 20_000 });

  // Turned down: what to send back, and which payment it was, before and after.
  const back = `Paid by bank transfer, reference ${reference}. Return this to the customer yourself: £3.90.`;
  await page.getByTestId("order-open-cancel").click();
  await expect(page.getByTestId("cancel-plan")).toContainText(back);
  await page.getByTestId("cancel-start").click();
  await page.getByTestId("cancel-confirm").click();
  await expect(page.getByTestId("refund-note")).toHaveText(back);

  // The activity log names the reference and the sum, both times.
  await page.goto("/shop/settings/activity");
  await expect(page.locator('[data-testid="activity-entry"][data-action="bank_transfer_paid"]')).toContainText(`${reference}, £3.90`, { timeout: 20_000 });
  await expect(page.getByTestId("activity-entry").filter({ hasText: "Turned down a bank transfer" })).toContainText(`${reference}, £3.90`);
  // And the account customers pay into, by how its number ends (DAN-294).
  await expect(page.locator('[data-testid="activity-entry"][data-action="bank_changed"]').getByTestId("activity-what")).toHaveText("Changed the bank details for transfers · added the account ending 5678");
});

test("one whose time ran out can still be marked Paid, whatever the switch says; the words in Chinese", async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await transferShop(page, "late");
  const reference = await customerTransfer(page.request, shop, { tableId: TWO });
  // The switch is for new orders: one that waits keeps its place.
  await takesTransfers(page.request, shop, false);
  await openAsOwner(page, shop);
  await expect(waiting(page, reference)).toBeVisible({ timeout: 20_000 });

  await timeRanOut(page, "2026-12-01T19:25:00.000Z");
  const lapsed = late(page, reference);
  await expect(lapsed).toBeVisible({ timeout: 20_000 });
  await expect(waiting(page, reference)).toHaveCount(0);
  await expect(lapsed).not.toContainText("Marked not received");
  await expect(lapsed.getByTestId("late-when")).toHaveText("Eat in · Table 2 · sent 1 Dec 19:25");
  await expect(lapsed.getByRole("button")).toHaveText(["Paid"]);

  await page.evaluate(() => {
    const kept = JSON.parse(localStorage.getItem("dan.v1")!) as object;
    localStorage.setItem("dan.v1", JSON.stringify({ ...kept, locale: "zh-Hant" }));
  });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.reload();
    // On a phone a late one is a line that opens (text 65).
    await page.getByTestId("late-fold").click({ timeout: 20_000 });
    await expect(page.getByTestId("late-transfers").getByRole("heading")).toHaveText("已過時限。款項是否遲了到賬？", { timeout: 20_000 });
    await expect(lapsed.getByTestId("late-when")).toHaveText("堂食 · 枱號 2 · 12月1日 19:25 落單");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect((await boxOf(lapsed.getByRole("button"))).height).toBeGreaterThanOrEqual(44);
  }
  await lapsed.getByRole("button", { name: "已付款", exact: true }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator("article[data-order-id]").filter({ visible: true })).toHaveCount(1);
});

test("Paid pressed on two tablets makes one order", async ({ page, context }) => {
  test.setTimeout(120_000);
  const shop = await transferShop(page, "twice");
  const reference = await customerTransfer(page.request, shop);
  await openAsOwner(page, shop);
  const other = await context.newPage();
  await other.goto("/shop/orders");
  await expect(waiting(other, reference)).toBeVisible({ timeout: 20_000 });
  // The other tablet has not heard yet that it is paid: its button is still there to press.
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await other.route("**/graphql", async (route) => {
    if ((route.request().postDataJSON() as { query?: string } | null)?.query?.includes("awaitingPayments")) await held;
    await route.fallback();
  });
  await waiting(page, reference).getByRole("button", { name: "Paid", exact: true }).click();
  await expect(waiting(page, reference)).toHaveCount(0);
  const second = other.waitForResponse(async (response) => (response.request().postData() ?? "").includes("markBankTransferPaid"));
  await waiting(other, reference).getByRole("button", { name: "Paid", exact: true }).click();
  // The cloud takes it as the same press: the owner is told of no fault.
  expect((await (await second).json()) as object).not.toHaveProperty("errors");
  answer();
  for (const tablet of [page, other]) {
    await expect(waiting(tablet, reference)).toHaveCount(0);
    await expect(card(tablet)).toHaveCount(0);
    await expect(tablet.locator("section[data-column='new'] article[data-order-id]").filter({ visible: true })).toHaveCount(1);
  }
  const { orders } = await cloudGraphql<{ orders: { id: string }[] }>(page.request, "{ orders { id } }", {}, shop.token);
  expect(orders).toHaveLength(1);
});

test("the floor plan shows a table whose transfer waits, and Close table says so", async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await transferShop(page, "floorbank");
  const reference = await customerTransfer(page.request, shop, { tableId: TWO });
  await openAsOwner(page, shop);
  await page.goto("/shop/floor");
  const table = page.locator('[data-testid="floor-table"][data-table="2"]').filter({ visible: true });
  await expect(table.getByTestId("floor-table-bank-transfer")).toHaveText("Awaiting bank transfer", { timeout: 20_000 });
  await table.click();
  await page.getByTestId("floor-close-table").click();
  await expect(page.getByTestId("floor-close-transfer")).toHaveText("A bank transfer of £3.90 is still waiting at this table.");
  await page.getByTestId("floor-close-confirm").getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByTestId("floor-details").click();
  const now = page.getByTestId("floor-menu-now");
  await expect(now).not.toContainText("No orders yet.");
  const line = now.getByTestId("floor-menu-bank-transfer");
  await expect(line).toHaveText(`Awaiting bank transfer · £3.90 · ${reference}`);
  await line.click();
  await expect(page).toHaveURL(/\/shop\/orders$/);

  // Paid: the table has an order like any other, and no transfer.
  await waiting(page, reference).getByRole("button", { name: "Paid", exact: true }).click();
  await expect(card(page)).toHaveCount(0);
  await page.getByTestId("side-menu").getByRole("link", { name: /^Floor plan/ }).click();
  await expect(table.getByTestId("floor-table-total")).toHaveText("£3.90", { timeout: 20_000 });
  await expect(table.getByTestId("floor-table-bank-transfer")).toHaveCount(0);
});
