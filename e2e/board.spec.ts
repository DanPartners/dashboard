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

test("the eye in Served's title hides Served on this device: it becomes a slim strip with its count, and the others widen (RK, 20 Dec 2026, DAN-175)", async ({ page }) => {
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

  // An icon with no words, in Served's title beside its count, and nowhere else.
  await expect(eye).toHaveCount(1);
  await expect(served.getByTestId("toggle-completed")).toBeVisible();
  await expect(eye).toHaveAttribute("aria-label", "Hide completed");
  await expect(eye).toHaveText("");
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

  // Hidden: Served is a slim strip at the board's right edge, with its count and the eye; its tickets are out of sight.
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

  // A tap on the strip brings Served back.
  await strip.click();
  await expect(ticket).toBeVisible();
  await expect(strip).toBeHidden();
  await eye.click();
  await expect(strip).toBeVisible();

  // On a phone: no strip, its tab is gone too, and the icon in the one row brings it back.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(strip).toBeHidden();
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
  await expect(eye).toHaveAttribute("aria-label", "隱藏已完成");
  await eye.click();
  await expect(strip).toHaveAttribute("aria-label", "顯示已完成 (1)");
});

test("the board's layout (DAN-172, DAN-175): an empty column stays empty, Create order at the left of the top row, Board and List at its right, the ticket's top and foot, and a tap that opens the order", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1536, height: 960 });
  const shop = await makeCloudShop(page.request, "board-layout");
  await openAsOwner(page, shop);
  const box = async (locator: ReturnType<typeof page.locator>) => (await locator.boundingBox())!;
  const newColumn = page.locator("section[data-column='new']");

  // Nothing yet: an empty column just stays empty. Nothing says Quiet (RK, 20 Dec 2026, DAN-175).
  await expect(newColumn.getByTestId("split-title")).toHaveText(["To pay", "Paid"]);
  await expect(page.getByTestId("column-quiet")).toHaveCount(0);
  await expect(page.getByTestId("board-columns")).not.toContainText("Quiet");

  // Create order is at the left of the top row, where Board and List were, and no longer at New's foot.
  await expect(page.getByTestId("create-order")).toHaveCount(1);
  await expect(newColumn.getByTestId("create-order")).toHaveCount(0);
  const create = page.getByTestId("create-order");
  await expect(create).toHaveText("Create order");
  // Board and List are at the right of the top row, after the device's own switches.
  const [button, boardChoice, list, mute, print, main] = await Promise.all(
    [create, page.getByTestId("orders-layout-board"), page.getByTestId("orders-layout-list"), page.getByTestId("sounds-mute"), page.getByTestId("print-on-accept"), page.locator("#main")].map((one) =>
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

  // Served put away: a ticket marked served leaves the board, and its copy fades out where it stood, not somewhere else.
  await page.getByTestId("toggle-completed").filter({ visible: true }).click();
  await expect(page.getByTestId("completed-strip")).toBeVisible();
  const before = await settled();
  await forget();
  await moveTo(page.request, shop, order.id, "completed");
  // (Its ticket is still on the page, in Served, out of sight.)
  await expect(ticket).toBeHidden();
  const left = (await moves()).filter((move) => move.copy);
  expect(left).toHaveLength(1);
  expect(Math.abs(left[0].left - before.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(left[0].top - before.y)).toBeLessThanOrEqual(2);
});
