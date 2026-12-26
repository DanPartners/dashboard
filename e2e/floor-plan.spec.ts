import { expect, test, type Page } from "@playwright/test";
import { cloudGraphql, cloudShopOn, cloudShopSkip, counterOrder, makeCloudShop, moveTo, openAsOwner, tableOrder, tableService } from "./cloud-shop";

/*
 * The floor plan (DAN-81): a page in the menu while table service is on
 * (DAN-155). An old link with it off says where to switch it on. With it on:
 * The owner lists the tables, in areas. Tabs switch areas. Tapping a table
 * opens a small menu beside it: the open orders, a new order for it, Mark
 * paid, Move (the other tables are outlined; tap one) and Print the bill.
 * The collection orders and a live bar stay. Against the shop's local Dan cloud.
 */
test.skip(!cloudShopOn, cloudShopSkip);

const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`;

/** What this page has printed through the browser: a table's bill, with its orders and what is to pay. */
function recordPrints() {
  const printed: string[] = [];
  Object.defineProperty(window, "__printed", { value: printed });
  window.print = () => {
    const ticket = document.getElementById("print-ticket");
    const orders = ticket?.querySelectorAll('[data-testid="ticket-order"]').length ?? 0;
    const toPay = ticket?.querySelector('[data-testid="ticket-to-pay"]')?.textContent ?? "";
    printed.push(ticket?.dataset.bill ? `bill ${ticket.dataset.bill} · ${orders} orders · ${toPay}` : `order ${ticket?.dataset.order}`);
  };
}
const printed = (page: Page) => page.evaluate(() => ((window as unknown as { __printed: string[] }).__printed ?? []).slice());

const tile = (page: Page, name: string) => page.locator(`[data-testid="floor-table"][data-table="${name}"]`);

test("the owner lays out the tables; each shows how it is doing live, with its orders, Mark paid, Move and the bill", async ({ context }) => {
  test.setTimeout(180_000);
  await context.addInitScript(recordPrints);
  const page = await context.newPage();
  const shop = await makeCloudShop(page.request, "floor");
  await openAsOwner(page, shop);

  // Floor plan is in the menu only while table service is on (DAN-155). An old
  // link to the page says where to switch it on.
  const link = page.locator('aside a[href="/shop/floor"]');
  await expect(page.locator('aside a[href="/shop/orders"]').filter({ hasText: "Orders" })).toBeVisible();
  await expect(link).toHaveCount(0);
  await page.goto("/shop/floor");
  await expect(page.getByTestId("floor-need-tables")).toContainText("The floor plan is for table service, which this kind of shop does not use.");
  await page.getByRole("link", { name: /^Orders/ }).first().click();
  await tableService(page.request, shop);
  await page.reload();
  await expect(link).toHaveText(/Floor plan/);
  await link.click();
  await expect(page.getByRole("heading", { name: "Floor plan", exact: true })).toBeVisible();

  // Empty: the owner starts it.
  await expect(page.getByTestId("floor-empty")).toContainText("No tables on the floor plan yet.");
  await page.getByTestId("floor-start").click();
  const editor = page.getByTestId("floor-editor");
  await editor.getByTestId("floor-add-area").click();
  await editor.getByTestId("floor-area-name").nth(0).fill("Inside");
  await editor.getByTestId("floor-tables-input").fill("1-4");
  await editor.getByTestId("floor-tables-add").click();
  await editor.getByTestId("floor-add-area").click();
  await editor.getByTestId("floor-area-name").nth(1).fill("Outside");
  await editor.getByTestId("floor-tables-input").fill("5, 6, 3");
  await editor.getByTestId("floor-tables-add").click();
  await expect(editor.getByTestId("floor-tables-note")).toHaveText("Already on the floor plan: 3.");
  await expect(editor.getByTestId("floor-table-row")).toHaveCount(6);
  await editor.getByTestId("floor-save").click();
  await expect(page.getByTestId("floor-editor")).toHaveCount(0);
  const areas = page.getByTestId("floor-area");
  await expect(areas).toHaveCount(2);
  await expect(areas.nth(0)).toHaveAttribute("aria-label", "Inside");
  await expect(areas.nth(0).getByTestId("floor-table")).toHaveCount(4);
  await expect(areas.nth(1).getByTestId("floor-table")).toHaveCount(2);
  await expect(page.locator('[data-testid="floor-table"][data-busy="true"]')).toHaveCount(0);

  // Orders come in: two at table 2 (one to pay at the end), one at 5 to pay, one at 9 (not on the plan), one to collect.
  const due = await tableOrder(page.request, shop, "2", "later");
  const paid = await tableOrder(page.request, shop, "2", "paid", [{ number: 81, qty: 2 }]);
  const five = await tableOrder(page.request, shop, "5", "later");
  await tableOrder(page.request, shop, "9", "paid");
  const collection = await counterOrder(page.request, shop, { name: "Amy", pay: "paid" });
  await expect(tile(page, "2")).toHaveAttribute("data-busy", "true");
  // What is still to pay stands in the total's place (DAN-211, text 32).
  await expect(tile(page, "2").getByTestId("floor-table-total")).toHaveText(pounds(due.totalPence));
  await expect(tile(page, "2")).toHaveAttribute("data-to-pay", "true");
  await expect(tile(page, "2").getByTestId("floor-table-state")).toHaveText(/^Busy · \d+ min$/);
  await expect(tile(page, "5")).toHaveAttribute("data-to-pay", "true");
  await expect(page.locator('[data-testid="floor-area"][data-area="off-plan"]').getByTestId("floor-table")).toHaveAttribute("data-table", "9");
  await expect(page.locator('[data-testid="floor-tab"][data-tab="all"]')).toContainText("7");
  await expect(page.locator('[data-testid="floor-tab"][data-tab="busy"]')).toContainText("3");
  await expect(page.locator('[data-testid="floor-tab"][data-tab="free"]')).toContainText("4");

  // Busy keeps the busy tables only.
  await page.locator('[data-testid="floor-tab"][data-tab="busy"]').click();
  await expect(page.getByTestId("floor-table")).toHaveCount(3);
  await page.locator('[data-testid="floor-tab"][data-tab="all"]').click();

  // The collection orders, beside the tables; the live bar along the bottom.
  await expect(page.getByTestId("floor-collection-order")).toHaveCount(1);
  await expect(page.getByTestId("floor-collection-order")).toHaveAttribute("data-order", collection.id);
  const live = page.getByTestId("floor-live");
  await expect(live.locator('[data-item="preparing"]')).toHaveText("Preparing 5");
  await expect(live.locator('[data-item="tables"]')).toHaveText("3 of 7 tables busy");
  await expect(live.locator('[data-item="to-pay"]')).toHaveText(`${pounds(due.totalPence + five.totalPence)} to pay at tables`);
  await expect(live.locator('[data-item="collection"]')).toHaveText("1 collection");

  // Tapping a table selects it and greys out the rest; its menu shows the table now.
  await tile(page, "2").click();
  await expect(tile(page, "2")).toHaveAttribute("data-selected", "true");
  await expect(tile(page, "1")).toHaveAttribute("data-dim", "true");
  const menu = page.getByTestId("floor-menu");
  await expect(menu).toHaveAttribute("data-table", "2");
  await menu.getByTestId("floor-details").click();
  await expect(menu.getByTestId("floor-menu-order")).toHaveCount(2);
  await expect(menu.getByTestId("floor-menu-total")).toHaveText(pounds(due.totalPence + paid.totalPence));
  await expect(menu.getByTestId("floor-menu-to-pay")).toHaveText(pounds(due.totalPence));
  // Tapping anywhere else lets go of it.
  await page.getByRole("heading", { name: "Floor plan", exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect(page.locator('[data-testid="floor-table"][data-dim="true"]')).toHaveCount(0);

  // The bill, on this device: both orders, and what is still to pay.
  const printer = await cloudGraphql<{ savePrinter: { id: string } }>(
    page.request,
    "mutation($i: PrinterInput!) { savePrinter(input: $i) { id } }",
    { i: { name: "Kitchen", paper: "mm80" } },
    shop.token,
  );
  await tile(page, "2").click();
  await menu.getByTestId("floor-print-bill").click();
  await expect(menu.getByTestId("floor-print-where")).toContainText("Print table 2’s bill on:");
  await menu.getByTestId("floor-print-here").click();
  await expect.poll(() => printed(page)).toEqual([`bill 2 · 2 orders · To pay${pounds(due.totalPence)}`]);

  // And on the kitchen printer: it waits there for the printer to ask.
  await menu.getByTestId("floor-print-bill").click();
  await menu.locator(`[data-testid="floor-print-on"][data-printer="${printer.savePrinter.id}"]`).click();
  await expect(menu.getByTestId("floor-menu-note")).toHaveText("Sent to Kitchen.");
  const printing = await cloudGraphql<{ printing: { printers: { printerId: string; waiting: number }[] } }>(page.request, "{ printing { printers { printerId waiting } } }", {}, shop.token);
  expect(printing.printing.printers.find((entry) => entry.printerId === printer.savePrinter.id)?.waiting).toBe(1);

  // Mark paid: everything still to pay at the table, once the total is seen.
  await menu.getByTestId("floor-mark-paid").click();
  await expect(menu.getByTestId("floor-pay-confirm")).toContainText(`Table 2 has ${pounds(due.totalPence)} to pay. Has it been paid?`);
  await menu.getByTestId("floor-pay-yes").click();
  await expect(menu.getByTestId("floor-menu-note")).toHaveText("Table 2 is paid.");
  await expect(tile(page, "2")).toHaveAttribute("data-to-pay", "false");
  // Still busy: nothing is served yet.
  await expect(tile(page, "2")).toHaveAttribute("data-busy", "true");

  // Move: table 5 is Outside. Other tables are outlined; tap table 6. Table 2, Inside, is busy.
  await page.getByRole("tab", { name: "Outside" }).click();
  await tile(page, "5").click();
  await expect(menu).toHaveAttribute("data-table", "5");
  await menu.getByTestId("floor-move").click();
  await expect(page.getByTestId("floor-tap-move")).toBeVisible();
  await expect(tile(page, "6")).toHaveAttribute("data-transfer-target", "true");
  await expect(tile(page, "6")).toHaveAttribute("data-busy", "false");
  await page.getByRole("tab", { name: "Inside" }).click();
  await expect(tile(page, "2")).toHaveAttribute("data-transfer-target", "true");
  await expect(tile(page, "2")).toHaveAttribute("data-busy", "true");
  await page.getByRole("tab", { name: "Outside" }).click();
  await tile(page, "6").click();
  await expect(menu.getByTestId("floor-menu-note")).toHaveText("Moved to table 6.");
  await expect(tile(page, "6")).toHaveAttribute("data-busy", "true");
  await expect(tile(page, "6")).toHaveAttribute("data-to-pay", "true");
  await expect(tile(page, "5")).toHaveAttribute("data-busy", "false");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // Served, with nothing to pay: table 2 is free again by itself.
  await moveTo(page.request, shop, due.id, "completed");
  await expect(tile(page, "2")).toHaveAttribute("data-busy", "true");
  await moveTo(page.request, shop, paid.id, "completed");
  await expect(tile(page, "2")).toHaveAttribute("data-busy", "false");

  // Another device follows the plan live: the owner adds table 7 here, and it shows there.
  const other = await context.newPage();
  await other.goto("/shop/floor");
  await expect(tile(other, "6")).toHaveAttribute("data-busy", "true");
  await page.getByTestId("floor-edit").click();
  await editor.getByTestId("floor-tables-input").fill("7");
  await editor.getByTestId("floor-tables-add").click();
  // A table with open orders keeps its name.
  await editor.locator('[data-testid="floor-table-row"][data-table="6"]').getByTestId("floor-table-row-name").fill("16");
  await editor.getByTestId("floor-save").click();
  await expect(editor.getByTestId("floor-editor-error")).toHaveText("That table has open orders. Move them to another table or finish them first.");
  await editor.locator('[data-testid="floor-table-row"][data-table="16"]').getByTestId("floor-table-row-name").fill("6");
  await editor.getByTestId("floor-save").click();
  await expect(page.getByTestId("floor-editor")).toHaveCount(0);
  await expect(tile(other, "7")).toHaveAttribute("data-busy", "false");

  // A new order for a free table: New order opens for it, to eat in. Table 3 is Inside.
  await page.getByRole("tab", { name: "Inside" }).click();
  await tile(page, "3").click();
  await menu.getByTestId("floor-details").click();
  await expect(menu.getByTestId("floor-menu-now")).toContainText("No open orders. Free.");
  await menu.getByTestId("floor-details-back").click();
  await menu.getByTestId("floor-new-order").click();
  await expect(page).toHaveURL(/\/shop\/orders\/new\?table=3$/);
  await expect(page.getByTestId("order-kind")).toHaveAttribute("data-kind", "eat_in");
  await expect(page.getByTestId("order-table")).toHaveValue("3");
});
