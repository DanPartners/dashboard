import { expect, test, type Page } from "@playwright/test";
import { boardOrders, cloudGraphql, cloudShopOn, cloudShopSkip, counterOrder, customerAtTable, customerOrder, customerSite, makeCloudShop, moveTo, nothingHeld, openAsOwner, openAsVisitor, paidCardOrder, sample, tableService } from "./cloud-shop";
import { orderLabel } from "../src/lib/format";

/*
 * The one board every shop has (RK, 3 Dec 2026, DAN-118): New, Preparing,
 * Ready, Completed. New is one column (RK, 21 Dec 2026, DAN-183): an order
 * to pay at the counter waits there, greyed, with Mark paid. Any order can be
 * accepted before it is paid (RK, 23 Dec 2026, DAN-239): a table's on the
 * board itself while tables pay at the end, every other from its own page. On
 * a shop of the spec's own in a local Dan cloud (e2e/cloud-shop.ts).
 */
test.skip(!cloudShopOn, cloudShopSkip);

test("New is one column; an order to pay waits there greyed until it is Paid, and there is no column setting", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "board");
  // A customer's order to pay at the counter, and one the owner took at the counter Not paid yet.
  const online = await customerOrder(page.request, shop.address, { name: "Counter Customer" });
  const counter = await counterOrder(page.request, shop, { pay: "later" });
  await openAsOwner(page, shop);

  const headings = page.locator("section[data-column] h2");
  await expect(headings).toHaveText([/^New/, /^Preparing/, /^Ready/, /^Completed/]);
  const newColumn = page.locator("section[data-column='new']");
  // No To pay and Paid halves any more.
  await expect(page.getByTestId("split-title")).toHaveCount(0);
  await expect(newColumn.locator("[data-split]")).toHaveCount(0);

  // The customer's order waits in New, marked as to pay, with Mark paid and no Accept on the board.
  const ticket = page.locator("article[data-order-id]", { hasText: orderLabel(online) });
  await expect(newColumn.locator("article[data-to-pay='true']", { hasText: orderLabel(online) })).toBeVisible();
  await expect(ticket.getByTestId("docket-payment")).toHaveText("To pay");
  await expect(ticket.getByTestId("docket-payment")).toHaveAttribute("data-paid", "false");
  await expect(ticket.getByTestId("docket-paid")).toHaveText("Mark paid");
  await expect(ticket.getByRole("button", { name: "Accept" })).toHaveCount(0);

  // The owner took the other at the counter: it starts in Preparing, is not held, and is not greyed though it is still to pay.
  const taken = page.locator("section[data-column='preparing'] article", { hasText: orderLabel(counter.number) });
  await expect(taken).toBeVisible();
  await expect(taken).toHaveAttribute("data-to-pay", "false");
  await expect(taken.getByTestId("docket-payment")).toHaveText("To pay");

  // Marked Paid: no longer greyed, the badge says Paid, then accepted into Preparing.
  await ticket.getByTestId("docket-paid").click();
  await expect(newColumn.locator("article[data-to-pay='false']", { hasText: orderLabel(online) })).toBeVisible();
  await expect(ticket.getByTestId("docket-payment")).toHaveText("Paid");
  await expect(ticket.getByTestId("docket-payment")).toHaveAttribute("data-paid", "true");
  // A ticket takes no second press for a moment after the first has landed, so that a double tap counts once (src/lib/tap-guard.ts).
  await page.waitForTimeout(1500);
  await ticket.getByRole("button", { name: "Accept" }).click();
  await expect(page.locator("section[data-column='preparing'] article", { hasText: orderLabel(online) })).toBeVisible();

  // No Order columns in Settings: its old address goes to the board.
  await page.goto("/shop/settings");
  await expect(page.locator('[data-testid="settings-section"][data-section="flow"]')).toHaveCount(0);
  await page.goto("/shop/settings/flow");
  await expect(page).toHaveURL(/\/shop\/orders$/);
});

