import { expect, test } from "@playwright/test";
import { boardOrders, cloud, cloudShopOn, cloudShopSkip, counterOrder, customerOrder, makeCloudShop, moveTo, openAsOwner, paidCardOrder } from "./cloud-shop";
import { orderLabel } from "../src/lib/format";

/*
 * The one board every shop has (RK, 3 Dec 2026, DAN-118): New, Preparing,
 * Ready, Served, with New split into To pay and Paid. An order to pay at the
 * counter waits under To pay until it is marked Paid; the cloud refuses to
 * move it on before then. On a shop of the spec's own in a local Dan cloud
 * (e2e/cloud-shop.ts).
 */
test.skip(!cloudShopOn, cloudShopSkip);

test("New splits To pay and Paid; an order to pay waits until it is Paid, and there is no column setting", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "board");
  // A customer's order to pay at the counter, and one the owner took at the counter Not paid yet.
  const online = await customerOrder(page.request, shop.address, { name: "Counter Customer" });
  const counter = await counterOrder(page.request, shop, { pay: "later" });
  await openAsOwner(page, shop);

  const headings = page.locator("section[data-column] h2");
  await expect(headings).toHaveText([/^New/, /^Preparing/, /^Ready/, /^Served/]);
  const newColumn = page.locator("section[data-column='new']");
  await expect(newColumn.getByTestId("split-title")).toHaveText(["To pay", "Paid"]);

  // The customer's order waits under To pay, with Paid and no Accept.
  const ticket = page.locator("article[data-order-id]", { hasText: orderLabel(online) });
  await expect(newColumn.locator("[data-split='to_pay'] article", { hasText: orderLabel(online) })).toBeVisible();
  await expect(ticket.getByRole("button", { name: "Accept" })).toHaveCount(0);
  // The cloud refuses to move it on, by any way of moving it.
  const id = (await boardOrders(page.request, shop)).find((order) => order.number === online)!.id;
  const early = await page.request.post(`${cloud}/graphql`, {
    headers: { authorization: `Bearer ${shop.token}` },
    data: { query: "mutation($id: ID!) { moveOrder(id: $id, column: \"preparing\") { id } }", variables: { id } },
  });
  expect(((await early.json()) as { errors?: { extensions?: { code?: string } }[] }).errors?.[0]?.extensions?.code).toBe("payment_due");

  // The owner took the other at the counter: it starts in Preparing, and is not held.
  await expect(page.locator("section[data-column='preparing'] article", { hasText: orderLabel(counter.number) })).toBeVisible();

  // Marked Paid: across to Paid, then accepted into Preparing.
  await ticket.getByTestId("docket-paid").click();
  await expect(newColumn.locator("[data-split='paid'] article", { hasText: orderLabel(online) })).toBeVisible();
  await expect(ticket.getByTestId("docket-payment")).toHaveText("Paid");
  await ticket.getByRole("button", { name: "Accept" }).click();
  await expect(page.locator("section[data-column='preparing'] article", { hasText: orderLabel(online) })).toBeVisible();

  // No Order columns in Settings: its old address goes to the board.
  await page.goto("/shop/settings");
  await expect(page.locator('[data-testid="settings-section"][data-section="flow"]')).toHaveCount(0);
  await page.goto("/shop/settings/flow");
  await expect(page).toHaveURL(/\/shop\/orders$/);
});

test("on a phone New's tab counts both, and To pay sits above Paid", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const shop = await makeCloudShop(page.request, "board-phone");
  const first = await customerOrder(page.request, shop.address, { name: "First" });
  await openAsOwner(page, shop);
  await expect(page.locator("[data-testid='column-tab'][data-column='new']").filter({ visible: true }).getByTestId("tab-count")).toHaveText("1");
  const toPay = page.locator("section[data-column='new'] [data-split='to_pay']").filter({ visible: true });
  const paid = page.locator("section[data-column='new'] [data-split='paid']").filter({ visible: true });
  await expect(toPay.locator("article", { hasText: orderLabel(first) })).toBeVisible();
  const [above, below] = await Promise.all([toPay.boundingBox(), paid.boundingBox()]);
  expect(above!.y + above!.height).toBeLessThanOrEqual(below!.y);

  // The ticket's foot is one row (RK, 12 Dec 2026, DAN-152): Paid, then Edit and Print, then the total at the right.
  const ticket = toPay.locator("article", { hasText: orderLabel(first) });
  const place = async (testId: string) => {
    const box = (await ticket.getByTestId(testId).boundingBox())!;
    return { middle: box.y + box.height / 2, left: box.x, right: box.x + box.width };
  };
  const [paidButton, edit, print, total] = await Promise.all(["docket-paid", "docket-edit", "docket-print", "docket-total"].map(place));
  for (const part of [edit, print, total]) expect(Math.abs(part.middle - paidButton.middle)).toBeLessThanOrEqual(2);
  expect(paidButton.right).toBeLessThanOrEqual(edit.left);
  expect(edit.right).toBeLessThanOrEqual(print.left);
  expect(print.right).toBeLessThan(total.left);
  const card = (await ticket.boundingBox())!;
  expect(card.x + card.width - total.right).toBeLessThanOrEqual(24);
});

