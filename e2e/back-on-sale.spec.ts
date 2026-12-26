import { expect, test, type Page } from "@playwright/test";
import { changeItem, cloudCommand, cloudGraphql, cloudShopOn, cloudShopSkip, counterOrder, customerOrder, makeCloudShop, openAsOwner, setLeft, strength, type CloudShop } from "./cloud-shop";

/**
 * "Sold out" that comes undone by itself, or never took effect (DAN-211, text
 * 39), on a shop of its own in a local Dan cloud. An order that is rejected or
 * cancelled gives its portions back: a dish that was sold out is on sale
 * again, and the page says so with one button to undo it. A tap on the Menu
 * page that did not get through says so in red under the dish.
 */
test.skip(!cloudShopOn, cloudShopSkip);

const lines = (page: Page) => page.getByTestId("back-on-sale-line").filter({ visible: true });
const dish = (page: Page, name: string) => page.getByTestId("menu-section").getByRole("listitem").filter({ hasText: name });

/** Which items are sold out, as the cloud has them: their numbers. */
async function soldOut(page: Page, shop: CloudShop) {
  const { catalog } = await cloudGraphql<{ catalog: { items: { number: number; soldOut: boolean }[] } }>(page.request, "{ catalog { items { number soldOut } } }", {}, shop.token);
  return catalog.items.filter((item) => item.soldOut).map((item) => item.number).sort((a, b) => a - b);
}

/** A shop on Dan Pro, which counts what is left. A running cloud hears of the new plan within a minute. */
async function countingShop(page: Page, label: string) {
  const shop = await makeCloudShop(page.request, label);
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  await expect(async () => setLeft(page.request, shop, 80, null)).toPass({ timeout: 90_000, intervals: [5_000] });
  return shop;
}

/** The internet of this page goes, or comes back: what it asks the cloud does not arrive. */
async function offline(page: Page, away: boolean) {
  const cloud = "**/graphql";
  if (away) await page.route(cloud, (route) => route.abort("internetdisconnected"));
  else await page.unroute(cloud);
}

async function inChinese(page: Page) {
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("dan.v1")!);
    localStorage.setItem("dan.v1", JSON.stringify({ ...saved, locale: "zh-Hant" }));
  });
  await page.reload();
}

test("a rejected order that puts sold out dishes back on sale says so on the board, one line and one button for each", async ({ page }) => {
  test.setTimeout(240_000);
  const shop = await countingShop(page, "gave-back");
  for (const number of [1, 2, 42]) await setLeft(page.request, shop, number, 1);
  await setLeft(page.request, shop, 3, 5);
  await customerOrder(page.request, shop.address, { name: "Ann", lines: [1, 2, 3, 42, 80].map((number) => ({ number, qty: 1 })) });
  // Taken off sale by hand while there were some left: that stays.
  await changeItem(page.request, shop, 3, { soldOut: true });
  expect(await soldOut(page, shop)).toEqual([1, 2, 3, 42]);

  await page.setViewportSize({ width: 390, height: 844 });
  await openAsOwner(page, shop);
  // There, and empty, before there is anything to say: a screen reader reads what is put into it.
  const region = page.getByTestId("back-on-sale");
  await expect(region).toHaveRole("status");
  await expect(region).toBeEmpty();
  await region.evaluate((element) => element.setAttribute("data-from-before", ""));
  const docket = page.locator("section[data-column] article").filter({ visible: true }).filter({ hasText: "Ann" });
  await docket.getByTestId("docket-reject").click();
  await docket.getByTestId("reject-yes").click();
  await expect(lines(page).locator("p")).toHaveText([
    "1 Crispy aromatic duck (quarter) is on sale again: 1 left.",
    "2 Mini vegetable spring rolls is on sale again: 1 left.",
    "42 Crispy chilli beef is on sale again: 1 left.",
  ]);
  await expect(lines(page).getByRole("button", { name: "Mark as sold out" })).toHaveCount(3);
  await expect(page.locator("[data-from-before]").getByTestId("back-on-sale-line")).toHaveCount(3);
  // In sight, clear of the round buttons, and no wider than the phone.
  await expect(lines(page).first()).toBeInViewport({ ratio: 1 });
  // A copy of the rejected docket slides off to the side first, past the phone's edge, and is gone in a moment.
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  // One tap undoes it, for that dish alone.
  await lines(page).nth(2).getByRole("button", { name: "Mark as sold out" }).click();
  await expect(lines(page)).toHaveCount(2);
  expect(await soldOut(page, shop)).toEqual([3, 42]);
  // The count is live: another device says that 4 are left.
  await setLeft(page.request, shop, 1, 4);
  await expect(lines(page).first().locator("p")).toHaveText("1 Crispy aromatic duck (quarter) is on sale again: 4 left.", { timeout: 15_000 });
  // Nor does it stand there for ever: read and put away, or sold out again elsewhere.
  await lines(page).first().getByRole("button", { name: "Dismiss" }).click();
  await expect(lines(page)).toHaveCount(1);
  await changeItem(page.request, shop, 2, { soldOut: true });
  await expect(lines(page)).toHaveCount(0, { timeout: 15_000 });
  await changeItem(page.request, shop, 2, { soldOut: false });
  await page.waitForTimeout(2_000);
  await expect(lines(page)).toHaveCount(0);
});