test("any order can be accepted before it is paid: a table's on the board while tables pay at the end, every other from its own page (RK, 23 Dec 2026, DAN-239)", async ({ page }) => {
  const FOUR = "t4444444444444444";
  const shop = await makeCloudShop(page.request, "accept-first");
  await tableService(page.request, shop);
  await cloudGraphql(page.request, "mutation($p: FloorPlanInput!) { saveFloorPlan(plan: $p) { tables { id } } }", { p: { areas: [], tables: [{ id: FOUR, name: "4", areaId: null }] } }, shop.token);
  const collecting = await customerOrder(page.request, shop.address, { name: "Collects" });
  const seated = await customerAtTable(page.request, shop, FOUR, { name: "Sits" });
  await openAsOwner(page, shop);
  const ticket = (number: number, on = page) => on.locator("article[data-order-id]", { hasText: orderLabel(number) }).filter({ visible: true });
  const actions = (number: number, on = page) => ticket(number, on).getByTestId("docket-actions").getByRole("button");
  const inColumn = (id: string, number: number) => page.locator(`section[data-column='${id}'] article`, { hasText: orderLabel(number) });

  // A table pays at the end, until the owner says otherwise: its order is not greyed, says To pay, and Accept comes first.
  await expect(ticket(seated)).toHaveAttribute("data-to-pay", "false");
  await expect(ticket(seated).getByTestId("docket-payment")).toHaveText("To pay");
  await expect(actions(seated)).toHaveText(["Accept", "Mark paid", "Reject"]);
  // The one to collect waits to be paid: greyed, with Mark paid and no Accept.
  await expect(ticket(collecting)).toHaveAttribute("data-to-pay", "true");
  await expect(actions(collecting)).toHaveText(["Mark paid", "Reject"]);

  // Its own page offers Accept too, and says so. Accepted there, it is being made and still to pay.
  await ticket(collecting).getByTestId("docket-number").click();
  const own = page.getByTestId("order-screen").filter({ visible: true });
  await expect(own.getByTestId("order-accept-now")).toHaveText("You can accept it now and mark it paid later.");
  await expect(own.getByTestId("docket-actions").getByRole("button")).toHaveText(["Accept", "Mark paid", "Reject"]);
  await own.getByTestId("docket-actions").getByRole("button", { name: "Accept" }).click();
  await expect(own.getByTestId("docket-actions").getByRole("button")).toHaveText(["Ready", "Mark paid"]);
  await expect(own.getByTestId("docket-payment")).toHaveText("To pay");
  await expect(own.getByTestId("order-accept-now")).toHaveCount(0);
  await expect(own.getByTestId("order-to-pay")).toBeVisible();
  await page.goto("/shop/orders");
  await expect(inColumn("preparing", collecting)).toHaveAttribute("data-to-pay", "false");

  // The table's is accepted on the board, and is still to pay in every column until it is marked Paid.
  await actions(seated).filter({ hasText: "Accept" }).click();
  await expect(inColumn("preparing", seated)).toBeVisible();
  await expect(ticket(seated).getByTestId("docket-payment")).toHaveText("To pay");
  await actions(seated).filter({ hasText: "Mark paid" }).click();
  await expect(ticket(seated).getByTestId("docket-payment")).toHaveText("Paid");
  await expect(inColumn("preparing", seated)).toBeVisible();

  // The owner has tables pay before the shop starts. A board that is open elsewhere follows at once.
  const again = await customerAtTable(page.request, shop, FOUR, { name: "Sits again" });
  const elsewhere = await page.context().newPage();
  await elsewhere.goto("/shop/orders");
  await expect(ticket(again, elsewhere)).toHaveAttribute("data-to-pay", "false");
  await page.goto("/shop/settings/ordering");
  const when = page.getByTestId("table-pay").filter({ visible: true });
  await expect(when).toHaveAttribute("data-at-end", "true");
  await expect(page.getByTestId("ordering-way-table")).toContainText("At the counter, paid at the end");
  await expect(page.getByTestId("ordering-way-collection")).toContainText("At the counter, paid first");
  await when.getByRole("switch", { name: "Tables pay at the end" }).click();
  await expect(when).toHaveAttribute("data-at-end", "false");
  await expect(page.getByTestId("ordering-way-table")).toContainText("At the counter, paid first");
  await expect(ticket(again, elsewhere)).toHaveAttribute("data-to-pay", "true");
  await expect(actions(again, elsewhere)).toHaveText(["Mark paid", "Reject"]);
  await elsewhere.close();
  // It is kept, through a reload and through saving the rest of the page, and Activity names it.
  await page.getByTestId("ordering-collection-card").uncheck();
  // The form's own button: the bar of changes not saved has another.
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByTestId("ordering-message")).toContainText("Saved.");
  await expect(when).toHaveAttribute("data-at-end", "false");
  await nothingHeld(page);
  await page.reload();
  await expect(when).toHaveAttribute("data-at-end", "false");
  await page.goto("/shop/settings/activity");
  await expect(page.getByTestId("activity-entry").filter({ hasText: "Set when a table pays" }).first()).toContainText("Before the shop starts");
});

