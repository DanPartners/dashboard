import { expect, test, type Locator, type Page } from "@playwright/test";
import { cloudGraphql, cloudShopOn, cloudShopSkip, counterOrder, customerOrder, customerTransfer, makeCloudShop, moveTo, openAsOwner, takesTransfers } from "./cloud-shop";
import { unreadable } from "./words";

/**
 * The orders board on a busy night (DAN-211, text 65), on shops of the
 * spec's own in a local Dan cloud: who has waited longest is on top, a note
 * stands out, and waiting transfers leave a phone room for the orders. What
 * the card does when the cloud cannot be asked is in closed-overlay.spec.ts.
 */
test.skip(!cloudShopOn, cloudShopSkip);
test.describe.configure({ timeout: 150_000 });

const numbers = (page: Page, column: string) =>
  page
    .locator(`section[data-column='${column}'] article`)
    .filter({ visible: true })
    .evaluateAll((all) => all.map((one) => Number(one.querySelector('[data-testid="docket-number"]')!.textContent!.replace(/\D/g, ""))));

async function inChinese(page: Page, size?: number) {
  await page.evaluate((size) => {
    const kept = JSON.parse(localStorage.getItem("dan.v1")!) as object;
    localStorage.setItem("dan.v1", JSON.stringify({ ...kept, locale: "zh-Hant", ...(size ? { readingSize: size } : {}) }));
  }, size);
  await page.reload();
}

/** Upright, heavier than the dishes' own weight, and as black as the ink. */
async function standsOut(note: Locator) {
  await expect(note).toHaveCSS("font-style", "normal");
  const [weight, colour, ink] = await note.evaluate((element) => {
    const probe = document.body.appendChild(Object.assign(document.createElement("i"), { className: "text-ink" }));
    const ink = getComputedStyle(probe).color;
    probe.remove();
    return [Number(getComputedStyle(element).fontWeight), getComputedStyle(element).color, ink];
  });
  expect(weight).toBeGreaterThanOrEqual(600);
  expect(colour).toBe(ink);
}

test("Preparing and Ready have the oldest order on top, one carried back takes its place by its age, and New keeps the newest on top", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "oldest");
  const first = await counterOrder(page.request, shop);
  const second = await counterOrder(page.request, shop);
  const third = await counterOrder(page.request, shop);
  const online = [await customerOrder(page.request, shop.address, { name: "Ann" }), await customerOrder(page.request, shop.address, { name: "Bea" })];
  await openAsOwner(page, shop);
  await expect.poll(() => numbers(page, "preparing"), { timeout: 20_000 }).toEqual([first.number, second.number, third.number]);
  await expect.poll(() => numbers(page, "new")).toEqual([...online].reverse());

  await moveTo(page.request, shop, second.id, "ready");
  await moveTo(page.request, shop, first.id, "ready");
  await expect.poll(() => numbers(page, "ready")).toEqual([first.number, second.number]);
  await moveTo(page.request, shop, first.id, "preparing");
  await expect.poll(() => numbers(page, "preparing")).toEqual([first.number, third.number]);
});

