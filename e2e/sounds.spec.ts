import { expect, test, type Browser, type Page } from "@playwright/test";
import { cloudCommand, cloudGraphql, cloudShopOn, cloudShopSkip, customerOrder, makeCloudShop, openAsOwner, tableService, type CloudShop } from "./cloud-shop";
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
  await expect(orders.getByTestId("sounds-blocked")).toHaveText("Press anywhere to switch on the new-order sound.");
  // Until then the loudspeaker is crossed out, as a muted one is (DAN-211, text 63).
  await expect(orders.getByTestId("sounds-unmute").filter({ visible: true })).toHaveAccessibleName("Switch the new-order sound on");
  const mute = orders.getByTestId("sounds-mute").filter({ visible: true });
  await orders.getByRole("heading", { name: "Orders" }).click();
  await expect(mute).toHaveAttribute("data-unlocked", "true");
  await expect(mute).toHaveAccessibleName("Mute the new-order sound");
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
  const unmute = orders.getByTestId("sounds-unmute").filter({ visible: true });
  // Not allowed yet: the first press on the loudspeaker turns the sound on and does not mute it (DAN-211, text 63). The next one mutes.
  await unmute.click();
  await expect(orders.getByTestId("sounds-mute").filter({ visible: true })).toHaveAttribute("data-unlocked", "true");
  await orders.waitForTimeout(1500);
  await expect(unmute).toHaveCount(0);
  await orders.getByTestId("sounds-mute").filter({ visible: true }).click();
  await expect(unmute).toHaveAccessibleName("Switch the new-order sound on");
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
    const mute = page.getByTestId("sounds-unmute").filter({ visible: true });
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

/*
 * A real finger and a real mouse (DAN-211, text 63). Every press Playwright makes, and every look it takes at a page, counts
 * as a person's press and hides the fault. So these pages are driven and read through the browser's own protocol, which says
 * that nobody pressed anything, and the browser's own rule on sound is the one at work.
 */
async function realPage(browser: Browser, shop: CloudShop, path: string) {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  const first = await context.newPage();
  await openAsOwner(first, shop);
  const page = await context.newPage();
  await first.close();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Page.enable");
  // The page's own sound, so a test can have the browser take it away.
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
    // `__resume`, set by a test: what the browser does whenever it is asked for sound, until the test lets it do as it always does.
    source: `const A = window.AudioContext; window.__resume = ""; window.__asked = 0;
      window.AudioContext = class extends A {
        constructor(...a) { super(...a); window.__ctx = this; }
        resume() {
          window.__asked++;
          if (window.__resume === "nothing") return new Promise(() => {});
          if (window.__resume === "refuse") return Promise.reject(new DOMException("not allowed", "NotAllowedError"));
          return super.resume();
        }
      };`,
  });
  const look = async <T>(expression: string) => (await cdp.send("Runtime.evaluate", { expression, userGesture: false, awaitPromise: true, returnByValue: true })).result.value as T;
  const shown = (testId: string) => look<boolean>(`Boolean(document.querySelector('[data-testid="${testId}"]')?.getClientRects().length)`);
  const point = (selector: string) =>
    look<{ x: number; y: number }>(`(() => { const box = document.querySelector('${selector}').getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`);
  const finger = async (at: { x: number; y: number }, held = 60) => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await new Promise((resolve) => setTimeout(resolve, held));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const mouse = async (type: "mousePressed" | "mouseReleased", at: { x: number; y: number }) => {
    await cdp.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  };
  const key = async (one: string) => {
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: one, code: `Key${one.toUpperCase()}`, text: one });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: one, code: `Key${one.toUpperCase()}` });
  };
  const open = async () => {
    await cdp.send("Page.navigate", { url: `http://localhost:3000${path}` });
  };
  await open();
  return { look, shown, point, finger, mouse, key, open, close: () => context.close() };
}
const spot = { x: 700, y: 760 };

