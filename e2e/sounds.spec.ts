import { expect, test, type Page } from "@playwright/test";
import { addDish, openTill, placeOrder } from "./create-order";

/*
 * The new-order sound in the demo (kept in this browser), DAN-93: one 叮 on
 * the Orders page when an order reaches New for the first time. The pages
 * record what they play in window.__danSounds; the tests read that.
 */
/**
 * The browser keeps sound off until a real tap on the page, as a tablet's does. Chromium counts
 * Playwright's own checks on a page as a tap, so whether a page starts with sound allowed would
 * depend on timing: here sound waits for a real tap or key press (a click, a tap or a key in a
 * test) on each page, whatever the browser would allow.
 */
function soundWaitsForATap() {
  let tapped = false;
  const tap = (event: Event) => {
    if (event.isTrusted) tapped = true;
  };
  window.addEventListener("pointerdown", tap, true);
  window.addEventListener("keydown", tap, true);
  const state = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "state")!.get!;
  const resume = AudioContext.prototype.resume;
  Object.defineProperty(AudioContext.prototype, "state", {
    configurable: true,
    get(this: AudioContext) {
      return tapped ? state.call(this) : "suspended";
    },
  });
  AudioContext.prototype.resume = function (this: AudioContext) {
    return tapped ? resume.call(this) : Promise.resolve();
  };
}

test.beforeEach(async ({ context }) => {
  await context.addInitScript(soundWaitsForATap);
});

const played = (page: Page) => page.evaluate(() => ((window as unknown as { __danSounds?: { key: string }[] }).__danSounds ?? []).slice());
/** The test's own orders that played (the demo's timer may add its own). */
const ours = async (...pages: Page[]) => (await Promise.all(pages.map(played))).flat().map((entry) => entry.key.split("|")[0]).filter((id) => id.startsWith("e2e-")).sort();

/** Another tab on the same device puts an online order on the board, as the demo's own timer would. */
async function arrive(page: Page, number: number) {
  await page.evaluate((n) => {
    const state = JSON.parse(localStorage.getItem("dan.v1")!);
    const now = new Date().toISOString();
    state.demoState.orders.unshift({
      id: `e2e-${n}`, number: n, createdAt: now, source: "online", fulfilment: "collection", status: "new",
      customerName: "Test", phone: "", address: "", notes: "", table: null, totalPence: 390, payment: { method: "card", status: "paid" },
      lines: [{ itemId: "item-81", number: 81, nameEn: "Egg fried rice", nameZh: "蛋炒飯", qty: 1, unitPricePence: 390, kind: "item", components: [] }],
      column: "new", columnAt: now,
    });
    localStorage.setItem("dan.v1", JSON.stringify(state));
  }, number);
}

async function openOrders(page: Page) {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/shop/orders?demo=1");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
}

const ticket = (page: Page, number: number) => page.locator("article[data-order-id]", { hasText: `#${number}` });

test("a new order plays one 叮 on the Orders page by default, once per device; moves, manual orders, presets and reloads stay quiet", async ({ context }) => {
  test.setTimeout(90_000);
  const orders = await context.newPage();
  await openOrders(orders);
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
  await arrive(writer, 9001);
  await arrive(writer, 9002);
  await expect(async () => expect(await ours(orders, second)).toEqual(["e2e-9001", "e2e-9002"])).toPass({ timeout: 10_000 });
  expect(await ours(writer)).toEqual([]);

  // Accepted into Preparing on the other tab, then moved back into New by the owner on the order's own
  // page: the same order, so no sound.
  await ticket(second, 9001).getByRole("button", { name: "Accept", exact: true }).click();
  await expect(second.locator("section[data-column='preparing']").locator("article", { hasText: "#9001" })).toBeVisible();
  await ticket(second, 9001).getByTestId("docket-edit").click();
  const screen = second.getByTestId("order-screen").filter({ visible: true });
  await screen.getByTestId("order-open-move").click();
  const move = screen.getByTestId("order-move");
  await move.getByTestId("move-column").selectOption("new");
  await move.getByRole("button", { name: "Move", exact: true }).click();
  await expect(move.getByTestId("move-status")).toHaveText("Moved. It is in the record of changes.");
  await expect(orders.locator("section[data-column='new']").locator("article", { hasText: "#9001" })).toBeVisible();

  // A manual order starts in Preparing: no sound either.
  await openTill(second);
  await addDish(second, 81);
  await placeOrder(second);
  const manual = (await second.getByTestId("order-sent-view").filter({ visible: true }).getAttribute("href"))!.split("/").pop()!;

  // The owner picks the other column preset (on the third tab): tickets move to Imported, silently.
  await writer.goto("/shop/settings/flow");
  await writer.getByTestId("board-preset-own_till").click();
  await expect(writer.getByTestId("board-message")).toHaveText("Saved. Every screen now shows these columns.");
  await expect(orders.locator("section[data-column='imported']")).toBeVisible();
  await orders.waitForTimeout(1500);
  expect(await ours(orders, second)).toEqual(["e2e-9001", "e2e-9002"]);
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
  const orders = await context.newPage();
  await openOrders(orders);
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
  await arrive(writer, 9101);
  await expect(ticket(orders, 9101)).toBeVisible();
  await orders.waitForTimeout(1500);
  expect(await ours(orders)).toEqual([]);

  // On again: the tap that turns it on lets the browser play, and the next order sounds.
  await unmute.click();
  await expect(orders.getByTestId("sounds-mute").filter({ visible: true })).toHaveAttribute("data-unlocked", "true");
  await arrive(writer, 9102);
  await expect(async () => expect(await ours(orders)).toEqual(["e2e-9102"])).toPass({ timeout: 10_000 });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the mute is in the Orders page's one row, big enough to tap", async ({ page }) => {
    await openOrders(page);
    const mute = page.getByTestId("orders-row").getByTestId("sounds-mute");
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