test("on a phone the four columns are tabs fixed at the top, Completed always among them, and the ticket's foot is one row (RK, 21 Dec 2026, DAN-183)", async ({ page }) => {
  // A short phone, so three tickets are enough to scroll the page.
  await page.setViewportSize({ width: 390, height: 560 });
  const shop = await makeCloudShop(page.request, "board-phone");
  const first = await customerOrder(page.request, shop.address, { name: "First" });
  for (let i = 0; i < 2; i += 1) await paidCardOrder(page.request, shop, `Card ${i}`, [{ number: 81, qty: 1 }]);
  // Completed was put away on this device at a wider width: a phone shows it all the same.
  await page.addInitScript(() => {
    const saved = JSON.parse(localStorage.getItem("dan.v1") ?? "{}");
    localStorage.setItem("dan.v1", JSON.stringify({ ...saved, completed: "hidden" }));
  });
  await openAsOwner(page, shop);

  const tabs = page.locator("[data-testid='column-tab']").filter({ visible: true });
  await expect(tabs).toHaveCount(4);
  await expect(tabs.locator("span").first()).toHaveText("New");
  await expect(tabs.nth(3)).toContainText("Completed");
  await expect(page.locator("[data-testid='column-tab'][data-column='new']").filter({ visible: true }).getByTestId("tab-count")).toHaveText("3");
  await expect(page.getByTestId("toggle-completed").filter({ visible: true })).toHaveCount(0);
  await expect(page.getByTestId("completed-strip")).toBeHidden();
  const box = async (locator: ReturnType<typeof page.locator>) => (await locator.boundingBox())!;

  // Four tabs of one width across the screen, nothing cut off.
  const widths = await Promise.all([0, 1, 2, 3].map(async (index) => (await box(tabs.nth(index))).width));
  for (const width of widths) expect(Math.abs(width - widths[0])).toBeLessThanOrEqual(1);
  const row = page.getByTestId("orders-row").filter({ visible: true });
  expect((await box(row)).width).toBeLessThanOrEqual(390);
  for (const index of [0, 1, 2, 3]) expect(await tabs.nth(index).locator("span").first().evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  // Board and List, with words, and the device's switches are at the right of the row above, as on a computer.
  const board = page.getByTestId("orders-layout-board").filter({ visible: true });
  const list = page.getByTestId("orders-layout-list").filter({ visible: true });
  await expect(board).toHaveText("Board");
  await expect(list).toHaveText("List");
  const [mute, listBox, rowBox] = await Promise.all([box(page.getByTestId(/^sounds-(un)?mute$/).filter({ visible: true })), box(list), box(row)]);
  expect(390 - (listBox.x + listBox.width)).toBeLessThanOrEqual(16);
  expect(mute.x + mute.width).toBeLessThanOrEqual((await box(board)).x);
  expect(listBox.y + listBox.height).toBeLessThanOrEqual(rowBox.y + 1);

  // The tabs stay at the top as the page scrolls, under the clock's row.
  await page.mouse.wheel(0, 900);
  await expect(async () => {
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    const [fixed, corner] = await Promise.all([box(row), box(page.getByTestId("corner-tools"))]);
    expect(fixed.y).toBeGreaterThanOrEqual(corner.y + corner.height - 1);
    expect(fixed.y).toBeLessThanOrEqual(80);
  }).toPass();
  await page.screenshot({ path: test.info().outputPath("phone-tabs-scrolled.png") });
  await page.evaluate(() => window.scrollTo(0, 0));

  // The ticket's foot is one row (RK, 20 Dec 2026, DAN-172): the total at the left, then what the shop does, the main step furthest right.
  const ticket = page.locator("section[data-column='new'] article[data-to-pay='true']", { hasText: orderLabel(first) }).filter({ visible: true });
  await ticket.scrollIntoViewIfNeeded();
  const place = async (testId: string) => {
    const part = (await ticket.getByTestId(testId).boundingBox())!;
    return { middle: part.y + part.height / 2, left: part.x, right: part.x + part.width };
  };
  const [total, reject, paidButton] = await Promise.all(["docket-total", "docket-reject", "docket-paid"].map(place));
  for (const part of [reject, paidButton]) expect(Math.abs(part.middle - total.middle)).toBeLessThanOrEqual(2);
  expect(total.right).toBeLessThan(reject.left);
  expect(reject.right).toBeLessThanOrEqual(paidButton.left);
  const card = (await ticket.boundingBox())!;
  expect(total.left - card.x).toBeLessThanOrEqual(24);
  expect(card.x + card.width - paidButton.right).toBeLessThanOrEqual(24);
  // Edit and Print are on the order's own page, a tap on the ticket away.
  await expect(ticket.getByTestId("docket-edit")).toHaveCount(0);
  await expect(ticket.getByTestId("order-print")).toHaveCount(0);

  // A tap on Completed's tab shows that column (empty here), and New's tickets go.
  await tabs.nth(3).click();
  await expect(tabs.nth(3)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("section[data-column='new']")).toBeHidden();
  await expect(ticket).toBeHidden();
});

test("New is one column wide at every width, to pay and paid together, the order to pay greyed (RK, 21 Dec 2026, DAN-183)", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const shop = await makeCloudShop(page.request, "board-widths");
  const toPayOrder = await customerOrder(page.request, shop.address, { name: "To Pay Customer" });
  await paidCardOrder(page.request, shop, "Card Customer", [{ number: 81, qty: 1 }]);
  await counterOrder(page.request, shop);
  await openAsOwner(page, shop);

  const columns = page.getByTestId("board-columns");
  const newColumn = page.locator("section[data-column='new']");
  const preparing = page.locator("section[data-column='preparing']");
  const toPay = newColumn.locator("article[data-to-pay='true']", { hasText: orderLabel(toPayOrder) });
  const paid = newColumn.locator("article[data-to-pay='false']", { hasText: "Card Customer" });
  await expect(toPay).toBeVisible();
  await expect(paid).toBeVisible();
  await expect(preparing.locator("article")).toHaveCount(1);
  // Greyed, and its badge in the warning colour; the paid one is not.
  const paper = (locator: typeof toPay) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await paper(toPay)).not.toBe(await paper(paid));
  expect(await paper(toPay.getByTestId("docket-payment"))).not.toBe(await paper(paid.getByTestId("docket-payment")));

  const scrollsSideways = () => columns.evaluate((element) => element.scrollWidth > element.clientWidth + 1);
  for (const width of [1024, 1280, 1536, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(async () => {
      const [n, p, a, b] = await Promise.all([newColumn.boundingBox(), preparing.boundingBox(), toPay.boundingBox(), paid.boundingBox()]);
      expect(Math.abs(n!.width - p!.width)).toBeLessThanOrEqual(2);
      // One above the other, in one line.
      expect(Math.abs(a!.x - b!.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(a!.width - b!.width)).toBeLessThanOrEqual(1);
      // Room to read a docket, with no sideways scroll.
      expect(a!.width).toBeGreaterThanOrEqual(160);
    }).toPass();
    expect(await scrollsSideways()).toBe(false);
    await page.screenshot({ path: test.info().outputPath(`board-${width}.png`) });
  }
});

test("a tablet starts with Completed as its strip and the side menu folded, so a ticket has room (DAN-225)", async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true })).newPage();
  const shop = await makeCloudShop(page.request, "board-tablet");
  const done = await counterOrder(page.request, shop);
  await moveTo(page.request, shop, done.id, "completed");
  const taken = await counterOrder(page.request, shop);
  await openAsOwner(page, shop);
  const strip = page.getByTestId("completed-strip");
  const ticket = page.locator("section[data-column='preparing'] article", { hasText: orderLabel(taken.number) });
  await expect(ticket).toBeVisible();
  await expect(strip.getByTestId("completed-count")).toHaveText("1");
  await expect(page.getByTestId("side-menu")).toHaveAttribute("data-collapsed", "true");
  expect((await ticket.boundingBox())!.width).toBeGreaterThanOrEqual(220);
  const columns = page.getByTestId("board-columns");
  expect(await columns.evaluate((element) => element.scrollWidth > element.clientWidth + 1)).toBe(false);
  await page.screenshot({ path: test.info().outputPath("board-tablet.png") });
  // Brought back by a tap, Completed stays for this device, and the menu is as it was.
  await strip.tap();
  await expect(page.locator("section[data-column='completed'] article", { hasText: orderLabel(done.number) })).toBeVisible();
  await page.reload();
  await expect(page.locator("section[data-column='completed'] article", { hasText: orderLabel(done.number) })).toBeVisible();
  await expect(strip).toBeHidden();
  await expect(page.getByTestId("side-menu")).toHaveAttribute("data-collapsed", "true");
  await page.context().close();
});

