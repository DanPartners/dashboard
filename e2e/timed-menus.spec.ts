import { expect, test, type Browser, type Page } from "@playwright/test";
import { checkoutToPay, cloudCommand, cloudGraphql, cloudShopOn, cloudShopSkip, goldenDragonMenu, makeCloudShop, openAsOwner, orderingSite, signInOwner, tableService, type CloudShop } from "./cloud-shop";
import { addDish } from "./create-order";
import { changeShopType } from "./settings";
import { unreadable } from "./words";

/**
 * Menus by time of day (RK, 17 Dec 2026, DAN-166), a Dan Pro feature, end to
 * end on shops of their own in a local Dan cloud (e2e/cloud-shop.ts). The
 * owner makes menus on the Menu page, each with its hours and the categories
 * it serves. Guests on the ordering site see only what is served now; an
 * order sent after an item's hours ended loses the item and says which.
 * Staff are not held to the hours: New order marks what is not served to
 * guests now and still adds it. On Dan Basic the tool is locked.
 *
 * The cloud keeps the time (UK time), so each spec picks its hours around
 * the moment it runs: all day, or eighteen hours that hold this moment, for
 * "served now", and six hours far from it for "not served now".
 */
test.skip(!cloudShopOn, cloudShopSkip);

/** The hour of the day in the UK now. */
function ukHour(): number {
  const hour = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" }).format(new Date());
  return Number(hour);
}

/** Six hours that do not hold this moment, nor the hours beside it. */
const away = () => (ukHour() < 12 ? { from: "18:00", to: "24:00" } : { from: "00:00", to: "06:00" });
/** Eighteen hours that hold this moment, with an end to name. */
const around = () => (ukHour() < 12 ? { from: "00:00", to: "18:00" } : { from: "06:00", to: "24:00" });
/** Every hour of every day: a menu that never ends, so the site names no end for it. */
const ALL_DAY = { from: "00:00", to: "24:00" };
const everyDay = (period: { from: string; to: string }) => [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, ...period }));