test("a real finger's one tap turns the sound on, and the next order sounds; a sound the browser takes away is asked for again", async ({ browser, request }) => {
  test.setTimeout(150_000);
  const shop = await makeCloudShop(request, "finger");
  const page = await realPage(browser, shop, "/shop/orders");
  await expect.poll(() => page.shown("sounds-blocked"), { timeout: 30_000 }).toBe(true);
  expect(await page.shown("sounds-unmute")).toBe(true);

  await page.finger(spot);
  await expect.poll(() => page.shown("sounds-blocked"), { timeout: 5_000 }).toBe(false);
  expect(await page.shown("sounds-mute")).toBe(true);
  await customerOrder(request, shop.address, { name: "Ann" });
  await expect.poll(() => page.look<number>("(window.__danSounds ?? []).length"), { timeout: 15_000 }).toBe(1);

  // The tablet slept, and the browser took the sound away: the line is back, and a tap turns it on again.
  await page.look("window.__ctx.suspend()");
  await expect.poll(() => page.shown("sounds-blocked"), { timeout: 5_000 }).toBe(true);
  await page.finger(spot);
  await expect.poll(() => page.shown("sounds-blocked"), { timeout: 5_000 }).toBe(false);

  // Opened again, the first press is on the loudspeaker: it turns the sound on, and stays on.
  await page.open();
  await expect.poll(() => page.shown("sounds-unmute"), { timeout: 30_000 }).toBe(true);
  await page.finger(await page.point('[data-testid="sounds-unmute"]'));
  await expect.poll(() => page.shown("sounds-mute"), { timeout: 5_000 }).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(await page.shown("sounds-mute")).toBe(true);
  expect(await page.shown("sounds-blocked")).toBe(false);
  await page.close();
});

test("on the floor plan the line goes only after the press: the first click opens the table, and so does the first tap, with the sound on", async ({ browser, request }) => {
  test.setTimeout(150_000);
  const shop = await makeCloudShop(request, "firstpress");
  await tableService(request, shop);
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  const tables = ["1", "2"].map((name, index) => ({ id: `t${String(index + 1).repeat(16)}`, name, areaId: null }));
  await cloudGraphql(request, "mutation($p: FloorPlanInput!) { saveFloorPlan(plan: $p) { tables { id } } }", { p: { areas: [], tables } }, shop.token);
  const page = await realPage(browser, shop, "/shop/floor");
  const table = '[data-testid="floor-table"][data-table="2"]';
  const ready = async () => (await page.shown("floor-calls-sound")) && (await page.shown("floor-table"));
  const menuOpen = () => page.look<boolean>(`Boolean(document.querySelector('dialog[open], [role="dialog"], [role="menu"]'))`);

  // Dan Pro reaches the page within a minute: opened again until calls are offered.
  await expect(async () => {
    await page.open();
    await expect.poll(ready, { timeout: 4_000 }).toBe(true);
  }).toPass({ timeout: 90_000 });
  const at = await page.point(table);
  await page.mouse("mousePressed", at);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  // Held down for longer than the page takes to look: the line and the table are where they were.
  expect(await page.shown("floor-calls-sound")).toBe(true);
  expect(await page.point(table)).toEqual(at);
  await page.mouse("mouseReleased", at);
  await expect.poll(menuOpen, { timeout: 5_000 }).toBe(true);
  await expect.poll(() => page.shown("floor-calls-sound"), { timeout: 5_000 }).toBe(false);

  await page.open();
  await expect.poll(ready, { timeout: 30_000 }).toBe(true);
  await page.finger(await page.point(table));
  await expect.poll(menuOpen, { timeout: 5_000 }).toBe(true);
  await expect.poll(() => page.shown("floor-calls-sound"), { timeout: 5_000 }).toBe(false);
  await page.close();
});

test("the page asks for the sound at every tap until it is on, also after the browser has refused; one key does it too", async ({ browser, request }) => {
  test.setTimeout(150_000);
  const shop = await makeCloudShop(request, "asksagain");
  const page = await realPage(browser, shop, "/shop/orders");
  const blocked = () => page.shown("sounds-blocked");
  /** Longer than the page takes to look again (a second). */
  const wait = () => new Promise((resolve) => setTimeout(resolve, 1500));

  // The browser never answers the first tap, as it never answers a finger that only touches, and refuses the second.
  await expect.poll(blocked, { timeout: 30_000 }).toBe(true);
  const asked = () => page.look<number>("window.__asked");
  for (const answer of ["nothing", "refuse"]) {
    await page.look(`window.__resume = "${answer}"`);
    const before = await asked();
    await page.finger(spot);
    await wait();
    // More than one part of the page may ask.
    expect(await asked(), `asked at the tap that is answered with ${answer}`).toBeGreaterThan(before);
    expect(await blocked()).toBe(true);
    expect(await page.shown("sounds-unmute")).toBe(true);
  }
  await page.look(`window.__resume = ""`);
  await page.finger(spot);
  await expect.poll(blocked, { timeout: 5_000 }).toBe(false);
  expect(await page.shown("sounds-mute")).toBe(true);
  // On: a tap asks no more.
  await wait();
  const before = await asked();
  await page.finger(spot);
  await wait();
  expect(await asked()).toBe(before);

  // A page opened again, and one key.
  await page.open();
  await expect.poll(blocked, { timeout: 30_000 }).toBe(true);
  await page.key("a");
  await expect.poll(blocked, { timeout: 5_000 }).toBe(false);
  expect(await page.look("window.__ctx.state")).toBe("running");
  await page.close();
});