test("the eye in Completed's title hides Completed on this device: it becomes a slim strip with its count, and the others widen (RK, 20 Dec 2026, DAN-175; a narrow ghost icon, 21 Dec 2026, DAN-183)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await makeCloudShop(page.request, "board-hide");
  const done = await counterOrder(page.request, shop);
  await moveTo(page.request, shop, done.id, "completed");
  await counterOrder(page.request, shop);
  await openAsOwner(page, shop);

  const served = page.locator("section[data-column='completed']");
  const ready = page.locator("section[data-column='ready']");
  const columns = page.getByTestId("board-columns");
  const eye = page.getByTestId("toggle-completed").filter({ visible: true });
  const strip = page.getByTestId("completed-strip");
  const ticket = served.locator("article", { hasText: orderLabel(done.number) });
  const box = async (locator: ReturnType<typeof page.locator>) => (await locator.boundingBox())!;

  // An icon with no words, in Completed's title beside its count, and nowhere else.
  await expect(eye).toHaveCount(1);
  await expect(served.getByTestId("toggle-completed")).toBeVisible();
  await expect(eye).toHaveAttribute("aria-label", "Hide completed");
  await expect(eye).toHaveText("");
  // A narrow mark with no fill, in a button a full tap wide (DAN-183, DAN-78).
  const mark = eye.getByTestId("toggle-completed-mark");
  expect((await mark.boundingBox())!.width).toBeLessThanOrEqual(32);
  expect((await eye.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  expect(await mark.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  await expect(served.getByTestId("column-count")).toHaveText("1");
  // (Polled: a notice above the board may still be closing.)
  await expect(async () => {
    const [count, button] = await Promise.all([served.getByTestId("column-count"), eye].map(box));
    expect(button.x).toBeGreaterThanOrEqual(count.x + count.width);
    expect(button.x - (count.x + count.width)).toBeLessThanOrEqual(16);
    expect(Math.abs(button.y + button.height / 2 - (count.y + count.height / 2))).toBeLessThanOrEqual(4);
    // Every column's title sits on the same line.
    const titles = await Promise.all(["new", "preparing", "ready", "completed"].map((id) => box(page.locator(`section[data-column='${id}'] h2`))));
    for (const title of titles) expect(Math.abs(title.y + title.height / 2 - (titles[0].y + titles[0].height / 2))).toBeLessThanOrEqual(1);
  }).toPass();
  await expect(strip).toBeHidden();
  await expect(ticket).toBeVisible();
  const before = (await box(ready)).width;

  // Hidden: Completed is a slim strip at the board's right edge, with its count and the eye; its tickets are out of sight.
  await eye.click();
  await expect(strip).toBeVisible();
  await expect(strip).toHaveAttribute("aria-label", "Show completed (1)");
  await expect(strip.getByTestId("completed-count")).toHaveText("1");
  await expect(ticket).toBeHidden();
  await expect(page.getByTestId("toggle-completed").filter({ visible: true })).toHaveCount(0);
  await expect(async () => {
    const [wide, board, thin] = await Promise.all([ready, columns, served].map(box));
    expect(thin.width).toBeGreaterThanOrEqual(44);
    expect(thin.width).toBeLessThanOrEqual(48);
    expect(wide.width).toBeGreaterThan(before * 1.15);
    expect(Math.abs(thin.x + thin.width - (board.x + board.width))).toBeLessThanOrEqual(1);
    // The strip runs the board's height, so it reads as a column put away.
    expect((await box(strip)).height).toBeGreaterThanOrEqual(board.height - 2);
  }).toPass();
  await page.screenshot({ path: test.info().outputPath("served-strip.png") });

  // Kept on this device.
  await page.reload();
  await expect(strip).toBeVisible();
  await expect(ticket).toBeHidden();

  // A tap on the strip brings Completed back, its count with it, though the page was loaded without it (DAN-190).
  await strip.click();
  await expect(ticket).toBeVisible();
  await expect(strip).toBeHidden();
  const digits = served.getByTestId("column-count").locator("[data-live]");
  await expect.poll(async () => (await box(served.getByTestId("column-count"))).width).toBeGreaterThanOrEqual((await box(digits)).width - 0.5);
  await eye.click();
  await expect(strip).toBeVisible();

  // On a phone nothing is put away: no strip, no eye, and Completed keeps its tab.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(strip).toBeHidden();
  await expect(page.getByTestId("toggle-completed").filter({ visible: true })).toHaveCount(0);
  await expect(page.locator("[data-testid='column-tab']").filter({ visible: true })).toHaveCount(4);

  // In Traditional Chinese.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("dan.v1") ?? "{}");
    localStorage.setItem("dan.v1", JSON.stringify({ ...saved, locale: "zh-Hant" }));
  });
  await page.reload();
  // (Still put away from before the phone.)
  await expect(strip).toHaveAttribute("aria-label", "顯示已完成 (1)");
  await strip.click();
  await expect(eye).toHaveAttribute("aria-label", "隱藏已完成");
});