test("a note stands out on a ticket still to pay as on a paid one, with its word before it, and 200 letters of it fit the smallest phone at the largest size", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "note");
  const long = `SEVERE NUT AND SHELLFISH ALLERGY, please use a clean wok. ${"Ring the bell twice at the side door. ".repeat(6)}`.slice(0, 200).trim();
  const chinese = "對花生嚴重過敏，請用乾淨的鑊煮。".repeat(13).slice(0, 200);
  await customerOrder(page.request, shop.address, { name: "Ann", notes: long });
  await customerOrder(page.request, shop.address, { name: "Bea", notes: chinese });
  await openAsOwner(page, shop);
  const note = (name: string) => page.locator("article").filter({ visible: true }).filter({ hasText: name }).getByTestId("docket-note");
  await expect(note("Ann")).toHaveText(`Note: ${long}`, { timeout: 20_000 });
  await standsOut(note("Ann"));
  // Paid, it is the same.
  const { orders } = await cloudGraphql<{ orders: { id: string; customerName: string }[] }>(page.request, "{ orders { id customerName } }", {}, shop.token);
  await cloudGraphql(page.request, "mutation($id: ID!) { markOrderPaid(id: $id) { id } }", { id: orders.find((order) => order.customerName === "Ann")!.id }, shop.token);
  await expect(page.locator("article").filter({ visible: true }).filter({ hasText: "Ann" })).toHaveAttribute("data-to-pay", "false");
  await standsOut(note("Ann"));

  await page.setViewportSize({ width: 320, height: 568 });
  await inChinese(page, 3);
  await expect(note("Bea")).toHaveText(`備註：${chinese}`, { timeout: 20_000 });
  expect(await unreadable(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("on a phone, transfers that wait are one line that opens at a tap, late ones another; on a tablet the card stays open", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "foldaway");
  await takesTransfers(page.request, shop);
  await customerOrder(page.request, shop.address, { name: "Ann" });
  const references = [];
  for (const [name, qty] of [["Mr Chan", 1], ["Carol", 2], ["Dev", 3]] as const) references.push(await customerTransfer(page.request, shop, { name, lines: [{ number: 81, qty }] }));
  // Dev's time has run out: a real one takes half an hour.
  await page.route("**/graphql", async (route) => {
    if (!(route.request().postDataJSON() as { query?: string } | null)?.query?.includes("awaitingPayments")) return route.fallback();
    const answer = await route.fetch();
    const body = (await answer.json()) as { data: { awaitingPayments: { state: string; customerName: string }[] } };
    for (const entry of body.data.awaitingPayments) if (entry.customerName === "Dev") entry.state = "expired";
    await route.fulfill({ response: answer, json: body });
  });
  const rows = page.getByTestId("awaiting-transfer");
  const fold = page.getByTestId("awaiting-fold");
  const lateFold = page.getByTestId("late-fold");

  // A tablet, as today.
  await page.setViewportSize({ width: 1180, height: 820 });
  await openAsOwner(page, shop);
  await expect(rows).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByTestId("late-transfer")).toHaveCount(1);
  await expect(fold).toHaveCount(0);

  // A phone: the lines, the tabs and the first order are on the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(fold).toHaveText("2 bank transfers to check · £11.70");
  await expect(lateFold).toHaveText("1 late bank transfer · £11.70");
  await expect(rows).toHaveCount(0);
  await expect(page.getByTestId("late-transfer")).toHaveCount(0);
  await expect(page.locator("article").filter({ visible: true }).filter({ hasText: "Ann" }).getByTestId("docket-number")).toBeInViewport();

  await inChinese(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(fold).toHaveText("2 筆銀行轉賬待核對 · £11.70", { timeout: 20_000 });
  await expect(lateFold).toHaveText("1 筆逾時銀行轉賬 · £11.70");
  for (const line of [fold, lateFold]) {
    await expect(line).toHaveAttribute("aria-expanded", "false");
    expect((await line.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await expect(rows).toHaveCount(2);
  await expect(page.getByTestId("late-transfer")).toHaveCount(0);
  const carol = rows.filter({ hasText: references[1] });
  // The dishes in the screen's language, and the buttons under the words.
  await expect(carol).toContainText("2× 蛋炒飯");
  await expect(carol).not.toContainText("Egg fried rice");
  const words = (await carol.getByTestId("awaiting-words").boundingBox())!;
  const paid = carol.getByRole("button", { name: "已付款", exact: true });
  const button = (await paid.boundingBox())!;
  expect(button.y).toBeGreaterThanOrEqual(words.y + words.height);
  expect(button.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await lateFold.click();
  await expect(page.getByTestId("late-transfer")).toContainText("3× 蛋炒飯");

  // One left is short enough: it is simply there.
  await paid.click();
  await expect(rows).toHaveCount(1);
  await expect(fold).toHaveCount(0);
});

test("a question about one transfer stays open on a phone when another starts to wait", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "asking");
  await takesTransfers(page.request, shop);
  const reference = await customerTransfer(page.request, shop, { name: "Carol" });
  await page.setViewportSize({ width: 390, height: 844 });
  await openAsOwner(page, shop);
  const row = page.getByTestId("awaiting-transfer").filter({ hasText: reference });
  await row.getByTestId("awaiting-reject").click();
  await expect(row.getByTestId("awaiting-end")).toBeVisible();
  await customerTransfer(page.request, shop, { name: "Dev" });
  await expect(page.getByTestId("awaiting-fold")).toHaveText("2 bank transfers to check · £7.80", { timeout: 20_000 });
  await expect(row.getByTestId("awaiting-end")).toBeVisible();
  await row.getByTestId("awaiting-end-keep").click();
  await expect(row.getByTestId("awaiting-reject")).toBeVisible();
});
