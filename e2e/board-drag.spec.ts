import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { boardOrders, cloudShopOn, cloudShopSkip, counterOrder, customerOrder, demoOn, demoSkip, makeCloudShop, moveTo, openAsOwner, openAsVisitor, sample, type CloudShop } from "./cloud-shop";
import { orderLabel } from "../src/lib/format";

/*
 * A ticket is carried to another column (RK, 21 Dec 2026, DAN-186): with a
 * mouse, or with press and hold under a finger on a tablet. Let go over
 * another column, a popup asks ("Move #0001 to Ready?") and nothing moves
 * until Confirm. Any column to any column for the owner, as the order's own
 * page moves it; an order still to pay too, and the popup says so (DAN-239);
 * not on a phone, which shows one column at a time. On a shop of the spec's
 * own in a local Dan cloud (e2e/cloud-shop.ts).
 */

const column = (page: Page, id: string) => page.locator(`section[data-column='${id}']`);
const ticket = (page: Page, number: number) => page.locator("article[data-order-id]", { hasText: orderLabel(number) }).filter({ visible: true });
const ghost = (page: Page) => page.getByTestId("drag-ghost");
const popup = (page: Page) => page.getByTestId("move-confirm");
const middle = async (where: Locator) => {
  const box = (await where.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
/**
 * Where a ticket is picked up: its total, which is plain words, not a button. Brought on screen first, as a hand would,
 * and once the ticket has stood still: a mouse or a finger moved by hand here does not wait for that as a click does
 * (pressesWait in e2e/cloud-shop.ts).
 */
const grip = async (card: Locator) => {
  await expect(card.locator("xpath=ancestor-or-self::*[@data-e2e-moving]")).toHaveCount(0);
  await card.getByTestId("docket-total").scrollIntoViewIfNeeded();
  return middle(card.getByTestId("docket-total"));
};
/** A point over a column, below its title, and on the screen however far the page is scrolled. */
const over = async (page: Page, id: string) => {
  const box = (await column(page, id).boundingBox())!;
  const height = page.viewportSize()!.height;
  return { x: box.x + box.width / 2, y: Math.min(Math.max(box.y + 220, 160), height - 60) };
};
const where = async (page: Page, shop: CloudShop, number: number) => (await boardOrders(page.request, shop)).find((order) => order.number === number)?.column;

/** How much of a sliver of the screen is drawn in the shop's accent colour, from 0 to 1. */
const edgeColour = async (page: Page, clip: { x: number; y: number; width: number; height: number }) => {
  const picture = (await page.screenshot({ clip })).toString("base64");
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(image.width, image.height);
    const paint = canvas.getContext("2d")!;
    paint.drawImage(image, 0, 0);
    const seen = paint.getImageData(0, 0, image.width, image.height).data;
    paint.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--dan-accent");
    paint.fillRect(0, 0, 1, 1);
    const [red, green, blue] = paint.getImageData(0, 0, 1, 1).data;
    let marked = 0;
    for (let at = 0; at < seen.length; at += 4) if (Math.abs(seen[at] - red) + Math.abs(seen[at + 1] - green) + Math.abs(seen[at + 2] - blue) < 40) marked += 1;
    return marked / (seen.length / 4);
  }, picture);
};

/** Picks a ticket up with the mouse and carries it over a column, without letting go. */
async function carry(page: Page, card: Locator, to: string) {
  const from = await grip(card);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  const target = await over(page, to);
  await page.mouse.move(from.x + 12, from.y + 4, { steps: 3 });
  await page.mouse.move(target.x, target.y, { steps: 8 });
}

