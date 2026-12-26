import { expect, test, type Page } from "@playwright/test";
import { boardOrders, changeItem, cloudCommand, cloudGraphql, cloudShopOn, cloudShopSkip, counterOrder, makeCloudShop, openAsOwner, setLeft, setMeal, strength } from "./cloud-shop";

/**
 * A dish is short (DAN-261), on a shop of its own in a local Dan cloud: the
 * shop reads which dish and how many are left, and a set meal that cannot be
 * made does not look on sale in Create order or on the Menu page. It is back
 * by itself when the dish is.
 */
test.skip(!cloudShopOn, cloudShopSkip);

const tile = (page: Page, number: number) => page.locator(`[data-testid="menu-picker-dish"][data-number="${number}"]`).filter({ visible: true });
const said = (page: Page) => page.getByTestId("create-error").filter({ visible: true });
const row = (page: Page, name: string) => page.getByTestId("menu-row").filter({ visible: true }).filter({ hasText: name });

/** Create order with nothing on it: what was made here and not sent is kept on the device (DAN-211, text 25), and is not wanted again. */
async function emptyTill(page: Page) {
  await page.goto("/shop/orders");
  await page.evaluate(() => localStorage.removeItem("dan.kept-slips.v1"));
  await page.goto("/shop/orders/new");
}

/** The dashboard in Traditional Chinese, on the page it is on. */
async function inChinese(page: Page) {
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("dan.v1")!);
    localStorage.setItem("dan.v1", JSON.stringify({ ...saved, locale: "zh-Hant" }));
  });
  await page.reload();
}

/**
 * The news that the menu changed does not reach this page: what sells out meanwhile it hears only when it sends the order, as a
 * tablet does that was a moment too late.
 */
async function deafToTheMenu(page: Page) {
  await page.routeWebSocket(/\/graphql\/ws/, (socket) => {
    const cloud = socket.connectToServer();
    socket.onMessage((message) => cloud.send(message));
    cloud.onMessage((message) => {
      if (!/"kind":\s*"menu"/i.test(String(message))) socket.send(message);
    });
  });
}

test("Create order says which dish is short and how many are left, in the owner's language", async ({ page, request }) => {
  test.setTimeout(240_000);
  const shop = await makeCloudShop(request, "short");
  await setMeal(request, shop);
  // A running cloud hears of the new plan within a minute.
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  await expect(async () => setLeft(request, shop, 81, null)).toPass({ timeout: 90_000, intervals: [5_000] });
  await deafToTheMenu(page);
  await page.setViewportSize({ width: 1180, height: 820 });
  await openAsOwner(page, shop);

  for (const words of [
    {
      few: "Only 2 left of 81 Egg fried rice. Take one off to go on.",
      set: "100 Set meal for one cannot be made now: 42 Crispy chilli beef is sold out. Take it off to go on.",
      off: "100 Set meal for one cannot be made now. Take it off to go on.",
    },
    { few: "81 蛋炒飯只剩 2 份，請減少數量再試。", set: "100 一人套餐暫時未能供應：42 乾炒脆牛已售罄。請移除後再試。", off: "100 一人套餐暫時未能供應，請移除後再試。" },
  ]) {
    // Three on the slip, then two are left.
    await setLeft(request, shop, 81, null);
    await emptyTill(page);
    for (let n = 0; n < 3; n++) await tile(page, 81).click();
    await setLeft(request, shop, 81, 2);
    await page.getByTestId("pay-later").filter({ visible: true }).click();
    await expect(said(page)).toHaveText(words.few);
    // One off, and it goes through.
    await page.locator('[data-testid="slip-line"][data-number="81"]').getByRole("button", { name: "−" }).click();
    await page.getByTestId("pay-later").filter({ visible: true }).click();
    await expect(page.getByTestId("order-sent").filter({ visible: true })).toBeVisible();

    // A set, and its beef sells out. Those two were the last rice: it is put back first.
    await setLeft(request, shop, 81, null);
    await changeItem(request, shop, 81, { soldOut: false });
    await emptyTill(page);
    await tile(page, 100).click();
    await changeItem(request, shop, 42, { soldOut: true });
    await page.getByTestId("pay-later").filter({ visible: true }).click();
    await expect(said(page)).toHaveText(words.set);

    // Or is taken off the menu.
    await changeItem(request, shop, 42, { soldOut: false });
    await emptyTill(page);
    await tile(page, 100).click();
    await changeItem(request, shop, 42, { draft: true });
    await page.getByTestId("pay-later").filter({ visible: true }).click();
    await expect(said(page)).toHaveText(words.off);
    await changeItem(request, shop, 42, { draft: false });
    await inChinese(page);
  }
  // Nothing refused was sent.
  expect(await boardOrders(request, shop)).toHaveLength(2);
});