test("the board's layout (DAN-172, DAN-175): an empty column stays empty, Create order at the left of the top row, Board and List at its right, the ticket's top and foot, and a tap that opens the order", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1536, height: 960 });
  const shop = await makeCloudShop(page.request, "board-layout");
  await openAsOwner(page, shop);
  const box = async (locator: ReturnType<typeof page.locator>) => (await locator.boundingBox())!;
  const newColumn = page.locator("section[data-column='new']");

  // Nothing yet: an empty column just stays empty. Nothing says Quiet (RK, 20 Dec 2026, DAN-175).
  await expect(page.getByTestId("column-quiet")).toHaveCount(0);
  await expect(page.getByTestId("board-columns")).not.toContainText("Quiet");

  // Create order is at the left of the top row, where Board and List were, and no longer at New's foot.
  await expect(page.getByTestId("create-order")).toHaveCount(1);
  await expect(newColumn.getByTestId("create-order")).toHaveCount(0);
  const create = page.getByTestId("create-order");
  await expect(create).toHaveText("Create order");
  // Board and List are at the right of the top row, after the device's own switches.
  const [button, boardChoice, list, mute, print, main] = await Promise.all(
    [create, page.getByTestId("orders-layout-board"), page.getByTestId("orders-layout-list"), page.getByTestId(/^sounds-(un)?mute$/), page.getByTestId("print-on-accept"), page.locator("#main")].map((one) =>
      box(one.filter({ visible: true })),
    ),
  );
  expect(button.x - main.x).toBeLessThanOrEqual(48);
  expect(button.x + button.width).toBeLessThan(mute.x);
  expect(Math.abs(button.y + button.height / 2 - (list.y + list.height / 2))).toBeLessThanOrEqual(2);
  expect(boardChoice.x).toBeGreaterThan(Math.max(mute.x + mute.width, print.x + print.width));
  expect(main.x + main.width - (list.x + list.width)).toBeLessThanOrEqual(48);

  // A ticket: its number, how it is paid as a badge with it, and at the top right when it was placed, with how long ago in brackets.
  await paidCardOrder(page.request, shop, "Tom Bradley", [{ number: 81, qty: 1 }]);
  const order = (await boardOrders(page.request, shop)).find((one) => one.customerName === "Tom Bradley")!;
  const ticket = page.locator(`section[data-column='new'] article[data-order-id="${order.id}"]`);
  await expect(ticket).toBeVisible();
  const head = ticket.getByTestId("docket-head");
  await expect(head.getByTestId("docket-number")).toHaveText(orderLabel(order.number));
  await expect(head.getByTestId("docket-payment")).toHaveText("Paid");
  await expect(head.getByTestId("docket-placed")).toHaveText(/^\d{2}:\d{2} \((Just now|\d+m)\)$/);
  const [card, number, placed, payment, source] = await Promise.all([ticket, head.getByTestId("docket-number"), head.getByTestId("docket-placed"), head.getByTestId("docket-payment"), ticket.getByText("Online", { exact: false }).first()].map(box));
  expect(card.x + card.width - (placed.x + placed.width)).toBeLessThanOrEqual(24);
  expect(Math.abs(placed.y - number.y)).toBeLessThanOrEqual(12);
  // The badge is with the number, above where the order came from.
  expect(payment.y + payment.height).toBeLessThanOrEqual(source.y + 1);

  // Its foot: the total at the left, the main step in the bottom right corner. No Edit, no Print.
  const [total, accept] = await Promise.all([ticket.getByTestId("docket-total"), ticket.getByRole("button", { name: "Accept", exact: true })].map(box));
  expect(total.x - card.x).toBeLessThanOrEqual(24);
  expect(card.x + card.width - (accept.x + accept.width)).toBeLessThanOrEqual(24);
  expect(total.x + total.width).toBeLessThan(accept.x);
  await expect(ticket.getByRole("link", { name: "Edit" })).toHaveCount(0);
  await expect(ticket.getByRole("button", { name: "Print" })).toHaveCount(0);

  // A tap on the ticket, anywhere that is not a button, opens the order's own page, where Print is.
  await ticket.locator("ul").first().click();
  await expect(page).toHaveURL(new RegExp(`/shop/orders/${order.id}$`));
  const own = page.getByTestId("order-screen").filter({ visible: true });
  await expect(own.getByTestId("order-print")).toHaveText("Print");
  await expect(own.getByTestId("order-open-items")).toBeVisible();
  await own.getByTestId("order-to-orders").click();
  await expect(page).toHaveURL(/\/shop\/orders$/);
  // A button on the ticket does its own job, and opens nothing.
  await ticket.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(page.locator(`section[data-column='preparing'] article[data-order-id="${order.id}"]`)).toBeVisible();
  await expect(page).toHaveURL(/\/shop\/orders$/);

  // The list keeps the same top row: Create order has not moved.
  await page.getByTestId("orders-layout-list").filter({ visible: true }).click();
  const inList = page.getByTestId("create-order").filter({ visible: true });
  await expect(page.getByTestId("list-row").first()).toBeVisible();
  await expect(inList).toHaveCount(1);
  const listed = await box(inList);
  expect(Math.abs(listed.x - button.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(listed.y - button.y)).toBeLessThanOrEqual(1);
  await page.getByTestId("orders-layout-board").filter({ visible: true }).click();

  // The frame: the clock is in the top right corner, not under the shop's name.
  const corner = page.getByTestId("corner-tools");
  await expect(corner.getByTestId("corner-clock")).toHaveText(/^[A-Z][a-z]{2} \d{2}:\d{2}$/);
  const tools = await box(corner);
  expect(tools.y).toBeLessThan(24);
  expect(main.x + main.width - (tools.x + tools.width)).toBeLessThanOrEqual(24);
  await expect(page.getByTestId("signed-in-as")).toHaveText(/Owner$/);
  await expect(page.getByTestId("signed-in-as")).not.toContainText(/\d{2}:\d{2}/);
  // The ordering site is at the menu's foot: its QR code over its address, which is the link's title.
  const menu = page.getByTestId("side-menu");
  const site = menu.getByTestId("view-ordering-site");
  const address = `${customerSite}/${shop.address}`;
  await expect(site).toHaveAttribute("href", address);
  await expect(site.locator("svg[data-qr]")).toHaveAttribute("data-qr", address);
  await expect(site.getByTestId("ordering-site-address")).toHaveText(address.replace(/^https?:\/\//, ""));
  expect((await box(site)).y).toBeGreaterThan((await box(menu.getByRole("link", { name: /^Settings/ }))).y);
  // Collapsed, the foot keeps the way there as an icon.
  await menu.getByTestId("menu-toggle").click();
  await expect(menu).toHaveAttribute("data-collapsed", "true");
  await expect(menu.getByTestId("rail-view-ordering-site")).toHaveAttribute("href", address);
  expect((await box(menu.getByTestId("rail-view-ordering-site"))).y).toBeGreaterThan((await box(menu.getByTestId("rail-link").last())).y);
});

/** One move the board gave a ticket, as it asked the browser for it: where the ticket stood at that moment, and the move. */
type Move = { id: string | null; copy: boolean; left: number; top: number; frames: Record<string, string | number>[] };

test("a ticket moved to another column travels there from where it stood, and one that leaves the board fades out where it stood (RK, 21 Dec 2026, DAN-181)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  // Every move a ticket (or the copy left behind by one that is gone) is given, noted as the board asks for it.
  await page.addInitScript(() => {
    const log: Move[] = [];
    (window as unknown as { __moves: Move[] }).__moves = log;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, keyframes: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions) {
      const el = this as HTMLElement;
      const board = el.closest<HTMLElement>('[data-testid="board-columns"]');
      const copy = el.parentElement === board && el.getAttribute("aria-hidden") === "true";
      if (board && (el.dataset.travel || copy) && Array.isArray(keyframes)) {
        const rect = el.getBoundingClientRect();
        log.push({ id: el.dataset.travel ?? null, copy, left: rect.left, top: rect.top, frames: JSON.parse(JSON.stringify(keyframes)) });
      }
      return animate.call(this, keyframes, options);
    };
  });
  const shop = await makeCloudShop(page.request, "board-travel");
  const order = await counterOrder(page.request, shop);
  await moveTo(page.request, shop, order.id, "preparing");
  // Another above it in each column it passes through would not change the trip: one ticket, alone in its column.
  await openAsOwner(page, shop);

  const ticket = page.locator(`[data-travel="${order.id}"]`);
  const column = (id: string) => page.locator(`section[data-column='${id}']`);
  const moves = () => page.evaluate(() => (window as unknown as { __moves: Move[] }).__moves);
  const forget = () => page.evaluate(() => void ((window as unknown as { __moves: Move[] }).__moves.length = 0));
  /** Where it stands once the board is still. */
  const settled = async () => {
    let last = { x: -1, y: -1 };
    await expect(async () => {
      const box = (await ticket.boundingBox())!;
      const same = Math.abs(box.x - last.x) < 0.5 && Math.abs(box.y - last.y) < 0.5;
      last = box;
      expect(same).toBe(true);
    }).toPass({ intervals: [300] });
    return last;
  };

  await expect(column("preparing").locator(`[data-travel="${order.id}"]`)).toBeVisible();
  const inPreparing = await settled();
  await forget();

  // On to Ready: one trip, begun where the ticket stood in Preparing and ended in its place in Ready.
  await moveTo(page.request, shop, order.id, "ready");
  await expect(column("ready").locator(`[data-travel="${order.id}"]`)).toBeVisible();
  const trip = (await moves()).filter((move) => move.id === order.id && move.frames.some((frame) => "translate" in frame));
  expect(trip).toHaveLength(1);
  const [dx, dy] = String(trip[0].frames[0].translate).split(" ").map((part) => parseFloat(part));
  expect(String(trip[0].frames.at(-1)!.translate)).toBe("0 0");
  // (The move is asked for with the ticket already laid out in Ready, so that place plus the first step is where it starts.)
  expect(Math.abs(trip[0].left + dx - inPreparing.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(trip[0].top + dy - inPreparing.y)).toBeLessThanOrEqual(2);
  // A column away, not a pixel or two: it is lifted on the way.
  expect(Math.abs(dx)).toBeGreaterThan(200);
  expect((await moves()).some((move) => move.id === order.id && move.frames.some((frame) => "scale" in frame))).toBe(true);
  const inReady = await settled();
  expect(inReady.x).toBeGreaterThan(inPreparing.x + 200);

  // Completed put away: a ticket marked served leaves the board, and its copy fades out where it stood, not somewhere else.
  await page.getByTestId("toggle-completed").filter({ visible: true }).click();
  await expect(page.getByTestId("completed-strip")).toBeVisible();
  const before = await settled();
  await forget();
  await moveTo(page.request, shop, order.id, "completed");
  // (Its ticket is still on the page, in Completed, out of sight.)
  await expect(ticket).toBeHidden();
  const left = (await moves()).filter((move) => move.copy);
  expect(left).toHaveLength(1);
  expect(Math.abs(left[0].left - before.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(left[0].top - before.y)).toBeLessThanOrEqual(2);
});

/**
 * What is wrong with how the tickets' items read: a name drawn over its
 * quantity, a word broken over two lines, a Chinese name on a line of its own
 * that does not start at the edge, or one split over two lines that one holds.
 */
const misread = (page: Page, { broken = true } = {}) =>
  page.locator("article[data-order-id] ul > li").evaluateAll(
    (rows, broken) =>
      rows
        .filter((row) => row.checkVisibility())
        .flatMap((row) => {
          const [, name, quantity] = [...row.children] as HTMLElement[];
          const lines = (node: Node, from?: number, to?: number) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            if (from !== undefined && to !== undefined) {
              range.setStart(node, from);
              range.setEnd(node, to);
            }
            return [...range.getClientRects()].filter((line) => line.width > 0);
          };
          const wrong: string[] = [];
          const right = Math.max(...lines(name).map((line) => line.right));
          if (right > lines(quantity)[0].left - 2) wrong.push(`${name.textContent}: over its quantity`);
          // The first words in the cell: the name itself.
          const english = document.createTreeWalker(name, NodeFilter.SHOW_TEXT).nextNode()!;
          for (const word of broken ? english.textContent!.matchAll(/\S+/g) : []) {
            if (new Set(lines(english, word.index, word.index + word[0].length).map((line) => Math.round(line.top))).size > 1) wrong.push(`${word[0]}: broken`);
          }
          const chinese = name.querySelector(".font-zh");
          const start = chinese ? lines(chinese)[0] : undefined;
          const above = lines(english).at(-1)!;
          if (start && start.top > above.bottom - 4 && Math.abs(start.left - name.getBoundingClientRect().left) > 1) wrong.push(`${chinese!.textContent}: indented`);
          const pieces = chinese ? lines(chinese) : [];
          if (pieces.length > 1 && pieces.reduce((sum, line) => sum + line.width, 0) < name.clientWidth - 1) wrong.push(`${chinese!.textContent}: split, though it fits one line`);
          return wrong;
        }),
    broken,
  );

