import { expect, test, type Page } from "@playwright/test";
import { fillBusiness, joinToSetup, type ShopKind } from "./cloud-join";
import { changeAnswers, cloudGraphql, cloudShopOn, cloudShopSkip, connectCards, ownerShop } from "./cloud-shop";
import { unreadable } from "./words";

/**
 * A new shop's first day (DAN-220): the setup's end and the Orders screen say
 * what is still between the shop and its first customer, in one list, with
 * one filled button; the open switch says "Not open yet" with what is
 * missing; and nothing is ticked, or called ready, before it is. Every way
 * out of the setup goes where it says. On new shops in a local Dan cloud, as
 * their owner joins.
 */

test.skip(!cloudShopOn, cloudShopSkip);
test.describe.configure({ timeout: 120_000 });

/** The setup from its first step to its items, with the shop's address and phone number and who runs it filled in unless `details` is false, or "no phone". */
async function toItems(page: Page, kind: ShopKind, details: boolean | "no phone" = true) {
  await page.getByTestId(`setup-type-${kind}`).getByRole("radio").check();
  await page.getByTestId("setup-continue").click();
  await expect(page.getByTestId("setup-step-details")).toBeVisible();
  if (details) {
    await page.locator('[name="setup-address"]').fill("12 High Street");
    await page.locator('[name="setup-city"]').fill("Watford");
    if (details !== "no phone") await page.locator('[name="setup-phone"]').fill("01632 960123");
    await page.getByTestId("setup-continue").click();
    await expect(page.getByTestId("setup-step-business")).toBeVisible();
    await fillBusiness(page, "setup-business");
    await page.getByTestId("setup-continue").click();
  } else {
    await page.getByTestId("setup-skip").click();
    await expect(page.getByTestId("setup-step-business")).toBeVisible();
    await page.getByTestId("setup-skip").click();
  }
  await expect(page.getByTestId("setup-step-ordering")).toBeVisible();
  await page.getByTestId("setup-continue").click();
  await expect(page.getByTestId("setup-step-payments")).toBeVisible();
  await page.getByTestId("setup-skip").click();
  await expect(page.getByTestId("setup-step-items")).toBeVisible();
}

/** The filled buttons on the page a person can see. */
const filled = (page: Page) =>
  page
    .locator("a, button")
    .filter({ visible: true })
    .evaluateAll((all) => all.filter((one) => one.classList.contains("bg-accent")).map((one) => one.getAttribute("data-testid")));

/** Whether the browser would ask before this page is left. */
const asksToStay = (page: Page) =>
  page.evaluate(() => {
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    return leaving.defaultPrevented;
  });

/** The owner's own sign-in, to change the shop as another of their devices would. */
async function owner(page: Page) {
  const token = await page.evaluate(() => (JSON.parse(localStorage.getItem("dan.v1") ?? "{}") as { session?: { token?: string } }).session?.token ?? "");
  expect(token).not.toBe("");
  return { token, ask: <T>(query: string, variables: Record<string, unknown> = {}) => cloudGraphql<T>(page.request, query, variables, token) };
}

/** One published item, added from elsewhere. Its id. */
async function addItem(page: Page): Promise<string> {
  const { ask } = await owner(page);
  const category = await ask<{ createCategory: { id: string } }>("mutation($c: CategoryInput!) { createCategory(input: $c) { id } }", { c: { nameEn: "Rice", nameZh: "飯" } });
  const item = await ask<{ createItem: { id: string } }>("mutation($i: NewItem!) { createItem(input: $i) { id } }", {
    i: { number: 1, categoryId: category.createCategory.id, nameEn: "Egg fried rice", nameZh: "蛋炒飯", pricePence: 390, allergens: ["eggs"] },
  });
  return item.createItem.id;
}