const phone = async (browser: Browser) => (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
const nav = (page: Page, name: RegExp) => page.getByRole("link", { name }).first().click();

const SAVE = "mutation($i: TimedMenuInput!) { saveTimedMenu(input: $i) { menus { id nameEn } } }";

/** The shop's categories by their English names. */
async function categoriesOf(page: Page, shop: CloudShop): Promise<Record<string, string>> {
  const data = await cloudGraphql<{ catalog: { categories: { id: string; nameEn: string }[] } }>(page.request, "{ catalog { categories { id nameEn } } }", {}, shop.token);
  return Object.fromEntries(data.catalog.categories.map((category) => [category.nameEn, category.id]));
}

/** Saves a menu as the owner, through the cloud. Its id. */
async function saveMenu(page: Page, shop: CloudShop, input: { id?: string; nameEn: string; nameZh: string; hours: { weekday: number; from: string; to: string }[]; categories: string[] }): Promise<string> {
  const data = await cloudGraphql<{ saveTimedMenu: { menus: { id: string; nameEn: string }[] } }>(page.request, SAVE, { i: input }, shop.token);
  return data.saveTimedMenu.menus.find((menu) => menu.nameEn === input.nameEn)!.id;
}

/** Dan moves the shop to Pro: a running cloud applies it within a minute. */
async function moveToPro(page: Page, shop: CloudShop) {
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  await expect(async () => {
    const data = await cloudGraphql<{ plan: { plan: string } }>(page.request, "{ plan { plan } }", {}, shop.token);
    expect(data.plan.plan).toBe("PRO");
  }).toPass({ timeout: 90_000, intervals: [3_000] });
}

/** The Menu page's "Menus by time of day", open. */
async function openMenus(page: Page) {
  await nav(page, /^Menu/);
  await expect(page.getByRole("heading", { name: "Menu", exact: true })).toBeVisible();
  await page.getByTestId("timed-menus-open").click();
  await expect(page.getByTestId("timed-menus")).toBeVisible();
}

/** In the menu's form: Monday's hours set, then copied to every day. */
async function hoursEveryDay(page: Page, period: { from: string; to: string }) {
  const monday = page.locator('[data-testid="timed-weekday"][data-weekday="1"]');
  await monday.getByTestId("timed-from").selectOption(period.from);
  await monday.getByTestId("timed-to").selectOption(period.to);
  await monday.getByTestId("timed-copy-day").click();
  await expect(page.locator(`[data-testid="timed-period"][data-from="${period.from}"][data-to="${period.to}"]`)).toHaveCount(7);
}

test("locked on Dan Basic; on Pro the owner makes Breakfast and Dinner, guests see only what is served now, and staff can still add the rest", async ({ page, browser }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await makeCloudShop(page.request, "timed");
  const site = orderingSite(shop);
  await signInOwner(page, shop);

  // On Dan Basic the tool is there, locked, and says why. Nothing can be added.
  await openMenus(page);
  await expect(page.getByTestId("timed-menus")).toHaveAttribute("data-state", "locked");
  await expect(page.getByTestId("timed-menus-locked")).toContainText("Part of Dan Pro. Email hello@dan.partners to move your shop to Pro.");
  await expect(page.getByTestId("timed-menu-add")).toHaveCount(0);
  await page.getByTestId("timed-menus-done").click();

  await moveToPro(page, shop);
  await page.reload();
  await openMenus(page);
  await expect(page.getByTestId("timed-menus")).toHaveAttribute("data-state", "open");
  await expect(page.getByTestId("timed-menus-none")).toBeVisible();

  // Breakfast, from its preset, at hours that hold this moment so it is on now: it serves Appetisers.
  const on = around();
  await page.getByTestId("timed-menu-add").click();
  const form = page.getByTestId("timed-menu-form");
  await form.locator('[data-testid="timed-menu-preset"][data-preset="Breakfast"]').click();
  await expect(form.locator('input[name="timed-menu-name"]')).toHaveValue("Breakfast");
  await expect(form.locator('input[name="timed-menu-name-zh"]')).toHaveValue("早餐");
  await expect(form.locator('[data-testid="timed-period"][data-from="07:00"][data-to="11:30"]')).toHaveCount(7);
  await hoursEveryDay(page, on);
  await form.getByTestId("timed-categories").getByRole("button", { name: /^Appetisers/ }).click();
  await form.getByTestId("timed-menu-save").click();
  await expect(page.getByTestId("timed-menus-note")).toHaveText("Menu saved.");
  const breakfast = page.locator('[data-testid="timed-menu"][data-menu="Breakfast"]');
  await expect(breakfast.getByTestId("timed-menu-on")).toHaveText("On now");
  await expect(breakfast.getByTestId("timed-menu-hours")).toHaveText(`Every day: ${on.from} to ${on.to}`);
  await expect(breakfast.getByTestId("timed-menu-categories")).toHaveText("Appetisers");

  // Dinner, at hours far from now: it serves Beef.
  const off = away();
  await page.getByTestId("timed-menu-add").click();
  // The preset already used is not offered again.
  await expect(form.locator('[data-testid="timed-menu-preset"][data-preset="Breakfast"]')).toHaveCount(0);
  await form.locator('[data-testid="timed-menu-preset"][data-preset="Dinner"]').click();
  await hoursEveryDay(page, off);
  await form.getByTestId("timed-categories").getByRole("button", { name: /^Beef/ }).click();
  await form.getByTestId("timed-menu-save").click();
  const dinner = page.locator('[data-testid="timed-menu"][data-menu="Dinner"]');
  await expect(dinner).toHaveAttribute("data-on", "false");
  await expect(dinner.getByTestId("timed-menu-on")).toHaveCount(0);
  await expect(dinner.getByTestId("timed-menu-hours")).toHaveText(`Every day: ${off.from} to ${off.to}`);
  await page.getByTestId("timed-menus-done").click();

  // The Menu page marks the category that is not served now, and says which menus each is on.
  await expect(page.getByRole("button", { name: /^Beef/ }).getByTestId("category-not-served")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Appetisers/ }).getByTestId("category-not-served")).toHaveCount(0);
  await page.getByRole("button", { name: /^Beef/ }).click();
  await expect(page.getByTestId("category-served")).toContainText("Menus: Dinner");
  await expect(page.getByTestId("category-not-now")).toHaveText("Not served now");
  await page.getByRole("button", { name: /^Rice/ }).click();
  await expect(page.getByTestId("category-served")).toContainText("All day");
  await expect(page.getByTestId("category-not-now")).toHaveCount(0);

  // A guest sees Appetisers (Breakfast is on) and Rice (on no menu, so all day), and not Beef. The site says what is on.
  const guest = await phone(browser);
  await guest.goto(site);
  await expect(guest.getByRole("button", { name: "Add: 2 Mini vegetable spring rolls", exact: true })).toBeVisible();
  await expect(guest.getByRole("button", { name: "Add: 81 Egg fried rice", exact: true })).toBeVisible();
  await expect(guest.getByText("Crispy chilli beef")).toHaveCount(0);
  // The end of the day is said as a word, not as 24:00.
  await expect(guest.getByTestId("serving-menu")).toHaveText([`Breakfast until ${on.to === "24:00" ? "midnight" : on.to}`]);

  // Staff are not held to the hours: New order marks Beef, and still adds it.
  await page.goto("/shop/orders/new");
  const picker = page.getByTestId("menu-picker").filter({ visible: true });
  await expect(picker).toBeVisible();
  const beef = picker.getByTestId("menu-picker-categories").getByRole("button", { name: /^Beef/ });
  await expect(beef).toHaveAttribute("data-not-served", "true");
  await beef.click();
  await expect(picker.getByTestId("menu-picker-not-served")).toHaveText("Not served to guests now. You can still add it.");
  await addDish(page, 42);
  await expect(page.getByTestId("order-slip").filter({ visible: true }).first()).toContainText("Crispy chilli beef");
  await picker.getByTestId("menu-picker-categories").getByRole("button", { name: /^Rice/ }).click();
  await expect(picker.getByTestId("menu-picker-not-served")).toHaveCount(0);

  // Every category on a menu, none of them on now: the guest is told so and when ordering starts again, and so is the owner.
  const ids = await categoriesOf(page, shop);
  const menus = await cloudGraphql<{ timedMenus: { menus: { id: string; nameEn: string }[] } }>(page.request, "{ timedMenus { menus { id nameEn } } }", {}, shop.token);
  await cloudGraphql(page.request, "mutation($id: String!) { removeTimedMenu(id: $id) { menus { id } } }", { id: menus.timedMenus.menus.find((menu) => menu.nameEn === "Breakfast")!.id }, shop.token);
  await saveMenu(page, shop, { id: menus.timedMenus.menus.find((menu) => menu.nameEn === "Dinner")!.id, nameEn: "Dinner", nameZh: "晚餐", hours: everyDay(off), categories: Object.values(ids) });
  await guest.reload();
  await expect(guest.getByTestId("nothing-served")).toContainText("Nothing is being served right now.");
  await expect(guest.getByTestId("ordering-starts")).toHaveText(off.from === "18:00" ? "Ordering starts again at 18:00." : "Ordering starts again tomorrow at 00:00.");
  await expect(guest.getByTestId("open-now")).toHaveCount(0);
  // The bar at the top does not offer collection over it.
  await expect(guest.getByTestId("ordering-for").filter({ visible: true })).toHaveText("Nothing served now");
  await page.getByRole("link", { name: "Back to orders" }).click();
  await nav(page, /^Menu/);
  await expect(page.getByTestId("timed-nothing")).toHaveText(off.from === "18:00" ? "Nothing is being served right now. Next: Dinner at 18:00." : "Nothing is being served right now. Next: Dinner tomorrow at 00:00.");
});

