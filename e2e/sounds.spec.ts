import { expect, test, type Page } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, type CloudShop } from "./cloud-shop";
import { addDish, openTill, placeOrder } from "./create-order";
import { arrive, ours, played, soundWaitsForATap, ticket } from "./new-order-sound";

/*
 * The new-order sound, DAN-93: one 叮 on the Orders page when an order
 * reaches New for the first time. On a shop of each test's own in a local
 * Dan cloud (e2e/cloud-shop.ts), where customers' orders arrive live. The
 * pages record what they play in window.__danSounds; the tests read that.
 */
test.skip(!cloudShopOn, cloudShopSkip);

test.beforeEach(async ({ context }) => {
  await context.addInitScript(soundWaitsForATap);
});

/** A new shop, its owner on the Orders page. */
async function openOrders(page: Page, label: string): Promise<CloudShop> {
  const shop = await makeCloudShop(page.request, label);
  await openAsOwner(page, shop);
  return shop;
}

test("a new order plays one 叮 on the Orders page by default, once per device; marking it Paid, moves, manual orders and reloads stay quiet", async ({ context }) => {
  test.setTimeout(150_000);
  const orders = await context.newPage();
  const shop = await openOrders(orders, "sound");
  // On by default. The browser wants a tap first, and the page says so in one line.
  await expect(orders.getByTestId("sounds-blocked")).toHaveText("Tap anywhere to turn on the new-order sound.");
  const mute = orders.getByTestId("sounds-mute").filter({ visible: true });
  await expect(mute).toHaveAttribute("data-unlocked", "false");
  await expect(mute).toHaveAccessibleName("Mute the new-order sound");
  await orders.getByRole("heading", { name: "Orders" }).click();
  await expect(mute).toHaveAttribute("data-unlocked", "true");
  await expect(orders.getByTestId("sounds-blocked")).toHaveCount(0);

  // A second Orders tab on the same device, and a tab on another page.
  const second = await context.newPage();
  await second.goto("/shop/orders");
  await second.getByRole("heading", { name: "Orders" }).click();
  await expect(second.getByTestId("sounds-mute").filter({ visible: true })).toHaveAttribute("data-unlocked", "true");
  const writer = await context.newPage();
  await writer.goto("/shop/menu");

  // Two orders arrive together: two 叮, on one of the two Orders tabs only, and nothing off the Orders page.
  const first = await arrive(writer, shop, "Ann");
  const other = await arrive(writer, shop, "Bob");
  const both = [first, other].sort();
  await expect(async () => expect(await ours(orders, second)).toEqual(both)).toPass({ timeout: 10_000 });
  expect(await ours(writer)).toEqual([]);

  // Marked Paid on the other tab: the same order, still in New, so no sound.
  await ticket(second, first).getByTestId("docket-paid").click();
  await expect(second.locator(`section[data-column='new'] article[data-to-pay="false"][data-order-id="${first}"]`)).toBeVisible();
  await orders.waitForTimeout(1500);
  expect(await ours(orders, second)).toEqual(both);

  // Accepted into Preparing, then moved back into New by the owner on the order's own
  // page: the same order, so no sound.
  await ticket(second, first).getByRole("button", { name: "Accept", exact: true }).click();
  await expect(second.locator("section[data-column='preparing']").locator(`article[data-order-id="${first}"]`)).toBeVisible();
  await ticket(second, first).getByTestId("docket-number").click();
  const screen = second.getByTestId("order-screen").filter({ visible: true });
  await screen.getByTestId("order-open-move").click();
  const move = screen.getByTestId("order-move");
  await move.getByTestId("move-column").selectOption("new");
  await move.getByRole("button", { name: "Move", exact: true }).click();
  await expect(move.getByTestId("move-status")).toHaveText("Moved. It is in the record of changes.");
  await expect(orders.locator("section[data-column='new']").locator(`article[data-order-id="${first}"]`)).toBeVisible();

  // A manual order starts in Preparing: no sound either.
  await openTill(second);
  await addDish(second, 81);
  await placeOrder(second);
  const manual = (await second.getByTestId("order-sent-view").filter({ visible: true }).getAttribute("href"))!.split("/").pop()!;

  await expect(orders.locator("section[data-column='preparing']").locator(`article[data-order-id="${manual}"]`)).toBeVisible();
  await orders.waitForTimeout(1500);
  expect(await ours(orders, second)).toEqual(both);
  const keys = [...(await played(orders)), ...(await played(second))].map((entry) => entry.key);
  expect(keys.some((key) => key.startsWith(`${manual}|`))).toBe(false);

  // A reload replays nothing.
  await orders.reload();
  await orders.getByRole("heading", { name: "Orders" }).click();
  await expect(orders.getByTestId("sounds-mute").filter({ visible: true })).toHaveAttribute("data-unlocked", "true");
  await orders.waitForTimeout(1500);
  expect(await ours(orders)).toEqual([]);
});

test("muting on this device plays nothing and survives a reload; turning it on again plays the next order", async ({ context }) => {
  test.setTimeout(120_000);
  const orders = await context.newPage();
  const shop = await openOrders(orders, "mute");
  await orders.getByTestId("sounds-mute").filter({ visible: true }).click();
  const unmute = orders.getByTestId("sounds-unmute").filter({ visible: true });
  await expect(unmute).toHaveAccessibleName("Turn the new-order sound on");
  // Muted: nothing to ask the browser for.
  await expect(orders.getByTestId("sounds-blocked")).toHaveCount(0);
  await orders.reload();
  await expect(unmute).toBeVisible();
  await expect(orders.getByTestId("sounds-blocked")).toHaveCount(0);

  const writer = await context.newPage();
  await writer.goto("/shop/menu");
  const quiet = await arrive(writer, shop, "Cat");
  await expect(ticket(orders, quiet)).toBeVisible();
  await orders.waitForTimeout(1500);
  expect(await ours(orders)).toEqual([]);

  // On again: the tap that turns it on lets the browser play, and the next order sounds.
  await unmute.click();
  await expect(orders.getByTestId("sounds-mute").filter({ visible: true })).toHaveAttribute("data-unlocked", "true");
  const heard = await arrive(writer, shop, "Dan");
  await expect(async () => expect(await ours(orders)).toEqual([heard])).toPass({ timeout: 10_000 });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the mute is in the Orders page's top row, big enough to tap", async ({ page }) => {
    test.setTimeout(120_000);
    await openOrders(page, "mutephone");
    const mute = page.getByTestId("sounds-mute").filter({ visible: true });
    await expect(mute).toBeVisible();
    const box = (await mute.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    // The one-line notice sits above the row until the first tap.
    await expect(page.getByTestId("sounds-blocked")).toBeVisible();
    await page.getByRole("heading", { name: "Orders" }).tap();
    await expect(page.getByTestId("sounds-blocked")).toHaveCount(0);
  });
});