test("a new takeaway: the setup ends with what is left, and Orders leads with it until customers can order", async ({ page }) => {
  await joinToSetup(page, "firstday");
  await toItems(page, "takeaway", "no phone");

  // Three ways to a menu, as the website promises. Dan Basic reads a CSV file.
  const ways = page.getByTestId("menu-ways");
  await expect(ways.getByTestId("menu-ways-import")).toContainText("Import a file");
  await expect(ways.getByTestId("menu-ways-import")).toContainText("A CSV file");
  await expect(ways.getByTestId("menu-ways-type")).toContainText("Type it in");
  await expect(ways.getByTestId("menu-ways-send")).toContainText("Send it to us");
  await expect(ways.getByTestId("menu-ways-send")).toHaveAttribute("href", /^mailto:hello@dan\.partners\?subject=.*firstday/);

  await page.getByTestId("setup-continue").click();
  const end = page.getByTestId("setup-done");
  await expect(end).toHaveAttribute("data-left", "3");
  await expect(end.getByRole("heading", { name: "Nearly there: 3 things left" })).toBeVisible();
  await expect(end).not.toContainText("Your shop is ready");
  const left = end.getByTestId("setup-left");
  await expect(left.getByTestId("first-day-count")).toHaveText("2 of 5 done");
  // It sells food and has no phone number: it does not open without one, and the end of the setup says so (DAN-273).
  await expect(left.getByTestId("next-phone")).toContainText("Add your shop’s phone number");
  await expect(left.getByTestId("next-phone")).toContainText("Customers call this number when something goes wrong with an order.");
  await expect(left.getByTestId("next-details")).toHaveAttribute("data-state", "done");
  await expect(left.getByTestId("next-ordering")).toContainText("How customers order: Collection");
  await expect(left.getByTestId("next-publish")).toHaveAttribute("data-state", "todo");
  await expect(left.getByTestId("next-connect_card")).toHaveAttribute("data-state", "todo");
  // What an owner may do later is a suggestion: no tick, and nothing counted.
  for (const later of ["link", "tables", "till"]) await expect(end.getByTestId("setup-next").getByTestId(`next-${later}`)).toHaveAttribute("data-state", "ready");
  expect(await filled(page)).toEqual(["next-phone-go"]);

  // Every way out finishes the setup, and goes where it says: it used to come straight back.
  await left.getByTestId("next-connect_card-go").click();
  await expect(page).toHaveURL(/\/shop\/settings\/integrations\/stripe$/);
  await expect(page.getByTestId("setup-done")).toHaveCount(0);
  await page.goto("/shop/menu");
  await expect(page.getByTestId("menu-ways")).toBeVisible();
  await expect(page).toHaveURL(/\/shop\/menu$/);

  // Not open yet: what is missing in the switch's place, and the way to the list.
  const side = page.getByTestId("open-switch-menu");
  await expect(side).toHaveAttribute("data-open", "not_yet");
  await expect(side).toContainText("Not open yet");
  await expect(side.getByTestId("open-switch-says")).toHaveText("Add your phone number, add an item and connect card payments first.");
  await expect(side.getByTestId("open-switch")).toHaveCount(0);
  await side.getByTestId("open-switch-left").click();
  await expect(page).toHaveURL(/\/shop\/orders$/);

  // The number first: its button goes to the field, with the cursor in it, and what it is for under it.
  const list = page.getByTestId("first-day");
  await expect(list.getByRole("heading", { name: "3 things to do before you open" })).toBeVisible();
  // The band of a closed shop, on the page before this one, folds away as it goes.
  await expect.poll(() => filled(page)).toEqual(["next-phone-go"]);
  await list.getByTestId("next-phone-go").click();
  await expect(page).toHaveURL(/\/shop\/settings\/shop#shop-details-phone$/);
  const number = page.locator('[name="shop-details-phone"]');
  await expect(number).toBeFocused();
  await expect(page.locator("#shop-details-phone-hint")).toHaveText("Customers call this number when something goes wrong with an order.");
  await number.fill("01632 960123");
  await number.press("Enter");
  await expect(page.getByTestId("shop-details-status")).toHaveAttribute("role", "status");
  await expect(side.getByTestId("open-switch-says")).toHaveText("Add an item and connect card payments first.");
  await side.getByTestId("open-switch-left").click();
  await expect(page).toHaveURL(/\/shop\/orders$/);
  await expect(list.getByRole("heading", { name: "2 things to do before you open" })).toBeVisible();
  await expect.poll(() => filled(page)).toEqual(["next-publish-go"]);
  await expect(page.getByTestId("open-switch-left")).toHaveCount(0);
  await expect(page.getByTestId("closed-shop-overlay")).toHaveCount(0);
  // Nothing to close yet, and the owner leaves for Stripe: no question on the way out.
  expect(await asksToStay(page)).toBe(false);

  // An item added on another device: the list moves on by itself.
  const item = await addItem(page);
  await expect(list.getByRole("heading", { name: "1 thing to do before you open" })).toBeVisible();
  await expect(list.getByTestId("first-day-count")).toHaveText("3 of 4 done");
  await expect(side.getByTestId("open-switch-says")).toHaveText("Connect card payments first.");
  await expect.poll(() => filled(page)).toEqual(["next-connect_card-go"]);

  // Card payments connected: the list folds away and the switch is back. The setup ended without the number, so the shop is closed until its owner opens it.
  const { token, ask } = await owner(page);
  await connectCards(page.request, token, { ownerName: "Sam Lee" });
  await expect(list).toHaveCount(0);
  await expect(side).toHaveAttribute("data-open", "false");
  await page.getByTestId("closed-shop-overlay").getByRole("button", { name: "Open the shop" }).click();
  await expect(side).toHaveAttribute("data-open", "true");
  await expect(side.getByTestId("open-switch-says")).toHaveText("Customers can order now");
  await expect(side.getByTestId("open-switch")).toBeVisible();
  await expect.poll(() => filled(page)).toEqual(["create-order"]);
  await expect(page.getByTestId("first-day-left")).toHaveCount(0);
  expect(await asksToStay(page)).toBe(true);

  // The last item taken off the menu: customers cannot order, and the list says why.
  await ask("mutation($id: ID!) { updateItem(id: $id, patch: { draft: true }) { id } }", { id: item });
  await expect(list.getByRole("heading", { name: "1 thing to do before you open" })).toBeVisible();
  await expect(list.getByTestId("next-publish")).toContainText("Publish your items");
  await expect(side.getByTestId("open-switch-says")).toHaveText("Publish an item first.");
});

test("typing a menu in, or importing one, opens the Menu page with that already up", async ({ page }) => {
  await joinToSetup(page, "firstmenu");
  await toItems(page, "cafe");
  await page.getByTestId("menu-ways-type").click();
  // The first category, before any item; closed, the address is just the menu's again.
  await expect(page.getByTestId("category-new")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("category-new")).toBeHidden();
  await expect(page).toHaveURL(/\/shop\/menu$/);

  // The empty menu offers the same three ways.
  await page.getByTestId("menu-ways-import").click();
  await expect(page.getByTestId("menu-import")).toBeVisible();
  await page.goto("/shop/menu?add=import");
  await expect(page.getByTestId("menu-import")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("menu-import")).toBeHidden();
  await expect(page).toHaveURL(/\/shop\/menu$/);
  await page.reload();
  await expect(page.getByTestId("menu-ways")).toBeVisible();
  await expect(page.getByTestId("menu-import")).toBeHidden();
});

test("a step skipped in the setup is listed at its end, and opens in Settings", async ({ page }) => {
  await joinToSetup(page, "firstskip");
  await toItems(page, "stall", false);
  await page.getByTestId("setup-skip").click();
  const end = page.getByTestId("setup-done");
  // No address, so no tick for the shop's details; who runs it and the items are in the list above, and not twice.
  await expect(end.getByTestId("next-details")).toHaveCount(0);
  await expect(end.getByTestId("first-day-count")).toHaveText("1 of 5 done");
  await expect(end.getByTestId("setup-left").getByTestId("next-business")).toHaveAttribute("data-state", "todo");
  const later = end.getByTestId("setup-later").getByRole("button");
  await expect(later).toHaveText(["Add your shop details"]);
  await later.click();
  await expect(page).toHaveURL(/\/shop\/settings\/shop$/);
});

test("a restaurant whose tables pay in person can open first: one line says what is left, until it is hidden", async ({ page }) => {
  await joinToSetup(page, "firsttables");
  await toItems(page, "restaurant");
  await page.getByTestId("setup-continue").click();
  // An item, a table to order at (DAN-211, text 41), or a card for those who collect.
  await expect(page.getByTestId("setup-done")).toHaveAttribute("data-left", "3");
  await page.getByTestId("setup-finish").click();
  const list = page.getByTestId("first-day");
  await expect(list.getByRole("heading", { name: "3 things to do before you open" })).toBeVisible();
  await expect(list.getByTestId("next-add_tables")).toContainText("Add your tables");
  const { ask } = await owner(page);
  await ask("mutation($p: FloorPlanInput!) { saveFloorPlan(plan: $p) { tables { id } } }", { p: { areas: [], tables: [{ id: "t1111111111111111", name: "1", areaId: null }] } });
  await expect(list.getByRole("heading", { name: "1 thing to do before you open" })).toBeVisible();
  await addItem(page);

  await expect(page.getByTestId("first-day")).toHaveCount(0);
  await expect(page.getByTestId("open-switch-menu")).toHaveAttribute("data-open", "true");
  const left = page.getByTestId("first-day-left");
  await expect(left).toContainText("Customers can order now. One thing left: connect card payments.");
  await expect(left.getByTestId("next-connect_card-go")).toHaveAttribute("href", "/shop/settings/integrations/stripe");
  await left.getByTestId("first-day-left-hide").click();
  await expect(left).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("create-order")).toBeVisible();
  await expect(page.getByTestId("first-day-left")).toHaveCount(0);
});