test("a shop with menus by time of day that becomes an e-commerce shop keeps them on its Catalogue until the last one is removed (DAN-201)", async ({ page }) => {
  test.setTimeout(240_000);
  const shop = await makeCloudShop(page.request, "seasons");
  await moveToPro(page, shop);
  const categories = await categoriesOf(page, shop);
  await saveMenu(page, shop, { nameEn: "Breakfast", nameZh: "早餐", hours: everyDay(away()), categories: [categories.Appetisers] });
  await openAsOwner(page, shop);
  await changeShopType(page, "retail");

  // The hours go on holding items back, so the owner can still see and change them.
  await nav(page, /^Catalogue/);
  await expect(page.getByRole("heading", { name: "Catalogue", exact: true })).toBeVisible();
  const tool = page.getByTestId("timed-menus-open").filter({ visible: true });
  await expect(tool).toBeVisible();
  await tool.click();
  await page.locator('[data-testid="timed-menu"][data-menu="Breakfast"]').click();
  await page.getByTestId("timed-menu-remove").click();
  await page.getByTestId("timed-menu-remove-confirm").click();

  // The last one gone: the dialog says so, and the tool goes once it is closed.
  await expect(page.getByTestId("timed-menus-note")).toHaveText("Menu removed.");
  await expect(page.getByTestId("timed-menus-none")).toBeVisible();
  await page.getByTestId("timed-menus-done").click();
  await expect(tool).toHaveCount(0);
  await expect(page.getByTestId("menu-import-open")).toBeVisible();
});

