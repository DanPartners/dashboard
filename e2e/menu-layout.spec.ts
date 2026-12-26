import { expect, test, type Page } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, openAsVisitor } from "./cloud-shop";

/**
 * The Menu page's layout (RK, 20 Dec 2026, DAN-177), on a shop of the test's
 * own in a local Dan cloud (e2e/cloud-shop.ts): the page takes the whole
 * width, the items are the main column, and Charges and discounts and Promo
 * codes are cards in a rail beside it. A card opens showing what is set, with
 * an Edit button; Edit turns the card into its editor, and Save or Cancel
 * turns it back. On a narrower screen the rail sits under the items.
 * Promo codes on Dan Pro are in e2e/promo-codes.spec.ts.
 *
 * The categories are tabs over the items (RK, 21 Dec 2026, DAN-185): All
 * first, which lists the whole menu under each category's name, then one tab
 * for each category.
 */
test.skip(!cloudShopOn, cloudShopSkip);

const box = async (page: Page, id: string) => (await page.getByTestId(id).filter({ visible: true }).boundingBox())!;

/** The space between the rail's two cards: they are apart, never touching. */
async function cardsApart(page: Page) {
  const charges = await box(page, "addons-section");
  const codes = await box(page, "promo-codes");
  expect(codes.y - (charges.y + charges.height)).toBeGreaterThanOrEqual(12);
}

async function openMenu(page: Page) {
  await page.getByRole("link", { name: /^Menu/ }).first().click();
  await expect(page.getByRole("heading", { name: "Menu", exact: true })).toBeVisible();
}

test("the Menu page is the items beside a rail of two cards, each showing what is set until Edit is pressed", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await makeCloudShop(page.request, "menu-layout");
  await openAsOwner(page, shop);
  await openMenu(page);

  // The page is as wide as the room it is given: no narrower column down the left.
  const whole = await box(page, "menu-page");
  const room = await page
    .locator("main")
    .filter({ visible: true })
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return element.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    });
  expect(Math.abs(whole.width - room)).toBeLessThan(2);
  // Main and rail, side by side, from one edge of the page to the other.
  const main = await box(page, "menu-main");
  const rail = await box(page, "menu-rail");
  expect(Math.abs(main.x - whole.x)).toBeLessThan(2);
  expect(rail.x).toBeGreaterThanOrEqual(main.x + main.width);
  expect(Math.abs(rail.y - main.y)).toBeLessThan(2);
  expect(Math.abs(rail.x + rail.width - (whole.x + whole.width))).toBeLessThan(2);
  // The items have the greater share.
  expect(main.width).toBeGreaterThan(rail.width);
  await cardsApart(page);
  // The items are in the main column, the two cards in the rail, in that order.
  await expect(page.getByTestId("menu-main").getByTestId("menu-categories")).toBeVisible();
  await expect(page.getByTestId("menu-rail").locator("section")).toHaveCount(2);
  await expect(page.getByTestId("menu-rail").locator("section h2")).toHaveText(["Charges and discounts", /Promo codes/]);

  // Charges and discounts opens showing what is set: nothing yet, and an Edit button. No fields.
  const charges = page.getByTestId("addons-section");
  await expect(charges).toHaveAttribute("data-mode", "view");
  await expect(charges.getByTestId("addons-none")).toHaveText("No charges or discounts yet.");
  await expect(charges.locator("input, select")).toHaveCount(0);
  await expect(charges.getByTestId("addons-save")).toHaveCount(0);

  // Edit turns the card into its editor; Cancel asks before it lets go of what was typed, and turns it back with nothing kept.
  await charges.getByTestId("addons-edit").click();
  await expect(charges).toHaveAttribute("data-mode", "edit");
  await expect(charges.getByTestId("addons-edit")).toHaveCount(0);
  await charges.getByTestId("addons-add").click();
  await charges.locator('input[name="addon-name"]').fill("Not kept");
  await charges.locator('input[name="addon-amount"]').fill("1");
  await charges.getByTestId("addons-cancel").click();
  await page.getByTestId("leave-go").click();
  await expect(charges).toHaveAttribute("data-mode", "view");
  await expect(charges.getByTestId("addon-line")).toHaveCount(0);
  await expect(charges.getByTestId("addons-none")).toBeVisible();

  // Edit again, and Save: the card turns back and shows each one's name, amount and how it is used.
  await charges.getByTestId("addons-edit").click();
  // What was typed and cancelled is gone.
  await expect(charges.getByTestId("addon-row")).toHaveCount(0);
  await charges.getByTestId("addons-add").click();
  const first = charges.getByTestId("addon-row").last();
  await first.locator('input[name="addon-name"]').fill("Service charge");
  await first.locator('input[name="addon-name-zh"]').fill("服務費");
  await first.locator('select[name="addon-kind"]').selectOption("percent");
  await first.locator('input[name="addon-amount"]').fill("10");
  await first.locator('input[name="addon-required"]').check();
  await charges.getByTestId("addons-add").click();
  const second = charges.getByTestId("addon-row").last();
  await second.locator('input[name="addon-name"]').fill("Web offer");
  await second.locator('select[name="addon-direction"]').selectOption("minus");
  await second.locator('input[name="addon-amount"]').fill("0.50");
  await second.locator('input[name="addon-auto"]').check();
  await second.locator('select[name="addon-channels"]').selectOption("online");
  // In the rail the editor's fields are one under another, not squeezed two to a row.
  const name = (await first.locator('input[name="addon-name"]').boundingBox())!;
  const nameZh = (await first.locator('input[name="addon-name-zh"]').boundingBox())!;
  expect(nameZh.y).toBeGreaterThan(name.y + name.height - 1);
  await charges.getByTestId("addons-save").click();
  await expect(charges).toHaveAttribute("data-mode", "view");
  await expect(charges.getByTestId("addons-status")).toHaveText("Saved.");
  await expect(charges.getByTestId("addon-line")).toHaveCount(2);
  await expect(charges.getByTestId("addon-line-name")).toHaveText(["Service charge 服務費", "Web offer"]);
  await expect(charges.getByTestId("addon-line-amount")).toHaveText(["+10%", "−£0.50"]);
  await expect(charges.getByTestId("addon-line-notes")).toHaveText(["Required", "Ticked by default · Online orders only"]);
  await expect(charges.locator("input, select")).toHaveCount(0);
  // The editor opens on what is saved.
  await charges.getByTestId("addons-edit").click();
  await expect(charges.getByTestId("addon-row")).toHaveCount(2);
  await charges.getByTestId("addons-cancel").click();

  // Promo codes on Dan Basic: locked, with no Edit.
  const promo = page.getByTestId("promo-codes");
  await expect(promo).toHaveAttribute("data-state", "locked");
  await expect(promo.getByTestId("promo-edit")).toHaveCount(0);

  // A narrower screen: the rail sits under the items, at the same left edge.
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(async () => {
    const narrowMain = await box(page, "menu-main");
    const narrowRail = await box(page, "menu-rail");
    expect(narrowRail.y).toBeGreaterThanOrEqual(narrowMain.y + narrowMain.height);
    expect(Math.abs(narrowRail.x - narrowMain.x)).toBeLessThan(2);
  }).toPass({ timeout: 5000 });

  // A phone: the same, and nothing wider than the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(async () => {
    const phoneMain = await box(page, "menu-main");
    const phoneRail = await box(page, "menu-rail");
    expect(phoneRail.y).toBeGreaterThanOrEqual(phoneMain.y + phoneMain.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }).toPass({ timeout: 5000 });
});

