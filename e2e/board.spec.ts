import { expect, test } from "@playwright/test";
import { boardOrders, cloud, cloudShopOn, cloudShopSkip, counterOrder, customerOrder, customerSite, makeCloudShop, moveTo, openAsOwner, paidCardOrder } from "./cloud-shop";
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

  // The ticket's foot is one row (RK, 20 Dec 2026, DAN-172): the total at the left, then what the shop does, the main step furthest right.
  const ticket = toPay.locator("article", { hasText: orderLabel(first) });
  const place = async (testId: string) => {
    const box = (await ticket.getByTestId(testId).boundingBox())!;
    return { middle: box.y + box.height / 2, left: box.x, right: box.x + box.width };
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

test("the board's layout (DAN-172): quiet cards, Create order under New, the ticket's top and foot, and a tap that opens the order", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1536, height: 960 });
  const shop = await makeCloudShop(page.request, "board-layout");
  await openAsOwner(page, shop);
  const box = async (locator: ReturnType<typeof page.locator>) => (await locator.boundingBox())!;
  const newColumn = page.locator("section[data-column='new']");

  // Nothing yet: To pay and Paid each hold a grey card as wide as they are, and so does every other column.
  for (const split of ["to_pay", "paid"]) {
    const part = newColumn.locator(`[data-split='${split}']`);
    const quiet = part.getByTestId("column-quiet");
    await expect(quiet).toHaveText("Quiet");
    expect(Math.abs((await box(quiet)).width - (await box(part)).width)).toBeLessThanOrEqual(1);
    expect(await quiet.evaluate((node) => getComputedStyle(node).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
  }
  for (const column of ["preparing", "ready", "completed"]) await expect(page.locator(`section[data-column='${column}']`).getByTestId("column-quiet")).toHaveCount(1);

  // Create order is the last thing in New, across To pay and Paid, and nowhere else on the board.
  await expect(page.getByTestId("create-order")).toHaveCount(1);
  const create = newColumn.getByTestId("create-order");
  await expect(create).toHaveText("Create order");
  const [button, whole, toPay, paid] = await Promise.all([create, newColumn, newColumn.locator("[data-split='to_pay']"), newColumn.locator("[data-split='paid']")].map(box));
  expect(Math.abs(button.width - whole.width)).toBeLessThanOrEqual(1);
  expect(button.x).toBeLessThanOrEqual(toPay.x + 1);
  expect(button.x + button.width).toBeGreaterThanOrEqual(paid.x + paid.width - 1);
  expect(button.y).toBeGreaterThanOrEqual(Math.max(toPay.y + toPay.height, paid.y + paid.height));
  // Show or hide completed is at the right of the top row, after the device's own switches.
  const [list, mute, completed, main] = await Promise.all(
    [page.getByTestId("orders-layout-list"), page.getByTestId("sounds-mute"), page.getByTestId("toggle-completed"), page.locator("#main")].map((one) => box(one.filter({ visible: true }))),
  );
  expect(completed.x).toBeGreaterThan(mute.x + mute.width);
  expect(completed.x).toBeGreaterThan(list.x + list.width + 200);
  expect(main.x + main.width - (completed.x + completed.width)).toBeLessThanOrEqual(48);

  // A ticket: its number, how it is paid as a badge with it, and at the top right when it was placed, with how long ago in brackets.
  await paidCardOrder(page.request, shop, "Tom Bradley", [{ number: 81, qty: 1 }]);
  const order = (await boardOrders(page.request, shop)).find((one) => one.customerName === "Tom Bradley")!;
  const ticket = page.locator(`section[data-column='new'] article[data-order-id="${order.id}"]`);
  await expect(ticket).toBeVisible();
  await expect(newColumn.locator("[data-split='paid']").getByTestId("column-quiet")).toHaveCount(0);
  const head = ticket.getByTestId("docket-head");
  await expect(head.getByTestId("docket-number")).toHaveText(orderLabel(order.number));
  await expect(head.getByTestId("docket-payment")).toHaveText("Paid by card");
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

  // The list has no columns: Create order stays at its top right.
  await page.getByTestId("orders-layout-list").filter({ visible: true }).click();
  const inList = page.getByTestId("create-order").filter({ visible: true });
  await expect(page.getByTestId("list-row").first()).toBeVisible();
  await expect(inList).toHaveCount(1);
  // (Polled: the board fades out as the list fades in.)
  await expect
    .poll(async () => {
      const link = await inList.boundingBox();
      return link ? main.x + main.width - (link.x + link.width) : Number.POSITIVE_INFINITY;
    })
    .toBeLessThanOrEqual(48);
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