test("a cancelled order says it on its own page and on the board, in Chinese, and a tap that did not get through is said beside it in red", async ({ page }) => {
  test.setTimeout(240_000);
  const shop = await countingShop(page, "gave-cancel");
  await setLeft(page.request, shop, 42, 1);
  const order = await counterOrder(page.request, shop, { name: "Bea", lines: [{ number: 42, qty: 1 }], pay: "later" });
  await page.setViewportSize({ width: 1180, height: 820 });
  await openAsOwner(page, shop);
  await inChinese(page);
  // From the board, as the owner comes to it: what is said there is still said on the way back.
  await page.locator(`article[data-order-id="${order.id}"]`).filter({ visible: true }).getByTestId("docket-number").click();
  await page.getByTestId("order-open-cancel").filter({ visible: true }).click();
  // There, and empty, before the cancel: what is put into it is read out, as it is on the board. The page turns to the order round it.
  const region = page.getByTestId("order-screen").locator("xpath=..").getByTestId("back-on-sale");
  await expect(region).toHaveRole("status");
  await expect(region).toBeEmpty();
  await region.evaluate((element) => element.setAttribute("data-from-before", ""));
  await page.getByTestId("cancel-start").filter({ visible: true }).click();
  await page.getByTestId("cancel-confirm").filter({ visible: true }).click();
  await expect(page.getByTestId("order-cancelled-note").filter({ visible: true })).toBeVisible();
  await expect(page.locator("[data-from-before]").getByTestId("back-on-sale-line")).toHaveCount(1);
  await expect(lines(page).locator("p")).toHaveText("42 乾炒脆牛重新供應：剩 1 份。");
  await expect(lines(page)).toBeInViewport({ ratio: 1 });
  await page.getByRole("link", { name: "返回訂單" }).filter({ visible: true }).click();
  await expect(page.getByTestId("board-columns").filter({ visible: true })).toBeVisible();
  await expect(lines(page).locator("p")).toHaveText("42 乾炒脆牛重新供應：剩 1 份。");

  await offline(page, true);
  await lines(page).getByRole("button", { name: "標記為售罄" }).click();
  await expect(lines(page).getByRole("alert")).toHaveText("未能標記為售罄。網絡恢復後請再按一次。");
  expect(await soldOut(page, shop)).toEqual([]);
  await offline(page, false);
  await lines(page).getByRole("button", { name: "標記為售罄" }).click();
  await expect(lines(page)).toHaveCount(0);
  expect(await soldOut(page, shop)).toEqual([42]);
});