/** The tickets whose badge has dropped under the order number, though the number's line has room for it. */
const dropped = (page: Page) =>
  page.locator("article[data-order-id]").evaluateAll((tickets) =>
    tickets
      .filter((ticket) => ticket.checkVisibility())
      .flatMap((ticket) => {
        const [number, placed, badge] = ["docket-number", "docket-placed", "docket-payment"].map((id) => ticket.querySelector(`[data-testid=${id}]`)!.getBoundingClientRect());
        const style = getComputedStyle(ticket);
        const room = ticket.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const beside = (box: DOMRect) => Math.abs(box.top + box.height / 2 - number.top - number.height / 2) < number.height / 2;
        const gap = parseFloat(getComputedStyle(document.documentElement).fontSize) / 2;
        return !beside(placed) && !beside(badge) && number.width + gap + badge.width <= room ? [ticket.querySelector("[data-testid=docket-head]")!.textContent] : [];
      }),
  );

test("on a tablet held upright a ticket can still be read, at every reading size (DAN-190)", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 768, height: 1024 });
  // The demo's four sample orders, its items named in both languages.
  await openAsVisitor(page);
  await expect(sample(page, 1)).toBeVisible();
  const larger = page.getByTestId("corner-tools").getByTestId("reading-larger");
  for (const size of ["standard", "larger", "largest"]) {
    if (size !== "standard") await larger.click();
    for (const width of [768, 820, 1024]) {
      await page.setViewportSize({ width, height: 1024 });
      await expect.poll(() => misread(page), { message: `${size} words, ${width} wide` }).toEqual([]);
      expect(await dropped(page), `${size} words, ${width} wide: the badge beside the number`).toEqual([]);
    }
  }
});

