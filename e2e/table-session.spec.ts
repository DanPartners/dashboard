import { expect, test, type Browser, type Page } from "@playwright/test";
import { checkoutToPay, cloudGraphql, cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, orderingSite, tableService } from "./cloud-shop";

/*
 * A table's QR card (DAN-130), across the dashboard, the shop's local Dan
 * cloud and the ordering site. The first scan of a card opens the table and
 * the rest of the party join; the floor plan shows the phones at it. Printing
 * the bill stops new orders from phones until staff take orders again. Mark
 * paid closes the table and every phone at it goes back to the start. A new
 * key stops old links while the printed card keeps working. With "Staff open
 * each table" on, a phone waits until staff open the table. Settings,
 * Activity names each step.
 *
 * DAN_PICTURES=<folder> also saves pictures of each step there.
 */
test.skip(!cloudShopOn, cloudShopSkip);

const pictures = process.env.DAN_PICTURES ?? "";

async function picture(page: Page, name: string) {
  if (!pictures) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${pictures}/${name}.png` });
}

/** A guest's phone: a browser of its own, so each phone has its own tab. */
async function phone(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: pictures ? 2 : 1 });
  return context.newPage();
}

const tile = (page: Page, name: string) => page.locator(`[data-testid="floor-table"][data-table="${name}"]`);

const ONE = "t1111111111111111";
const TWO = "t2222222222222222";

test("a table's card opens the table, phones order there, the bill and Mark paid close it, a new key stops old links, and staff can open tables", async ({ page, browser }) => {
  test.setTimeout(300_000);
  if (pictures) await page.setViewportSize({ width: 1280, height: 900 });
  // The bill prints on this device; the print dialog is left out.
  await page.context().addInitScript(() => {
    window.print = () => undefined;
  });
  const shop = await makeCloudShop(page.request, "tables");
  await tableService(page.request, shop);
  await cloudGraphql(
    page.request,
    "mutation($p: FloorPlanInput!) { saveFloorPlan(plan: $p) { tables { id } } }",
    { p: { areas: [], tables: [{ id: ONE, name: "1", areaId: null }, { id: TWO, name: "2", areaId: null }] } },
    shop.token,
  );
  const codes = await cloudGraphql<{ tableCodes: { tableId: string; code: string }[] }>(page.request, "{ tableCodes { tableId code } }", {}, shop.token);
  const card = (id: string) => `${orderingSite(shop)}/t/${codes.tableCodes.find((entry) => entry.tableId === id)!.code}`;

  await openAsOwner(page, shop);
  await page.goto("/shop/floor");
  await expect(tile(page, "1")).toHaveAttribute("data-session", "none");
  await expect(tile(page, "1")).toHaveAttribute("data-busy", "false");

  // Ana scans table 1's card: the first scan opens the table, and her phone is at it.
  const ana = await phone(browser);
  await ana.goto(card(ONE));
  await expect(ana).toHaveURL(new RegExp(`\\?t=${ONE}&k=[0-9a-f]{64}$`));
  await expect(ana.getByTestId("ordering-for")).toHaveText(/Eat in · Table 1/);
  await expect(tile(page, "1")).toHaveAttribute("data-session", "open");
  await expect(tile(page, "1")).toHaveAttribute("data-busy", "true");
  await expect(tile(page, "1").getByTestId("floor-table-session")).toContainText("1 phone");
  await picture(ana, "1-phone-at-table");

  // Ben scans the same card and joins the party.
  const ben = await phone(browser);
  await ben.goto(card(ONE));
  await expect(ben).toHaveURL(new RegExp(`\\?t=${ONE}&k=[0-9a-f]{64}$`));
  await expect(ben.getByTestId("ordering-for")).toHaveText(/Eat in · Table 1/);
  const benAddress = ben.url();
  await expect(tile(page, "1").getByTestId("floor-table-session")).toContainText("2 phones");

  // Ana orders, to pay at the counter: the order is for table 1, sent with her phone's token.
  await ana.getByRole("button", { name: /^Add: 81 / }).click();
  await ana.getByTestId("basket-bar").click();
  await checkoutToPay(ana, "Ana", "at_shop");
  await ana.getByTestId("send-order").click();
  await expect(ana.getByTestId("order-table")).toContainText("1", { timeout: 10_000 });
  await expect(tile(page, "1").getByTestId("floor-table-total")).toBeVisible();
  await expect(tile(page, "1")).toHaveAttribute("data-to-pay", "true");
  await picture(page, "2-floor-plan-phones");

  // The table's menu says who opened it and how many phones are at it.
  await tile(page, "1").click();
  const menu = page.getByTestId("floor-menu");
  await menu.getByTestId("floor-details").click();
  await expect(menu.getByTestId("floor-menu-session")).toHaveAttribute("data-status", "open");
  await expect(menu.getByTestId("floor-menu-session")).toContainText(/Open to phones since \d{2}:\d{2} · 2 phones · opened by a guest’s scan/);
  await menu.getByTestId("floor-details-back").click();
  await expect(menu.getByTestId("floor-open-table")).toHaveCount(0);
  await picture(page, "3-table-menu");

  // The bill, printed here: the table is paying, and the phones order nothing new.
  await menu.getByTestId("floor-print-bill").click();
  await menu.getByTestId("floor-print-here").click();
  await expect(tile(page, "1")).toHaveAttribute("data-session", "paying");
  await expect(tile(page, "1").getByTestId("floor-table-session")).toHaveText("Paying");
  await menu.getByTestId("floor-details").click();
  await expect(menu.getByTestId("floor-menu-session")).toHaveText("Paying: phones order nothing new until you let them.");
  await menu.getByTestId("floor-details-back").click();
  await expect(ben.getByTestId("not-ordering")).toHaveAttribute("data-reason", "table_paying", { timeout: 10_000 });
  await picture(ben, "4-phone-paying");

  // Someone wants one more thing: staff take orders again.
  await menu.getByTestId("floor-reopen").click();
  await expect(menu.getByTestId("floor-menu-note")).toHaveText("Table 1 takes orders from phones again.");
  await expect(tile(page, "1")).toHaveAttribute("data-session", "open");
  await expect(ben.getByTestId("not-ordering")).toHaveCount(0, { timeout: 10_000 });

  // Mark paid: the order is still being made, so the table stays open (DAN-274). Staff close it, and the phones at it go back to the start.
  await menu.getByTestId("floor-mark-paid").click();
  await menu.getByTestId("floor-pay-yes").click();
  await expect(menu.getByTestId("floor-menu-note")).toHaveText("Table 1 is paid.");
  await expect(tile(page, "1")).toHaveAttribute("data-session", "open");
  await menu.getByTestId("floor-close-table").click();
  await menu.getByTestId("floor-close-yes").click();
  await expect(menu.getByTestId("floor-menu-note")).toHaveText("Table 1 is closed.");
  await expect(tile(page, "1")).toHaveAttribute("data-session", "none");
  await expect(ben.getByTestId("table-notice")).toHaveAttribute("data-notice", "closed", { timeout: 10_000 });
  await expect(ben.getByTestId("table-notice")).toContainText("This table is closed. Scan the code on your table to order again.");
  await expect(ben.getByTestId("ordering-for")).not.toContainText("Table 1");
  await picture(ben, "5-phone-table-closed");

  // A new key for table 1's card, with the keys so far.
  await menu.getByTestId("floor-new-key").click();
  await expect(menu.getByTestId("floor-key-entry")).toHaveCount(1);
  await expect(menu.getByTestId("floor-key-entry")).toHaveAttribute("data-current", "true");
  await menu.getByTestId("floor-key-yes").click();
  await expect(menu.getByTestId("floor-menu-note")).toHaveText("Table 1’s card has a new key.");
  await menu.getByTestId("floor-new-key").click();
  await expect(menu.getByTestId("floor-key-entry")).toHaveCount(2);
  // Newest first: key 2 is the card's now.
  await expect(menu.getByTestId("floor-key-entry").nth(0)).toHaveAttribute("data-current", "true");
  await expect(menu.getByTestId("floor-key-entry").nth(0)).toContainText(/^Key 2 · /);
  await expect(menu.getByTestId("floor-key-entry").nth(1)).toHaveAttribute("data-current", "false");
  await picture(page, "6-new-key");
  await menu.getByRole("button", { name: "Cancel" }).click();

  // A link to the old key, shared or screenshot, opens nothing; the printed card still does.
  const carl = await phone(browser);
  await carl.goto(benAddress);
  await expect(carl.getByTestId("table-notice")).toHaveAttribute("data-notice", "table_code_old", { timeout: 10_000 });
  await expect(carl.getByTestId("ordering-for")).not.toContainText("Table 1");
  await picture(carl, "7-phone-old-link");
  await carl.goto(card(ONE));
  await expect(carl.getByTestId("ordering-for")).toHaveText(/Eat in · Table 1/);
  await expect(tile(page, "1")).toHaveAttribute("data-session", "open");

  // Staff close the table by hand: Carl's phone goes back to the start.
  await menu.getByTestId("floor-close-table").click();
  await expect(menu.getByTestId("floor-close-confirm")).toContainText("Close table 1? Phones at it go back to the start. Its orders stay.");
  await menu.getByTestId("floor-close-yes").click();
  await expect(menu.getByTestId("floor-menu-note")).toHaveText("Table 1 is closed.");
  await expect(carl.getByTestId("table-notice")).toHaveAttribute("data-notice", "closed", { timeout: 10_000 });
  await page.keyboard.press("Escape");

  // Staff open each table: a phone that scans waits until they do.
  await page.goto("/shop/settings/ordering");
  const opening = page.getByTestId("table-opening");
  await expect(opening).toHaveAttribute("data-by", "guest");
  await opening.getByTestId("switch-staff-open").click();
  await expect(opening).toHaveAttribute("data-by", "staff");
  const dana = await phone(browser);
  await dana.goto(card(TWO));
  await expect(dana.getByTestId("table-waiting")).toBeVisible({ timeout: 10_000 });
  await picture(dana, "8-phone-waiting");
  await page.goto("/shop/floor");
  await expect(tile(page, "2")).toHaveAttribute("data-session", "none");
  await tile(page, "2").click();
  await menu.getByTestId("floor-details").click();
  await expect(menu.getByTestId("floor-menu-session")).toHaveText("Not open to phones.");
  await menu.getByTestId("floor-details-back").click();
  await menu.getByTestId("floor-open-table").click();
  await expect(menu.getByTestId("floor-menu-note")).toHaveText("Table 2 is open. Phones that scan its card join.");
  await dana.getByTestId("table-wait-retry").click();
  await expect(dana.getByTestId("ordering-for")).toHaveText(/Eat in · Table 2/, { timeout: 10_000 });
  await menu.getByTestId("floor-details").click();
  await expect(menu.getByTestId("floor-menu-session")).toContainText(/1 phone · opened by staff/);
  await picture(page, "9-opened-by-staff");

  // Settings, Activity says each step.
  await page.goto("/shop/settings/activity");
  const what = page.getByTestId("activity-what").filter({ visible: true });
  for (const [words, times] of [
    ["Opened a table · 2", 1],
    // Once when it had paid, as its food was still being made (DAN-274), and once with Carl at it.
    ["Closed a table · 1", 2],
    ["Gave a table’s card a new key · 1", 1],
    ["Set who opens a table · Staff open each table", 1],
    ["Put a table on paying · 1", 1],
    ["Let a table’s phones order again · 1", 1],
  ] as const) {
    await expect(what.filter({ hasText: words })).toHaveCount(times, { timeout: 15_000 });
  }
  // One line each: none by the call's own name beside it.
  for (const raw of ["Open table", "Close table", "Reissue table key", "Set table opening", "Set table paying"]) {
    await expect(what.filter({ hasText: new RegExp(`^${raw}$`) })).toHaveCount(0);
  }
  await picture(page, "10-activity");

  for (const guest of [ana, ben, carl, dana]) await guest.context().close();
});