test("on the Menu page a tap that did not get through is said in red under its dish, and goes when the next one works", async ({ page }) => {
  test.setTimeout(180_000);
  const shop = await makeCloudShop(page.request, "not-marked");
  await page.setViewportSize({ width: 1180, height: 820 });
  await openAsOwner(page, shop);
  await page.goto("/shop/menu");
  const rice = dish(page, "Boiled rice");
  const beef = dish(page, "Crispy chilli beef");
  await expect(rice.getByRole("switch")).toHaveText("Mark as sold out");

  await offline(page, true);
  await rice.getByRole("switch").click();
  const why = rice.getByTestId("menu-row-failed");
  await expect(why).toHaveText("Not marked as sold out. Press again when the internet is back.");
  await expect(why).toBeInViewport({ ratio: 1 });
  await expect(why).toHaveRole("alert");
  // The red of what went wrong, not the green of "Saved.".
  expect(await why.evaluate((said) => getComputedStyle(said).color)).toBe(await beef.locator(".text-accent-ink").first().evaluate((number) => getComputedStyle(number).color));
  await expect(rice.getByRole("switch")).toHaveText("Mark as sold out");
  // Another dish's button that fails says it under that dish; the first stays.
  await beef.getByTestId("publish-toggle").click();
  await expect(beef.getByTestId("menu-row-failed")).toHaveText("The Dan cloud could not be reached. Check this device’s internet connection, then try again.");
  await expect(why).toBeVisible();
  await expect(page.getByTestId("menu-notice")).toHaveCount(0);

  await offline(page, false);
  await rice.getByRole("switch").click();
  await expect(rice.getByRole("switch")).toHaveText("Back on the menu");
  await expect(rice.getByTestId("menu-row-open")).toContainText("Sold out");
  await expect(why).toHaveCount(0);
  await expect(beef.getByTestId("menu-row-failed")).toHaveCount(1);
  await beef.getByTestId("publish-toggle").click();
  await expect(beef.getByTestId("draft-badge")).toBeVisible();
  await expect(page.getByTestId("menu-row-failed")).toHaveCount(0);
  expect(await soldOut(page, shop)).toEqual([80]);

  // On the way back too, and as strong a red: only the name and price of a sold-out dish are faded.
  await offline(page, true);
  await rice.getByRole("switch").click();
  await expect(why).toBeVisible();
  // The line fades in: read its strength once it has arrived (DAN-302).
  await expect.poll(() => strength(why)).toBe(1);
  expect(await strength(rice.getByRole("switch"))).toBe(1);
  expect(await strength(rice.getByText("Boiled rice"))).toBeLessThan(1);
  expect(await strength(rice.getByText("£3.10"))).toBeLessThan(1);
});

test("what one sign-in was told does not come back in the next, on the same page", async ({ page }) => {
  test.setTimeout(240_000);
  const shop = await countingShop(page, "gave-ended");
  await setLeft(page.request, shop, 42, 1);
  await customerOrder(page.request, shop.address, { name: "Ann", lines: [{ number: 42, qty: 1 }] });
  await page.setViewportSize({ width: 1180, height: 820 });
  await openAsOwner(page, shop);
  const docket = page.locator("section[data-column] article").filter({ visible: true }).filter({ hasText: "Ann" });
  await docket.getByTestId("docket-reject").click();
  await docket.getByTestId("reject-yes").click();
  await expect(lines(page)).toHaveCount(1);
  // The cloud ends the sign-in, as when its 30 days are up; nobody pressed Sign out.
  const token = await page.evaluate(() => (JSON.parse(localStorage.getItem("dan.v1")!) as { session: { token: string } }).session.token);
  await cloudGraphql(page.request, "mutation { logout }", {}, token);
  await customerOrder(page.request, shop.address, { name: "Bob" });
  await expect(page.getByTestId("signed-out").filter({ visible: true })).toBeVisible({ timeout: 25_000 });
  await page.getByLabel("Email").fill(shop.email);
  await page.getByLabel("Password").fill(shop.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator("section[data-column] article").filter({ visible: true }).filter({ hasText: "Bob" })).toBeVisible({ timeout: 20_000 });
  expect(await soldOut(page, shop)).toEqual([]);
  await expect(lines(page)).toHaveCount(0);
});

test("a dish that was marked is not said to be unmarked when only the look after it failed", async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await makeCloudShop(page.request, "marked");
  await page.setViewportSize({ width: 1180, height: 820 });
  await openAsOwner(page, shop);
  await page.goto("/shop/menu");
  const rice = dish(page, "Boiled rice");
  await expect(rice.getByRole("switch")).toHaveAttribute("aria-checked", "true");
  // The change arrives; nothing after it does.
  await page.route("**/graphql", (route) => ((route.request().postData() ?? "").includes("updateItem") ? route.continue() : route.abort("internetdisconnected")));
  await rice.getByRole("switch").click();
  await expect(rice.getByRole("switch")).toHaveAttribute("aria-checked", "false");
  await expect(rice.getByTestId("menu-row-open")).toContainText("Sold out");
  await expect(page.getByTestId("menu-row-failed")).toHaveCount(0);
  await expect(page.getByTestId("menu-notice")).toHaveCount(0);
  expect(await soldOut(page, shop)).toEqual([80]);
});
