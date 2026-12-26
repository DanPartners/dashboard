import { expect, test, type Page } from "@playwright/test";
import { cloudCommand, cloudGraphql, cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, tableService, type CloudShop } from "./cloud-shop";

/*
 * Table bookings (DAN-157), on Dan Pro with table service on: staff take a
 * phone booking on the Bookings page, Dan picks the table with the fewest
 * seats that fits, and the day list shows it with the day's totals. Against
 * the shop's local Dan cloud.
 *
 * DAN_PICTURES=<folder> also saves pictures of each step there.
 */
test.skip(!cloudShopOn, cloudShopSkip);
// Waiting for the running cloud to read the shop's move to Dan Pro takes up to a minute and a half.
test.describe.configure({ timeout: 180_000 });

const pictures = process.env.DAN_PICTURES ?? "";

async function picture(page: Page, name: string) {
  if (!pictures) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${pictures}/${name}.png` });
}

const PLAN = {
  areas: [{ id: "inside", name: "Inside" }],
  tables: [
    { id: "t1", name: "T1", areaId: "inside", seats: 2 },
    { id: "t2", name: "T2", areaId: "inside", seats: 4 },
    { id: "t3", name: "T3", areaId: "inside", seats: 6 },
  ],
  withSeats: true,
};

/** A Dan Pro shop with table service on and a plan whose tables have seats, open on the Bookings page. */
async function bookingShop(page: Page, label: string): Promise<CloudShop> {
  const shop = await makeCloudShop(page.request, label);
  await tableService(page.request, shop);
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  await cloudGraphql(page.request, "mutation($p: FloorPlanInput!) { saveFloorPlan(plan: $p) { areas { id } } }", { p: PLAN }, shop.token);
  await openAsOwner(page, shop);
  await page.goto("/shop/bookings");
  // The running cloud reads the new plan within a minute or so.
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("bookings-day")).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  return shop;
}

test("staff take a phone booking, Dan picks the table, and the day list shows it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await bookingShop(page, "book");
  await expect(page.getByTestId("booking-row")).toHaveCount(0);
  await expect(page.getByTestId("bookings-totals")).toHaveText("0 bookings · 0 guests");

  // Tomorrow, so the time is still to come whenever the test runs.
  await page.getByTestId("bookings-next").click();
  await page.getByTestId("booking-new").click();
  const form = page.getByTestId("booking-form");
  await form.getByTestId("booking-name").fill("Ada Lovelace");
  await form.getByTestId("booking-phone").fill("07700 900123");
  await form.getByTestId("booking-party").selectOption("3");
  await form.getByTestId("booking-time").selectOption("19:00");
  // T1 has 2 seats; T2 is the smallest table that fits 3.
  await expect(form.getByTestId("booking-pick")).toContainText("T2");
  await picture(page, "booking-new");
  await form.getByTestId("booking-save").click();
  await expect(form).toBeHidden();

  const row = page.getByTestId("booking-row");
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute("data-state", "booked");
  await expect(row).toContainText("19:00");
  await expect(row).toContainText("Ada Lovelace");
  await expect(row).toContainText("T2");
  await expect(page.getByTestId("bookings-totals")).toHaveText("1 booking · 3 guests");
  await picture(page, "bookings-day");
});

test("a walk-in is seated and moved, a booking is cancelled with a reason, and the owner sets online booking hours", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await bookingShop(page, "bookmore");

  // A party of two walks in: Dan seats them at T1, the smallest free table.
  await page.getByTestId("booking-walk-in").click();
  await page.getByTestId("walk-in-form").getByTestId("walk-in-party").selectOption("2");
  await page.getByTestId("walk-in-save").click();
  const walkIn = page.getByTestId("booking-row");
  await expect(walkIn).toHaveCount(1);
  await expect(walkIn).toHaveAttribute("data-state", "seated");
  await expect(walkIn).toContainText("T1");

  // They want the window: move them to T3.
  await walkIn.getByRole("button").click();
  const menu = page.getByTestId("booking-menu");
  await expect(menu).toBeVisible();
  await menu.getByTestId("booking-move").click();
  await menu.locator('[data-testid="booking-move-table"][data-table="t3"]').click();
  await expect(menu).toBeHidden();
  await expect(walkIn).toContainText("T3");

  // A phone booking for tomorrow, then the kitchen cannot open: cancel it with a reason.
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await cloudGraphql(
    page.request,
    "mutation($i: BookingInput!) { makeBooking(input: $i) { id } }",
    { i: { name: "Grace Hopper", phone: "07700 900456", party: 4, start: `${tomorrow}T19:00:00Z` } },
    shop.token,
  );
  await page.getByTestId("bookings-next").click();
  const booked = page.locator('[data-testid="booking-row"][data-state="booked"]');
  await expect(booked).toContainText("Grace Hopper");
  await booked.getByRole("button").click();
  await menu.getByTestId("booking-cancel").click();
  await menu.getByTestId("booking-cancel-reason").fill("The kitchen is closed for repairs");
  await picture(page, "booking-cancel");
  await menu.getByTestId("booking-cancel-confirm").click();
  await expect(menu).toBeHidden();
  await expect(page.locator('[data-testid="booking-row"][data-state="cancelled"]')).toContainText("Grace Hopper");
  await expect(page.getByTestId("bookings-totals")).toHaveText("0 bookings · 0 guests");

  // Settings, Bookings: online on says hours are missing until a period is added.
  await page.goto("/shop/settings/bookings");
  const settings = page.getByTestId("booking-settings");
  await expect(settings).toHaveAttribute("data-state", "open");
  await settings.getByTestId("bookings-online").click();
  await expect(settings.locator('[data-testid="booking-settings-problem"][data-problem="no_hours"]')).toBeVisible();
  await settings.locator('[data-testid="bookings-weekday"][data-weekday="5"]').getByTestId("bookings-hours-add").click();
  await expect(settings.locator('[data-testid="bookings-weekday"][data-weekday="5"]').getByTestId("bookings-period")).toHaveAttribute("data-from", "17:00");
  await expect(settings.getByTestId("booking-settings-problem")).toHaveCount(0);
  await expect(settings.getByTestId("booking-settings-note")).toHaveText("Saved.");
  await picture(page, "settings-bookings");
});

test("the floor plan shows the next booking and seats it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await bookingShop(page, "tile");
  // On the quarter hour, a quarter to half an hour from now: inside the two hours a tile looks ahead.
  const quarter = 15 * 60 * 1000;
  const start = new Date(Math.ceil(Date.now() / quarter) * quarter + quarter);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(start);
  const book = (name: string, phone: string, party: number) =>
    cloudGraphql(page.request, "mutation($i: BookingInput!) { makeBooking(input: $i) { id } }", { i: { name, phone, party, start: start.toISOString() } }, shop.token);
  // Dan picks T2 for 3 and T3 for 5.
  await book("Mary Somerville", "07700 900789", 3);
  await book("Alan Turing", "07700 900321", 5);

  await page.goto("/shop/floor");
  const tile = (name: string) => page.locator(`[data-testid="floor-table"][data-table="${name}"]`);
  await expect(tile("T2")).toHaveAttribute("data-busy", "false");
  await expect(tile("T2").getByTestId("floor-table-booking")).toHaveText(`Booked ${time} · 3`);
  await expect(tile("T1").getByTestId("floor-table-booking")).toHaveCount(0);

  // A busy table keeps its booking as a badge with the time.
  await tile("T3").click();
  await page.getByTestId("floor-menu").getByTestId("floor-open-table").click();
  await expect(tile("T3")).toHaveAttribute("data-busy", "true");
  await expect(tile("T3").getByTestId("floor-table-booking")).toContainText(time);
  await picture(page, "floor-bookings");

  // The table's menu lists its bookings today; one opens the booking, and Seat opens the table.
  await tile("T2").click();
  const row = page.getByTestId("floor-menu").getByTestId("floor-menu-booking");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Mary Somerville");
  await picture(page, "floor-menu-bookings");
  await row.click();
  const menu = page.getByTestId("booking-menu");
  await menu.getByTestId("booking-seat").click();
  await expect(menu).toBeHidden();
  await expect(tile("T2")).toHaveAttribute("data-busy", "true");
  await expect(tile("T2").getByTestId("floor-table-booking")).toHaveCount(0);
});

test("with table service off, a booking to come is seated without opening its table, and Change is not offered", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await bookingShop(page, "tableoff");
  // In a quarter of an hour or two, so the booking is still to come and can be seated: the cloud seats one on its own day, or from two hours before its start. Dan picks T2 for 3.
  const quarter = 15 * 60 * 1000;
  const start = new Date(Math.ceil(Date.now() / quarter) * quarter + quarter);
  const londonDay = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(date);
  await cloudGraphql(
    page.request,
    "mutation($i: BookingInput!) { makeBooking(input: $i) { id } }",
    { i: { name: "Katherine Johnson", phone: "07700 900654", party: 3, start: start.toISOString() } },
    shop.token,
  );
  await tableService(page.request, shop, false);
  await page.reload();
  await expect(page.getByTestId("bookings-table-off")).toBeVisible();
  // Just before midnight it is tomorrow's.
  if (londonDay(start) !== londonDay(new Date())) await page.getByTestId("bookings-next").click();
  const row = page.getByTestId("booking-row");
  await expect(row).toContainText("Katherine Johnson");
  await expect(row).toContainText("T2");

  // Seat, Move and Cancel still work; Change, which the cloud refuses with table service off, is not offered (DAN-169).
  await row.getByRole("button").click();
  const menu = page.getByTestId("booking-menu");
  await expect(menu.getByTestId("booking-seat")).toBeVisible();
  await expect(menu.getByTestId("booking-move")).toBeVisible();
  await expect(menu.getByTestId("booking-cancel")).toBeVisible();
  await expect(menu.getByTestId("booking-change")).toHaveCount(0);
  await picture(page, "booking-menu-table-off");
  await menu.getByTestId("booking-seat").click();
  await expect(menu).toBeHidden();
  await expect(row).toHaveAttribute("data-state", "seated");

  // Table service back on: T2 is free, so no table opened while it was off.
  await tableService(page.request, shop);
  await page.goto("/shop/floor");
  await expect(page.locator('[data-testid="floor-table"][data-table="T2"]')).toHaveAttribute("data-busy", "false");
});
