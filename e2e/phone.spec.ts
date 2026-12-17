import { expect, test, type Page } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, demoOn, demoSkip, openAsVisitor, ownerShop } from "./cloud-shop";

/**
 * The dashboard on a phone, used as an ordering device (RK, 1 Dec 2026:
 * DAN-78, DAN-80). No header; the corner holds the connection, focus mode
 * and full screen; the Orders page starts with one thin row and Create order
 * floats; a new order is two pages, and asks the customer nothing. The first
 * two on a demo shop, as its visitor (DAN-111); New order on a shop of the
 * spec's own, as its owner (e2e/cloud-shop.ts).
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

/** Nothing on the page is wider than the phone. */
async function expectFits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}

test("a phone has no header: the corner holds the connection, focus mode and full screen", async ({ page }) => {
  test.skip(!demoOn, demoSkip);
  await openAsVisitor(page);
  // The header went, to give the row to the page (DAN-78).
  await expect(page.locator("header.chrome-sm")).toHaveCount(0);
  const corner = page.getByTestId("corner-tools");
  const box = (await corner.boundingBox())!;
  expect(box.x + box.width).toBeGreaterThan(380);
  expect(box.y).toBeLessThan(16);
  // No wider than the room the page's titles leave for it (--corner, 9.5rem on a phone).
  expect(box.width).toBeLessThanOrEqual(152);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector("[data-testid='corner-tools']")!).getPropertyValue("--corner").trim())).toBe("9.5rem");
  await expect(corner.getByTestId("connection-status")).toContainText("Demo");
  // The page's title keeps clear of it.
  const title = (await page.getByRole("heading", { name: "Orders" }).boundingBox())!;
  expect(title.x + title.width).toBeLessThanOrEqual(box.x);
  await expectFits(page);

  // Focus mode is here, and nowhere else: not in the side menu, not in the phone's menu.
  await expect(page.getByTestId("focus-button")).toHaveCount(1);
  await corner.getByTestId("focus-button").click();
  await expect(page.getByTestId("focus-dialog")).toBeVisible();
  await page.keyboard.press("Escape");

  // Full screen is the browser's own: the button enters it, then leaves it.
  const full = corner.getByTestId("fullscreen-button");
  await expect(full).toHaveAttribute("aria-pressed", "false");
  await full.click();
  await expect(full).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  await full.click();
  await expect(full).toHaveAttribute("aria-pressed", "false");

  // Whose counter it is, now that no header says so: at the top of the menu behind the round button (DAN-152).
  await page.getByTestId("phone-menu-button").click();
  await expect(page.getByTestId("phone-menu-shop")).toContainText("Takoyaki Party");
  await expect(page.getByTestId("phone-menu-shop")).toContainText("Signed in as");
  // And the shop's ordering site, a press away (RK, 17 Dec 2026).
  await expect(page.getByTestId("phone-view-ordering-site")).toHaveAttribute("href", /\/demo$/);
  await expect(page.getByTestId("phone-view-ordering-site")).toHaveAttribute("target", "_blank");
});