test("an order that is changed says it too when the cloud refuses more than is left", async ({ page, request }) => {
  test.setTimeout(180_000);
  const shop = await makeCloudShop(request, "short-edit");
  // A running cloud hears of the new plan within a minute.
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  await expect(async () => setLeft(request, shop, 81, 10)).toPass({ timeout: 90_000, intervals: [5_000] });
  const order = await counterOrder(request, shop, { name: "Ann", pay: "later" });
  await deafToTheMenu(page);
  await page.setViewportSize({ width: 1180, height: 820 });
  await openAsOwner(page, shop);
  await page.goto(`/shop/orders/${order.id}`);
  await page.getByTestId("order-open-items").filter({ visible: true }).click();
  // Three more on the order, then two are left.
  const rice = page.locator('[data-testid="edit-line"][data-number="81"]').filter({ visible: true });
  for (let n = 0; n < 3; n++) await rice.getByRole("button", { name: "+" }).click();
  await expect(rice.getByTestId("edit-qty")).toHaveText("4");
  await setLeft(request, shop, 81, 2);
  await page.getByRole("button", { name: "Save changes" }).filter({ visible: true }).click();
  await expect(page.getByTestId("edit-status").filter({ visible: true })).toHaveText("Only 2 left of 81 Egg fried rice. Take one off to go on.");
  await rice.getByRole("button", { name: "−" }).click();
  await page.getByRole("button", { name: "Save changes" }).filter({ visible: true }).click();
  await expect.poll(async () => (await cloudGraphql<{ orders: { lines: { qty: number }[] }[] }>(request, "{ orders { lines { qty } } }", {}, shop.token)).orders[0].lines[0].qty).toBe(3);
});