test("on a phone with categories off now, the Menu page is as wide as the screen, and on Create order its items' names read beside what is said of them (DAN-190)", async ({ page }) => {
  test.setTimeout(180_000);
  const shop = await makeCloudShop(page.request, "off-now");
  await goldenDragonMenu(page.request, shop);
  await moveToPro(page, shop);
  const categories = await categoriesOf(page, shop);
  await saveMenu(page, shop, { nameEn: "Later", nameZh: "稍後", hours: everyDay(away()), categories: [categories.Rice, categories.Drinks] });
  const owner = <T>(query: string, variables: Record<string, unknown> = {}) => cloudGraphql<T>(page.request, query, variables, shop.token);
  const { catalog } = await owner<{ catalog: { items: { id: string; number: number }[] } }>("{ catalog { items { id number } } }");
  await owner("mutation($id: ID!) { setItemRemaining(id: $id, remaining: 120) { id } }", { id: catalog.items.find((item) => item.number === 86)!.id });
  await page.setViewportSize({ width: 390, height: 844 });
  await openAsOwner(page, shop);

  // Drinks is out of sight along the strip, and so is what a screen reader says of it: neither makes the page wider.
  await page.goto("/shop/menu");
  const off = page.getByTestId("menu-categories").getByTestId("category-not-served");
  await expect(off).toHaveCount(2);
  expect((await off.last().boundingBox())!.x).toBeGreaterThan(390);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  // "Not served now", "120 left", how many are on the order and the price, all beside the longest of its names, with the largest words.
  for (const locale of ["en", "zh-Hant"]) {
    await page.evaluate((locale) => localStorage.setItem("dan.v1", JSON.stringify({ ...JSON.parse(localStorage.getItem("dan.v1") ?? "{}"), readingSize: 3, locale })), locale);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/shop/orders/new");
      const mushroom = page.locator('[data-testid="menu-picker-dish"][data-number="86"]').filter({ visible: true });
      await mushroom.click();
      await expect(mushroom.getByTestId("dish-not-served")).toBeVisible();
      await expect(mushroom.getByTestId("dish-left")).toBeVisible();
      await page.setViewportSize({ width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
      await expect.poll(() => unreadable(page), { message: `${locale}, ${width} wide` }).toEqual([]);
    }
  }
});

test("an order sent after an item's hours ended loses the item and says which; the rest can be sent", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const shop = await makeCloudShop(page.request, "timedsend");
  const site = orderingSite(shop);
  await moveToPro(page, shop);
  const ids = await categoriesOf(page, shop);
  // Lunch is on all day, and serves Beef.
  const lunch = await saveMenu(page, shop, { nameEn: "Lunch", nameZh: "午餐", hours: everyDay(ALL_DAY), categories: [ids.Beef] });

  // A guest has crispy chilli beef and egg fried rice in their order, and is about to send it.
  const guest = await phone(browser);
  await guest.goto(site);
  await guest.getByRole("button", { name: "Add: 42 Crispy chilli beef", exact: true }).click();
  await guest.getByRole("button", { name: "Add: 81 Egg fried rice", exact: true }).click();
  await guest.goto(`${site}/checkout`);
  await checkoutToPay(guest, "Ada", "at_shop");

  // Lunch's hours end (the owner moves them, which is the same to the cloud as the clock passing them).
  await saveMenu(page, shop, { id: lunch, nameEn: "Lunch", nameZh: "午餐", hours: everyDay(away()), categories: [ids.Beef] });

  // Sent: refused. The beef comes off the order, the guest is told which and why, back on the order's own page.
  await guest.getByTestId("send-order").click();
  const note = guest.getByTestId("bill").getByTestId("taken-off");
  await expect(note).toHaveText("No longer served at this time, so taken off your order: 42 Crispy chilli beef.", { timeout: 15_000 });
  await expect(guest.getByTestId("checkout-step")).toHaveAttribute("data-step", "order");
  await expect(guest.getByTestId("checkout-step")).toContainText("Egg fried rice");
  await expect(guest.getByTestId("checkout-step")).not.toContainText("Crispy chilli beef");
  // Said once: no second line for the same refusal.
  await expect(guest.getByTestId("checkout-refused")).toHaveCount(0);
  await guest.getByTestId("bill").getByTestId("taken-off-close").click();
  await expect(guest.getByTestId("taken-off")).toHaveCount(0);

  // The rest is sent: what was ticked and typed still stands.
  await guest.getByTestId("checkout-next").click();
  await expect(guest.getByTestId("allergen-confirm")).toBeChecked();
  await guest.getByTestId("pay-at_shop").click();
  await expect(guest.getByTestId("checkout-step")).toHaveAttribute("data-step", "pay");
  await guest.getByTestId("send-order").click();
  await expect(guest.getByTestId("order-status")).toBeVisible({ timeout: 20_000 });
  const orders = await cloudGraphql<{ orders: { lines: { number: number }[] }[] }>(page.request, "{ orders { lines { number } } }", {}, shop.token);
  expect(orders.orders.map((order) => order.lines.map((line) => line.number))).toEqual([[81]]);
});