test("a tablet held upright shows whole columns, each title with its count and the eye inside it: three beside the menu, all four with it put away (DAN-190)", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  const shop = await makeCloudShop(page.request, "whole-columns");
  // Twelve orders done today: a count of two digits beside the longest name and the eye.
  const done = await Promise.all(Array.from({ length: 12 }, () => counterOrder(page.request, shop)));
  await Promise.all(done.map((order) => moveTo(page.request, shop, order.id, "completed")));
  await openAsOwner(page, shop);
  await expect(page.locator("section[data-column='completed']").getByTestId("column-count")).toHaveText("12");

  /** How many columns stand whole on the board, and what sticks out of its column's title or runs into its neighbour. */
  const columns = () =>
    page.getByTestId("board-columns").evaluate((board) => {
      const right = (el: Element) => el.getBoundingClientRect().right;
      const all = [...board.querySelectorAll<HTMLElement>("section[data-column]")];
      return {
        whole: all.filter((column) => right(column) <= right(board) + 0.5).length,
        wrong: all.flatMap((column) => {
          const [name, count, eye] = ["h2", "[data-testid=column-count]", "[data-testid=toggle-completed-mark]"].map((part) => column.querySelector(part));
          const id = column.dataset.column;
          // The words themselves, not the box that holds them, and one more figure in the count: a hundred orders done in a day.
          const words = document.createTreeWalker(name!, NodeFilter.SHOW_TEXT);
          const line = document.createRange();
          let ends = 0;
          while (words.nextNode()) {
            line.selectNodeContents(words.currentNode);
            ends = Math.max(ends, ...[...line.getClientRects()].map((part) => part.right));
          }
          const { left, width } = count!.getBoundingClientRect();
          const figure = width / count!.textContent!.trim().length;
          return [
            ...[name, count, eye].filter((part) => part && right(part) > right(column) + 0.5).map((part) => `${id}: ${part!.textContent || "the eye"} is outside`),
            ...(ends + figure > left ? [`${id}: the name has ${Math.round(left - ends)}px to the count, and one more figure needs ${Math.ceil(figure)}px`] : []),
            ...(name!.querySelector(".font-zh")!.getClientRects().length > 1 ? [`${id}: its other name is split`] : []),
            ...(eye && right(count!) > eye.getBoundingClientRect().left + 0.5 ? [`${id}: the count is over the eye`] : []),
          ];
        }),
      };
    });
  await expect.poll(columns, { message: "768 wide, beside the menu" }).toEqual({ whole: 3, wrong: [] });
  await page.setViewportSize({ width: 1024, height: 1024 });
  await expect.poll(columns, { message: "1024 wide, beside the menu" }).toEqual({ whole: 4, wrong: [] });
  await page.getByTestId("menu-toggle").filter({ visible: true }).click();
  for (const width of [768, 820]) {
    await page.setViewportSize({ width, height: 1024 });
    await expect.poll(columns, { message: `${width} wide, the menu put away` }).toEqual({ whole: 4, wrong: [] });
  }
});