test("on a phone, in Chinese: the setup's end, the list and the menu fit, and the + is quiet until the shop can open", async ({ page }) => {
  await joinToSetup(page, "firstphone");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("dan.v1")!) as Record<string, unknown>;
    localStorage.setItem("dan.v1", JSON.stringify({ ...saved, locale: "zh-Hant" }));
  });
  await page.reload();
  await toItems(page, "takeaway", "no phone");
  await expect(page.getByTestId("menu-ways")).toContainText("交給我們");
  expect(await unreadable(page)).toEqual([]);
  await page.getByTestId("setup-continue").click();
  await expect(page.getByTestId("setup-done").getByRole("heading", { name: "快完成了：還有 3 件事" })).toBeVisible();
  await expect(page.getByTestId("next-phone")).toContainText("訂單有問題時，顧客會致電這個號碼。");
  await expect(page.getByTestId("next-ordering")).toContainText("落單方式：自取");
  expect(await unreadable(page)).toEqual([]);
  await page.getByTestId("setup-finish").click();

  await expect(page.getByTestId("first-day").getByRole("heading", { name: "開始接單前，還有 3 件事要做" })).toBeVisible();
  expect(await unreadable(page)).toEqual([]);
  await expect(page.getByTestId("create-order-fab").filter({ visible: true })).toBeVisible();
  await expect.poll(() => filled(page)).toEqual(["next-phone-go"]);
  await page.getByTestId("phone-menu-button").click();
  const card = page.getByTestId("open-switch-phone");
  await expect(card).toContainText("尚未開始接單");
  await expect(card.getByTestId("open-switch-says")).toHaveText("請先填寫店舖電話，再加入項目，然後連接卡付款。");
});