test("a demo's visitor sees the two cards as they stand, with Edit switched off", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openAsVisitor(page);
  await openMenu(page);
  const main = await box(page, "menu-main");
  const rail = await box(page, "menu-rail");
  expect(rail.x).toBeGreaterThanOrEqual(main.x + main.width);
  const charges = page.getByTestId("addons-section");
  await expect(charges).toHaveAttribute("data-mode", "view");
  await expect(charges.getByTestId("addons-edit")).toBeDisabled();
  await cardsApart(page);
});

test("the categories are tabs over the items: All first, listing the whole menu, then one for each category", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await makeCloudShop(page.request, "menu-tabs");
  await openAsOwner(page, shop);
  await openMenu(page);

  const tabs = page.getByTestId("menu-categories").filter({ visible: true });
  const tab = (name: RegExp) => tabs.getByRole("button", { name });
  const sections = page.getByTestId("menu-section").filter({ visible: true });
  const rows = page.getByTestId("menu-row-open").filter({ visible: true });
  // All is first and is the one open; then the categories in the menu's order.
  await expect(tabs.getByRole("button")).toHaveText(["All", "Appetisers小食", "Beef牛", "Rice飯"]);
  await expect(page.getByTestId("menu-tab-all")).toHaveAttribute("aria-pressed", "true");
  // All lists every item, under its category's name.
  await expect(sections).toHaveCount(3);
  await expect(sections.getByRole("heading")).toHaveText(["Appetisers小食", "Beef牛", "Rice飯"]);
  await expect(rows).toHaveCount(6);
  await expect(sections.nth(2).getByTestId("menu-row-open")).toHaveCount(2);
  // The tabs sit straight on top of the items: nothing between them.
  const strip = (await tabs.boundingBox())!;
  const first = (await sections.first().boundingBox())!;
  expect(first.y - (strip.y + strip.height)).toBeGreaterThanOrEqual(0);
  expect(first.y - (strip.y + strip.height)).toBeLessThan(16);
  // The open tab is marked with more than its words' colour: it is raised, which the others are not (DAN-191).
  const lift = (locator: typeof tabs) => locator.evaluate((element) => ({ fill: getComputedStyle(element).backgroundColor, shadow: getComputedStyle(element).boxShadow }));
  const [open, shut] = [await lift(page.getByTestId("menu-tab-all")), await lift(tab(/^Rice/))];
  expect(open.fill).not.toBe(shut.fill);
  expect(open.shadow).not.toBe(shut.shadow);

  // A category's tab lists that category alone, with no heading over it.
  await tab(/^Rice/).click();
  await expect(tab(/^Rice/)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("menu-tab-all")).toHaveAttribute("aria-pressed", "false");
  await expect(sections).toHaveCount(1);
  await expect(sections.getByRole("heading")).toHaveCount(0);
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Boiled rice");
  // A new item made from a category's tab starts in that category.
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page.getByTestId("dish-form").locator('select[name="dish-category"] option:checked')).toHaveText(/Rice/);
  await page.getByTestId("dish-form").getByRole("button", { name: "Cancel" }).click();

  // Back to All: the whole menu again. A new item made from All starts in the first category.
  await page.getByTestId("menu-tab-all").click();
  await expect(rows).toHaveCount(6);
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page.getByTestId("dish-form").locator('select[name="dish-category"] option:checked')).toHaveText(/Appetisers/);
  await page.getByTestId("dish-form").getByRole("button", { name: "Cancel" }).click();

  // A phone: the tabs are one row that scrolls, and the page is no wider than the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(async () => {
    const tops = await tabs.getByRole("button").evaluateAll((buttons) => buttons.map((button) => Math.round(button.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }).toPass({ timeout: 5000 });
  await expect(rows).toHaveCount(6);
});