test("a very long word in an item's name breaks before it reaches the quantity, and one as long as mushrooms stays whole (DAN-190)", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  const shop = await makeCloudShop(page.request, "long-name");
  const owner = <T>(query: string, variables: Record<string, unknown> = {}) => cloudGraphql<T>(page.request, query, variables, shop.token);
  const { catalog } = await owner<{ catalog: { categories: { id: string }[] } }>("{ catalog { categories { id } } }");
  for (const item of [
    { number: 555, nameEn: "Strawberrycheesecake slice", nameZh: "士多啤梨芝士蛋糕" },
    { number: 63, nameEn: "King prawn with mushrooms", nameZh: "鮮菇大蝦" },
  ]) {
    await owner("mutation($i: NewItem!) { createItem(input: $i) { id } }", { i: { ...item, descriptionEn: "", pricePence: 450, allergens: [], categoryId: catalog.categories[0].id } });
  }
  await counterOrder(page.request, shop, { lines: [{ number: 555, qty: 12 }, { number: 63, qty: 2 }] });
  await openAsOwner(page, shop);
  await expect(page.locator("article[data-order-id]").filter({ visible: true })).toHaveCount(1);
  expect(await misread(page, { broken: false })).toEqual([]);
  const larger = page.getByTestId("corner-tools").getByTestId("reading-larger");
  for (const size of ["standard", "larger", "largest"]) {
    if (size !== "standard") await larger.click();
    await expect.poll(async () => (await misread(page)).filter((what) => !what.startsWith("Strawberrycheesecake")), { message: `${size} words` }).toEqual([]);
  }
});