test("a closed shop with no phone number: the owner reads why it cannot open and where the number goes, saves it, and opens (DAN-273)", async ({ page }) => {
  await ownerShop(page, "nonumber", { phone: false });
  await page.setViewportSize({ width: 320, height: 568 });
  const list = page.getByTestId("first-day");
  await expect(list.getByRole("heading", { name: "1 thing to do before you open" })).toBeVisible();
  await expect(page.getByTestId("closed-shop-overlay")).toHaveCount(0);
  await page.getByTestId("phone-menu-button").click();
  await expect(page.getByTestId("open-switch-phone").getByTestId("open-switch-says")).toHaveText("Add your phone number first.");
  await page.keyboard.press("Escape");
  await list.getByTestId("next-phone-go").click();
  const number = page.locator('[name="shop-details-phone"]');
  await expect(number).toBeFocused();
  await expect(number).toBeInViewport();
  await number.fill("01632 960123");
  await number.press("Enter");
  await expect(page.getByTestId("shop-details-status")).toHaveAttribute("role", "status");
  await page.goto("/shop/orders");
  await expect(list).toHaveCount(0);
  await page.getByTestId("closed-shop-overlay").getByRole("button", { name: "Open the shop" }).click();
  await expect(page.getByTestId("closed-shop-overlay")).toHaveCount(0);
});

test("an open shop that loses its number stays open and is asked for it on Orders; Open refused elsewhere says why (DAN-273)", async ({ page }) => {
  await ownerShop(page, "asknumber");
  const { ask } = await owner(page);
  await ask('mutation { updateShop(patch: { phone: "" }) { phone } }');
  await page.reload();
  await expect(page.getByTestId("open-switch-menu")).toHaveAttribute("data-open", "true");
  const left = page.getByTestId("first-day-left");
  await expect(left).toContainText("Customers can order now. One thing left: add your phone number. Customers call this number when something goes wrong with an order.");
  await expect(left.getByTestId("next-phone-go")).toHaveAttribute("href", "/shop/settings/shop#shop-details-phone");
  await expect(left.getByTestId("first-day-left-hide")).toHaveCount(0);

  // A page that does not know yet that the number went: the band's button says why the shop did not open.
  await changeAnswers(page, (text) => text.replace('"phoneNeeded":true', '"phoneNeeded":false'));
  await ask("mutation { setOpen(open: false) { open } }");
  await page.goto("/shop/menu");
  await page.getByTestId("closed-band-open").click();
  await expect(page.getByTestId("closed-band-problem")).toHaveText("Add the shop’s phone number in Settings before you open. Customers call it when something goes wrong with an order.");
});

test("a shop customers can order from has no list, and the end of its setup would call it ready", async ({ page }) => {
  await ownerShop(page, "firstready");
  await expect(page.getByTestId("open-switch-menu")).toHaveAttribute("data-open", "true");
  await expect(page.getByTestId("first-day")).toHaveCount(0);
  await expect(page.getByTestId("first-day-left")).toHaveCount(0);
  expect(await filled(page)).toEqual(["create-order"]);
});