test("on a phone the pages are behind a round button at the bottom left, each with its icon; New order is not among them", async ({ page }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  await ownerShop(page, "phone-menu");
  // No bar along the bottom (RK, 12 Dec 2026, DAN-152): the menu button, the chat and Create order float on one line.
  const button = page.getByTestId("phone-menu-button");
  const menu = page.getByTestId("phone-menu");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Dan" }).filter({ visible: true })).toHaveCount(0);
  const round = (await button.boundingBox())!;
  const fab = (await page.getByTestId("create-order-fab").filter({ visible: true }).boundingBox())!;
  expect(round.x).toBeLessThanOrEqual(16);
  expect(844 - (round.y + round.height)).toBeLessThanOrEqual(16);
  expect(fab.x + fab.width).toBeGreaterThan(370);
  expect(Math.round(fab.y)).toBe(Math.round(round.y));
  // The chat, where the build has it on, sits beside Create order on the same line.
  const chat = page.getByTestId("ai-open").filter({ visible: true });
  if (await chat.count()) {
    const beside = (await chat.boundingBox())!;
    expect(Math.round(beside.y)).toBe(Math.round(round.y));
    expect(beside.x + beside.width).toBeLessThanOrEqual(fab.x);
  }
  await expectFits(page);

  // Open: the shop and its Open switch, every page with its icon. The language and Sign out are in Settings (DAN-161).
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(button).toHaveAccessibleName("Hide the pages");
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId("phone-menu-shop")).toContainText("Signed in as");
  await expect(menu.getByTestId("open-switch-phone")).toBeVisible();
  const links = menu.getByRole("navigation", { name: "Dan" }).getByTestId("phone-menu-link");
  await expect(links.first()).toContainText("Orders");
  await expect(links.first()).toHaveAttribute("aria-current", "page");
  for (const name of ["Orders", "Menu", "Sales", "Settings"]) await expect(links.filter({ hasText: name })).toHaveCount(1);
  // Loyalty tagged Pro on every plan; no Bookings without table service (DAN-162).
  await expect(links.filter({ hasText: "Loyalty" }).getByTestId("nav-pro")).toHaveText("ProDan Pro");
  await expect(links.filter({ hasText: "Bookings" })).toHaveCount(0);
  const count = await links.count();
  for (let index = 0; index < count; index++) await expect(links.nth(index).locator("svg").first()).toBeVisible();
  await expect(menu.getByRole("link", { name: /New order/ })).toHaveCount(0);
  await expect(menu.getByTestId("sign-out")).toHaveCount(0);
  await expect(menu.getByTestId("language-toggle")).toHaveCount(0);
  // It opens up from the button, inside the screen.
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(8);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(round.y);
  await expectFits(page);

  // Escape closes it, and the focus goes back to the button.
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();
  // A tap on the shade closes it too.
  await button.click();
  await expect(menu).toBeVisible();
  await page.getByTestId("phone-menu-shade").click({ position: { x: 300, y: 100 } });
  await expect(menu).toBeHidden();

  // A page chosen: it opens, the menu shuts, and the page is the one lit.
  await button.click();
  await links.filter({ hasText: "Menu" }).click();
  await expect(page).toHaveURL(/\/shop\/menu$/);
  await expect(menu).toBeHidden();
  await button.click();
  await expect(links.filter({ hasText: "Menu" })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");

  // The menu button stays on New order, above the order bar along the foot, clear of its button.
  await page.goto("/shop/orders/new");
  await page.locator("[data-testid='menu-picker-dish']").filter({ visible: true }).first().click();
  const bar = (await page.getByTestId("order-bar").filter({ visible: true }).boundingBox())!;
  const above = (await button.boundingBox())!;
  expect(Math.round(bar.y + bar.height)).toBe(844);
  expect(above.y + above.height).toBeLessThanOrEqual(bar.y);
});