test("a set that cannot be made is sold out in Create order and on an order's page, and on sale again by itself", async ({ page, request }) => {
  test.setTimeout(180_000);
  const shop = await makeCloudShop(request, "short-set");
  await setMeal(request, shop);
  const order = await counterOrder(request, shop, { name: "Ann", pay: "later" });
  await page.setViewportSize({ width: 1180, height: 820 });
  await openAsOwner(page, shop);
  await page.goto("/shop/orders/new");
  await expect(tile(page, 100)).toContainText("£12.50");
  await tile(page, 100).click();
  await expect(page.getByTestId("slip-total").filter({ visible: true })).toHaveText("£12.50");

  await changeItem(request, shop, 42, { soldOut: true });
  await expect(tile(page, 100)).toContainText("Sold out", { timeout: 15_000 });
  await expect(tile(page, 100)).toBeDisabled();
  // The one on the slip says what is wrong with it before it is sent.
  await expect(page.locator('[data-testid="slip-line"][data-number="100"]').getByRole("alert")).toHaveText(
    "100 Set meal for one cannot be made now: 42 Crispy chilli beef is sold out. Take it off to go on.",
  );
  await changeItem(request, shop, 42, { soldOut: false, draft: true });
  await expect(page.locator('[data-testid="slip-line"][data-number="100"]').getByRole("alert")).toHaveText("100 Set meal for one cannot be made now. Take it off to go on.", { timeout: 15_000 });
  await expect(tile(page, 100)).toBeDisabled();

  // The dish is back: so is the set, and the slip has its price again.
  await changeItem(request, shop, 42, { draft: false });
  await expect(tile(page, 100)).toBeEnabled({ timeout: 15_000 });
  await expect(tile(page, 100)).toContainText("£12.50");
  await expect(page.getByTestId("slip-total").filter({ visible: true })).toHaveText("£12.50");

  // On a phone's list, in Chinese.
  await changeItem(request, shop, 42, { soldOut: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await inChinese(page);
  await expect(tile(page, 100)).toContainText("售罄", { timeout: 20_000 });
  await expect(tile(page, 100)).toBeDisabled();

  // Adding to an order that is there already.
  await page.goto(`/shop/orders/${order.id}`);
  await page.getByTestId("order-open-items").filter({ visible: true }).click();
  await page.getByTestId("edit-add-search").filter({ visible: true }).fill("100");
  const add = page.locator('[data-testid="edit-add-dish"][data-number="100"]').filter({ visible: true });
  await expect(add).toContainText("售罄");
  await expect(add).toBeDisabled();
});

test("the Menu page shows the set as sold out and why, and says what Unpublish does to it", async ({ page, request }) => {
  test.setTimeout(180_000);
  const shop = await makeCloudShop(request, "short-menu");
  await setMeal(request, shop);
  await page.setViewportSize({ width: 1180, height: 820 });
  await openAsOwner(page, shop);
  await page.goto("/shop/menu");
  const set = row(page, "Set meal for one");
  const beef = page.getByTestId("menu-section").getByRole("listitem").filter({ hasText: "Crispy chilli beef" });
  await expect(set.getByTestId("menu-row-open")).not.toContainText("Sold out");

  await changeItem(request, shop, 42, { soldOut: true });
  await expect(set.getByTestId("menu-row-open")).toContainText("Sold out", { timeout: 15_000 });
  await expect(set.getByTestId("set-short")).toHaveText("42 Crispy chilli beef · Sold out");
  // The set's own switch stays as the owner left it.
  await expect(set.getByRole("switch")).toHaveAttribute("aria-checked", "true");
  // Its name is faded. Its buttons work, so they are not, nor is what it waits for.
  expect(await strength(set.getByText("Set meal for one"))).toBeLessThan(1);
  expect(await strength(set.getByRole("switch"))).toBe(1);
  expect(await strength(set.getByTestId("publish-toggle"))).toBe(1);
  expect(await strength(set.getByTestId("set-short"))).toBe(1);
  await changeItem(request, shop, 42, { soldOut: false });
  await expect(set.getByTestId("set-short")).toHaveCount(0, { timeout: 15_000 });
  await expect(set.getByTestId("menu-row-open")).not.toContainText("Sold out");

  await page.getByRole("button", { name: "Unpublish 42 Crispy chilli beef" }).click();
  const line = beef.getByTestId("draft-in-set");
  await expect(line).toHaveText("100 Set meal for one uses this dish. It cannot be ordered until you publish the dish again.");
  await expect(set.getByTestId("set-short")).toHaveText("42 Crispy chilli beef · Draft");
  // Sold out as well, it is said as plainly.
  await changeItem(request, shop, 42, { soldOut: true });
  await expect(page.getByRole("switch", { name: "42 Crispy chilli beef" })).toHaveAttribute("aria-checked", "false", { timeout: 15_000 });
  // The line fades in as it comes: it is read once it stands.
  await expect.poll(() => strength(line)).toBe(1);
  await changeItem(request, shop, 42, { soldOut: false });
  await expect(page.getByRole("switch", { name: "42 Crispy chilli beef" })).toHaveAttribute("aria-checked", "true", { timeout: 15_000 });
  await inChinese(page);
  await expect(page.getByTestId("draft-in-set")).toHaveText("100 一人套餐包含此項目。重新發布此項目之前，客人不能點這個套餐。", { timeout: 20_000 });
  await page.getByRole("button", { name: "發布 42 Crispy chilli beef" }).click();
  await expect(page.getByTestId("draft-in-set")).toHaveCount(0);
  await expect(page.getByTestId("set-short")).toHaveCount(0);
});