test("a table's shared cart loses what stopped being served, and every phone there is told", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const shop = await makeCloudShop(page.request, "timedcart");
  await tableService(page.request, shop);
  await moveToPro(page, shop);
  await cloudGraphql(page.request, "mutation($p: FloorPlanInput!) { saveFloorPlan(plan: $p) { tables { id } } }", { p: { areas: [], tables: [{ id: "t7777777777777777", name: "7", areaId: null }] } }, shop.token);
  const codes = await cloudGraphql<{ tableCodes: { tableId: string; code: string }[] }>(page.request, "{ tableCodes { tableId code } }", {}, shop.token);
  const card = `${orderingSite(shop)}/t/${codes.tableCodes[0].code}`;
  const ids = await categoriesOf(page, shop);
  const lunch = await saveMenu(page, shop, { nameEn: "Lunch", nameZh: "午餐", hours: everyDay(ALL_DAY), categories: [ids.Beef] });

  // Two phones at table 7; one adds the beef and the rice to the table's cart.
  const ana = await phone(browser);
  await ana.goto(card);
  await ana.getByRole("button", { name: "Add: 42 Crispy chilli beef", exact: true }).click();
  await ana.getByRole("button", { name: "Add: 81 Egg fried rice", exact: true }).click();
  await expect(ana.getByTestId("basket-bar")).toContainText("2");
  const ben = await phone(browser);
  await ben.goto(card);
  await expect(ben.getByTestId("basket-bar")).toContainText("2");

  // Lunch's hours end. The next time the cart is read the beef is off it, and both phones say so.
  await saveMenu(page, shop, { id: lunch, nameEn: "Lunch", nameZh: "午餐", hours: everyDay(away()), categories: [ids.Beef] });
  for (const guest of [ana, ben]) {
    await guest.reload();
    await expect(guest.getByTestId("taken-off").filter({ visible: true })).toHaveText("No longer served at this time, so taken off your order: 42 Crispy chilli beef.", { timeout: 15_000 });
    await expect(guest.getByTestId("basket-bar")).toContainText("1");
    await expect(guest.getByRole("button", { name: "Add: 42 Crispy chilli beef", exact: true })).toHaveCount(0);
  }
  // Closed on one phone, it stays closed there.
  await ana.getByTestId("taken-off-close").filter({ visible: true }).click();
  await expect(ana.getByTestId("taken-off")).toHaveCount(0);
  await ana.reload();
  await expect(ana.getByTestId("basket-bar")).toContainText("1");
});