test.describe("with a mouse", () => {
  test.skip(!cloudShopOn, cloudShopSkip);

  test("a ticket is carried to another column, and a popup asks before it moves", async ({ page }) => {
    test.setTimeout(120_000);
    const shop = await makeCloudShop(page.request, "drag");
    const taken = await counterOrder(page.request, shop);
    const toPay = await customerOrder(page.request, shop.address, { name: "Counter Customer" });
    const waiting = await counterOrder(page.request, shop);
    await moveTo(page.request, shop, waiting.id, "ready");
    await openAsOwner(page, shop);
    const card = ticket(page, taken.number);
    await expect(column(page, "ready").locator("article", { hasText: orderLabel(waiting.number) })).toBeVisible();
    await expect(column(page, "preparing").locator("article", { hasText: orderLabel(taken.number) })).toBeVisible();

    // A press that barely moves is still a click in the making: nothing is carried.
    const from = await grip(card);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 3, from.y + 1);
    await expect(ghost(page)).toHaveCount(0);

    // Pulled further, the ticket is carried: a copy follows the pointer, and the ticket itself stays put, faded.
    await page.mouse.move(from.x + 40, from.y + 10, { steps: 4 });
    await expect(ghost(page)).toBeVisible();
    await expect(page.locator(`[data-travel='${taken.id}']`).filter({ visible: true })).toHaveAttribute("data-dragging", "true");
    const held = (await ghost(page).boundingBox())!;
    const pointer = { x: from.x + 40, y: from.y + 10 };
    expect(pointer.x).toBeGreaterThan(held.x);
    expect(pointer.x).toBeLessThan(held.x + held.width);
    expect(pointer.y).toBeGreaterThan(held.y);
    expect(pointer.y).toBeLessThan(held.y + held.height);
    // Over its own column nothing is marked: there is nowhere to move it to.
    await expect(page.locator("section[data-column][data-drop='true']")).toHaveCount(0);

    // Over Ready, that column and no other is marked: a dashed edge, drawn inside the column so the board cuts none of it off.
    const ready = await over(page, "ready");
    await page.mouse.move(ready.x, ready.y, { steps: 8 });
    await expect(column(page, "ready")).toHaveAttribute("data-drop", "true");
    await expect(page.locator("section[data-column][data-drop='true']")).toHaveCount(1);
    // The edge is over the column's tickets, so it is seen however full the column is (DAN-190).
    const there = await column(page, "ready").locator("article").first().boundingBox();
    expect(there).not.toBeNull();
    await expect.poll(() => edgeColour(page, { x: there!.x, y: there!.y + 20, width: 2, height: there!.height - 40 })).toBeGreaterThan(0.3);

    // Let go: the popup asks, naming the order and the column. Nothing has moved, and the page has not changed.
    await page.mouse.up();
    await expect(ghost(page)).toHaveCount(0);
    await expect(popup(page)).toBeVisible();
    await expect(popup(page).getByRole("heading")).toHaveText(`Move ${orderLabel(taken.number)} to Ready?`);
    await expect(popup(page).getByTestId("move-to-pay")).toHaveCount(0);
    // Confirm is the button in hand: the carry was the ask, so Enter says yes and Escape says no.
    await expect(popup(page).getByTestId("move-yes")).toBeFocused();
    await expect(page.locator("section[data-column][data-drop='true']")).toHaveCount(0);
    await expect(page).toHaveURL(/\/shop\/orders$/);
    expect(await where(page, shop, taken.number)).toBe("preparing");

    // Cancel: it stays where it was.
    await popup(page).getByTestId("move-cancel").click();
    await expect(popup(page)).toHaveCount(0);
    await expect(column(page, "preparing").locator("article", { hasText: orderLabel(taken.number) })).toBeVisible();
    expect(await where(page, shop, taken.number)).toBe("preparing");

    // Carried again and confirmed: it is in Ready, on the board and in the cloud.
    await carry(page, card, "ready");
    await page.mouse.up();
    await popup(page).getByTestId("move-yes").click();
    await expect(popup(page)).toHaveCount(0);
    await expect(column(page, "ready").locator("article", { hasText: orderLabel(taken.number) })).toBeVisible();
    await expect.poll(() => where(page, shop, taken.number)).toBe("ready");
    await expect(page).toHaveURL(/\/shop\/orders$/);

    // Back is the owner's move too, and so is skipping columns: Ready to New.
    await carry(page, card, "new");
    await page.mouse.up();
    await expect(popup(page).getByRole("heading")).toHaveText(`Move ${orderLabel(taken.number)} to New?`);
    await popup(page).getByTestId("move-yes").click();
    await expect(column(page, "new").locator("article", { hasText: orderLabel(taken.number) })).toBeVisible();
    await expect.poll(() => where(page, shop, taken.number)).toBe("new");

    // Let go over its own column, or with Escape pressed on the way: no popup.
    await carry(page, card, "new");
    await page.mouse.up();
    await expect(popup(page)).toHaveCount(0);
    await carry(page, card, "ready");
    await page.keyboard.press("Escape");
    await expect(ghost(page)).toHaveCount(0);
    await page.mouse.up();
    await expect(popup(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/shop\/orders$/);

    // An order still to pay is carried as any other (DAN-239): the popup says what it still owes, and it is still to pay after.
    const due = ticket(page, toPay);
    await carry(page, due, "preparing");
    await expect(column(page, "preparing")).toHaveAttribute("data-drop", "true");
    await page.mouse.up();
    await expect(popup(page).getByRole("heading")).toHaveText(`Move ${orderLabel(toPay)} to Preparing?`);
    await expect(popup(page).getByTestId("move-to-pay")).toHaveText("It is still to pay: £3.90.");
    await popup(page).getByTestId("move-yes").click();
    await expect(column(page, "preparing").locator("article", { hasText: orderLabel(toPay) })).toBeVisible();
    await expect(due.getByTestId("docket-payment")).toHaveText("To pay");
    await expect.poll(() => where(page, shop, toPay)).toBe("preparing");

    // A plain click still opens the order.
    await card.getByTestId("docket-total").click();
    await expect(page).toHaveURL(new RegExp(`/shop/orders/${taken.id}$`));
  });

  test("on a phone nothing is carried: the columns are tabs", async ({ page }) => {
    const shop = await makeCloudShop(page.request, "drag-phone");
    const taken = await counterOrder(page.request, shop);
    await page.setViewportSize({ width: 390, height: 844 });
    await openAsOwner(page, shop);
    await page.locator("[data-testid='column-tab'][data-column='preparing']").click();
    const card = ticket(page, taken.number);
    await expect(card).toBeVisible();
    const from = await grip(card);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + 20, { steps: 5 });
    await expect(ghost(page)).toHaveCount(0);
    await page.mouse.up();
    await expect(popup(page)).toHaveCount(0);
  });
});