test("on a phone the Orders page starts with one thin row; a demo's visitor has no Create order", async ({ page }) => {
  test.skip(!demoOn, demoSkip);
  await openAsVisitor(page);
  // Board or List as two icons, then the board's columns, each a name and its count on one line (DAN-80).
  const row = page.getByTestId("orders-row");
  // One line: every button's middle at the same height (a switch's segments sit 2px in, on its track, DAN-113).
  const places = await row.getByRole("button").evaluateAll((buttons) =>
    buttons.map((button) => ({ middle: Math.round(button.getBoundingClientRect().top + button.getBoundingClientRect().height / 2), height: Math.round(button.getBoundingClientRect().height) })),
  );
  expect(places.length).toBeGreaterThanOrEqual(6);
  expect(new Set(places.map((place) => place.middle)).size).toBe(1);
  expect(Math.max(...places.map((place) => place.height))).toBeLessThanOrEqual(46);
  await expect(page.getByTestId("orders-layout-icon-board")).toHaveAttribute("aria-pressed", "true");
  await expect(row.getByTestId("column-tab").first()).toHaveText(/^New\s*\d+$/);
  // The words, the button in the row and the column's heading are the tablet's and the desktop's.
  await expect(page.getByTestId("orders-layout-board")).toBeHidden();
  await expect(page.getByTestId("create-order")).toBeHidden();
  await expect(page.locator("main section h2").filter({ visible: true })).toHaveCount(0);

  // A tab shows its column; the last one comes into view when chosen.
  const preparing = row.getByTestId("column-tab").filter({ hasText: "Preparing" });
  await preparing.click();
  await expect(preparing).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("section[data-column='preparing']")).toBeVisible();
  await expect(page.locator("section[data-column='new']")).toBeHidden();
  const last = row.getByTestId("column-tab").last();
  await last.click();
  await expect(last).toBeInViewport({ ratio: 0.98 });
  await expectFits(page);

  // The list, by its icon; the two icons stay above it.
  await page.getByTestId("orders-layout-icon-list").click();
  await expect(page.locator("[data-orders-layout='list']")).toBeVisible();
  await expect(page.getByTestId("orders-layout-icon-list")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("orders-layout-icon-board").click();

  // New order is the owner's (DAN-111): no floating Create order. The phone's menu never has it (DAN-152).
  await expect(page.getByTestId("create-order-fab")).toHaveCount(0);
  await page.getByTestId("phone-menu-button").click();
  await expect(page.getByTestId("phone-menu").getByRole("link", { name: /New order/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("on a phone Create order floats, and a new order is two pages: Eat in or Takeaway, the table optional, the customer asked nothing", async ({ page }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(120_000);
  await ownerShop(page, "phone");
  // Create order floats at the bottom right, level with the menu button at the bottom left (DAN-152).
  const fab = (await page.getByTestId("create-order-fab").filter({ visible: true }).boundingBox())!;
  const round = (await page.getByTestId("phone-menu-button").boundingBox())!;
  expect(fab.x + fab.width).toBeGreaterThan(370);
  expect(Math.round(fab.y)).toBe(Math.round(round.y));
  expect(844 - (fab.y + fab.height)).toBeLessThanOrEqual(16);
  // Table service switched on beside collection (DAN-143): a manual order takes eating in at a table (DAN-91).
  await page.goto("/shop/settings/ordering");
  await page.getByTestId("switch-table").filter({ visible: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).filter({ visible: true }).click();
  await expect(page.getByTestId("ordering-message").filter({ visible: true })).toContainText("Saved.");
  await page.goto("/shop/orders");
  await page.getByTestId("create-order-fab").filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/shop\/orders\/new/);
  // A phone keeps one section a page (DAN-77); the till screen is the tablet's and the desktop's (DAN-82).
  const screen = page.getByTestId("create-order").filter({ visible: true });
  await expect(screen).not.toHaveAttribute("data-layout", "till");
  const step = page.getByTestId("step").filter({ visible: true });
  await expect(step).toHaveAttribute("data-step", "items");
  await expect(page.getByTestId("step-place").filter({ visible: true })).toContainText("1 of 2");
  await expect(page.locator("main h1").filter({ visible: true })).toHaveCount(1);

  // A shop that serves tables takes Eat in or Takeaway, and nothing else; the table goes with the items (DAN-78).
  const kind = page.getByTestId("order-kind").filter({ visible: true });
  await expect(kind.getByRole("button")).toHaveText(["Eat in", "Takeaway"]);
  await expect(kind).toHaveAttribute("data-kind", "eat_in");
  await expect(page.getByTestId("order-table").filter({ visible: true })).toHaveAttribute("placeholder", "Optional");
  // On a phone the menu is a list, with the way on always in reach.
  await expect(page.locator("[data-testid='menu-picker'][data-shape='list']").filter({ visible: true })).toBeVisible();
  await expect(page.getByTestId("step-next").filter({ visible: true })).toBeDisabled();
  await page.locator("[data-testid='menu-picker-dish'][data-number='81']").filter({ visible: true }).click();
  await expect(page.getByTestId("order-bar-total").filter({ visible: true })).not.toHaveText("£0.00");
  await expectFits(page);

  // With the table left empty, the next page is the bill. Nobody is asked for a name or number.
  await page.getByTestId("step-next").filter({ visible: true }).click();
  await expect(step).toHaveAttribute("data-step", "pay");
  await expect(page.getByTestId("step-place").filter({ visible: true })).toContainText("2 of 2");
  await expect(page.getByTestId("order-name")).toHaveCount(0);
  await expect(page.getByTestId("order-add-note").filter({ visible: true })).toBeVisible();
  await expect(page.getByTestId("slip-line").filter({ visible: true })).toHaveCount(1);
  await expectFits(page);
  // The browser's back goes to the items, with the order kept.
  await page.goBack();
  await expect(step).toHaveAttribute("data-step", "items");
  await page.getByTestId("step-next").filter({ visible: true }).click();
  await expect(page.getByTestId("slip-line").filter({ visible: true })).toHaveCount(1);

  // A table that pays at the end: placed to pay (DAN-75).
  await page.getByTestId("pay-later").filter({ visible: true }).click();
  const sent = page.getByTestId("order-sent").filter({ visible: true });
  await expect(sent).toContainText("Order placed");
  await expect(sent.getByTestId("order-sent-payment")).toHaveText("To pay");
  // Clear of the corner tools.
  const words = (await sent.locator("p").first().boundingBox())!;
  const corner = (await page.getByTestId("corner-tools").boundingBox())!;
  expect(words.y).toBeGreaterThanOrEqual(corner.y + corner.height);

  // The next order, a takeaway: no table is asked.
  await sent.getByTestId("create-another").click();
  await expect(step).toHaveAttribute("data-step", "items");
  await page.getByTestId("kind-collection").filter({ visible: true }).click();
  await expect(page.getByTestId("order-table")).toHaveCount(0);
});