test("below 1536px wide To pay sits above Paid in one column; from 1536px they sit side by side", async ({ page }) => {
  // A tablet beside the sidebar first: New is one column wide, like the others.
  await page.setViewportSize({ width: 1024, height: 768 });
  const shop = await makeCloudShop(page.request, "board-widths");
  const toPayOrder = await customerOrder(page.request, shop.address, { name: "To Pay Customer" });
  await paidCardOrder(page.request, shop, "Card Customer", [{ number: 81, qty: 1 }]);
  await counterOrder(page.request, shop);
  await openAsOwner(page, shop);

  const columns = page.getByTestId("board-columns");
  const newColumn = page.locator("section[data-column='new']");
  const preparing = page.locator("section[data-column='preparing']");
  const toPay = newColumn.locator("[data-split='to_pay']");
  const paid = newColumn.locator("[data-split='paid']");
  await expect(toPay.locator("article", { hasText: orderLabel(toPayOrder) })).toBeVisible();
  await expect(paid.locator("article", { hasText: "Card Customer" })).toBeVisible();
  await expect(preparing.locator("article")).toHaveCount(1);

  const layout = async () => {
    const [n, p, a, b, docket] = await Promise.all([newColumn.boundingBox(), preparing.boundingBox(), toPay.boundingBox(), paid.boundingBox(), page.locator("article[data-order-id]").first().boundingBox()]);
    return { newWidth: n!.width, preparingWidth: p!.width, toPay: a!, paid: b!, docketWidth: docket!.width };
  };
  const scrollsSideways = () => columns.evaluate((element) => element.scrollWidth > element.clientWidth + 1);

  for (const width of [1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(async () => {
      const { newWidth, preparingWidth, toPay: above, paid: below, docketWidth } = await layout();
      expect(Math.abs(newWidth - preparingWidth)).toBeLessThanOrEqual(2);
      expect(above.y + above.height).toBeLessThanOrEqual(below.y);
      expect(Math.abs(above.x - below.x)).toBeLessThanOrEqual(1);
      // Room to read a docket, with no sideways scroll.
      expect(docketWidth).toBeGreaterThanOrEqual(160);
    }).toPass();
    expect(await scrollsSideways()).toBe(false);
    await page.screenshot({ path: test.info().outputPath(`board-${width}.png`) });
  }

  // A wide screen: New is two columns wide, To pay and Paid side by side.
  await page.setViewportSize({ width: 1536, height: 900 });
  await expect(async () => {
    const { newWidth, preparingWidth, toPay: left, paid: right, docketWidth } = await layout();
    expect(newWidth).toBeGreaterThan(preparingWidth * 2);
    expect(Math.abs(left.y - right.y)).toBeLessThanOrEqual(1);
    expect(right.x).toBeGreaterThanOrEqual(left.x + left.width);
    expect(docketWidth).toBeGreaterThanOrEqual(200);
  }).toPass();
  expect(await scrollsSideways()).toBe(false);
  await page.screenshot({ path: test.info().outputPath("board-1536.png") });
});

test("Hide completed takes Served off the board on this device, the others widen, and its count stays on the button", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await makeCloudShop(page.request, "board-hide");
  const done = await counterOrder(page.request, shop);
  await moveTo(page.request, shop, done.id, "completed");
  await counterOrder(page.request, shop);
  await openAsOwner(page, shop);

  const toggle = page.getByTestId("toggle-completed");
  const served = page.locator("section[data-column='completed']");
  const ready = page.locator("section[data-column='ready']");
  const columns = page.getByTestId("board-columns");
  await expect(toggle).toHaveText(/Hide completed/);
  await expect(toggle.getByTestId("completed-count")).toHaveText("1");
  await expect(served.locator("article", { hasText: orderLabel(done.number) })).toBeVisible();
  const before = (await ready.boundingBox())!.width;

  await toggle.click();
  await expect(served).toBeHidden();
  await expect(toggle).toHaveText(/Show completed/);
  await expect(toggle.getByTestId("completed-count")).toHaveText("1");
  // The three left share the room, up to the board's right edge, with no gap left where Served was.
  await expect(async () => {
    const [box, board] = await Promise.all([ready.boundingBox(), columns.boundingBox()]);
    expect(box!.width).toBeGreaterThan(before * 1.2);
    expect(Math.abs(box!.x + box!.width - (board!.x + board!.width))).toBeLessThanOrEqual(1);
  }).toPass();

  // Kept on this device.
  await page.reload();
  await expect(page.getByTestId("toggle-completed")).toHaveText(/Show completed/);
  await expect(served).toBeHidden();

  // On a phone: its tab is gone too, and the icon in the one row brings it back.
  await page.setViewportSize({ width: 390, height: 844 });
  const tabs = page.locator("[data-testid='column-tab']").filter({ visible: true });
  await expect(tabs).toHaveCount(3);
  await page.getByTestId("toggle-completed-icon").click();
  await expect(tabs).toHaveCount(4);

  // In Traditional Chinese.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("dan.v1") ?? "{}");
    localStorage.setItem("dan.v1", JSON.stringify({ ...saved, locale: "zh-Hant" }));
  });
  await page.reload();
  await expect(page.getByTestId("toggle-completed")).toHaveText(/隱藏已完成/);
  await page.getByTestId("toggle-completed").click();
  await expect(page.getByTestId("toggle-completed")).toHaveText(/顯示已完成/);
});