test.describe("under a finger on a tablet", () => {
  test.skip(!cloudShopOn, cloudShopSkip);

  const tablet = async (browser: Browser) => (await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true })).newPage();

  test("press and hold carries a ticket; a swipe does not", async ({ browser }) => {
    test.setTimeout(120_000);
    const page = await tablet(browser);
    const shop = await makeCloudShop(page.request, "drag-touch");
    const taken = await counterOrder(page.request, shop);
    await openAsOwner(page, shop);
    const card = ticket(page, taken.number);
    await expect(card).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: { x: number; y: number }) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });

    // A swipe across the ticket is a scroll, not a carry.
    const from = await grip(card);
    await touch("touchStart", from);
    for (let step = 1; step <= 6; step++) await touch("touchMove", { x: from.x + step * 10, y: from.y });
    await expect(ghost(page)).toHaveCount(0);
    await touch("touchEnd");
    await expect(popup(page)).toHaveCount(0);

    // Press and hold, then carry it to Ready.
    const again = await grip(card);
    await touch("touchStart", again);
    await expect(ghost(page)).toBeVisible();
    const ready = await over(page, "ready");
    for (let step = 1; step <= 8; step++) await touch("touchMove", { x: again.x + ((ready.x - again.x) * step) / 8, y: again.y + ((ready.y - again.y) * step) / 8 });
    await expect(column(page, "ready")).toHaveAttribute("data-drop", "true");
    await touch("touchEnd");
    await expect(popup(page).getByRole("heading")).toHaveText(`Move ${orderLabel(taken.number)} to Ready?`);
    await expect(page).toHaveURL(/\/shop\/orders$/);
    await popup(page).getByTestId("move-yes").tap();
    await expect(column(page, "ready").locator("article", { hasText: orderLabel(taken.number) })).toBeVisible();
    await expect.poll(() => where(page, shop, taken.number)).toBe("ready");
    await page.context().close();
  });
});

test.describe("on a demo", () => {
  test.skip(!demoOn, demoSkip);

  test("a visitor carries an order one step on, and no further", async ({ page }) => {
    await openAsVisitor(page);
    // The paid sample in New: to Ready would skip a step, which is not a visitor's move.
    await carry(page, sample(page, 2), "ready");
    await expect(page.locator("section[data-column][data-drop='true']")).toHaveCount(0);
    await page.mouse.up();
    await expect(popup(page)).toHaveCount(0);
    await expect(page.getByRole("alert").filter({ hasText: "one step" })).toBeVisible();

    // One step on, to Preparing: asked, then moved.
    await carry(page, sample(page, 2), "preparing");
    await expect(column(page, "preparing")).toHaveAttribute("data-drop", "true");
    await page.mouse.up();
    await expect(popup(page)).toBeVisible();
    await popup(page).getByTestId("move-yes").click();
    await expect(column(page, "preparing").locator("article[data-order-id='sample-2']")).toBeVisible();
  });
});
