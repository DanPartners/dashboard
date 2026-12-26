import { expect, test, type Browser, type Page } from "@playwright/test";
import { adultsOnly, caller, cloud, cloudCommand, cloudGraphql, cloudShopOn, cloudShopSkip, counterOrder, customerSite, makeCloudShop, openAsOwner, orderingSite, type CloudShop } from "./cloud-shop";
import { orderLabel } from "../src/lib/format";
import { unreadable } from "./words";

/*
 * Kitchen screens by station (DAN-133), across the dashboard, the shop's
 * local Dan cloud and the ordering site. On Dan Basic, Settings, Kitchen
 * screens shows locked and there is no Kitchen page. On Dan Pro the owner
 * adds a Wok station (rice and beef) and a Fryer station (appetisers) and
 * sets a ticket late after 5 minutes. Two tablets each pick a station. A
 * customer's order shows on neither until the shop accepts it; then each
 * tablet shows only its own items, with the new-order chime. The board shows
 * which stations are done. Five minutes on, the Wok ticket is red and says
 * Late. Wok taps Done: the order stays in Preparing. Fryer taps Done: the
 * order moves to Ready, on the board and the customer's page. Recall brings
 * it back. Settings, Activity says what was set up.
 *
 * DAN_PICTURES=<folder> also saves pictures of each step there.
 */
test.skip(!cloudShopOn, cloudShopSkip);

const pictures = process.env.DAN_PICTURES ?? "";

async function picture(page: Page, name: string) {
  if (!pictures) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${pictures}/${name}.png` });
}

/** Sound waits for a real tap on the page, as on a tablet (see sounds.spec.ts). */
function soundWaitsForATap() {
  let tapped = false;
  const tap = (event: Event) => {
    if (event.isTrusted) tapped = true;
  };
  window.addEventListener("pointerdown", (event) => event.pointerType === "mouse" && tap(event), true);
  window.addEventListener("pointerup", tap, true);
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

/** A tablet in the kitchen: a browser of its own, so it keeps its own stations. Signed in as the owner, on the Kitchen page. */
async function tablet(browser: Browser, shop: CloudShop, { clock = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, deviceScaleFactor: pictures ? 2 : 1 });
  await context.addInitScript(soundWaitsForATap);
  const page = await context.newPage();
  // The late check counts on this tablet's own clock: one that can be moved on.
  if (clock) await page.clock.install();
  await openAsOwner(page, shop);
  await page.goto("/shop/kitchen");
  return page;
}

const played = (page: Page) => page.evaluate(() => ((window as unknown as { __danSounds?: { key: string }[] }).__danSounds ?? []).map((entry) => entry.key));
const chimes = async (page: Page) => (await played(page)).filter((key) => key.startsWith("kitchen:")).length;
const ticket = (page: Page) => page.getByTestId("kitchen-ticket");
const pick = (page: Page, id: string) => page.locator(`[data-testid="kitchen-pick"][data-station="${id}"]`);

/** A customer's order on the ordering site, to pay at the shop: its number and the token of its page. */
async function placeOrder(page: Page, shop: CloudShop, lines: { number: number; qty: number }[]) {
  const placed = await page.request.post(`${cloud}/graphql?shop=${shop.address}`, {
    headers: { origin: customerSite, "do-connecting-ip": caller() },
    data: {
      query: "mutation($i: PlaceOrderInput!) { placeOrder(input: $i) { token order { number } } }",
      variables: { i: { customerName: "Kai", phone: `07700 9${String(Date.now()).slice(-5)}`, lines, payWith: "at_shop", allergensConfirmed: true, confirmed: ["allergens", "age"] } },
    },
  });
  const answer = (await placed.json()) as { data?: { placeOrder: { token: string; order: { number: number } } }; errors?: { message: string }[] };
  expect(answer.errors, JSON.stringify(answer.errors)).toBeUndefined();
  return { token: answer.data!.placeOrder.token, number: answer.data!.placeOrder.order.number };
}

test("each kitchen station sees its own items of an accepted order, late tickets turn red, and the order is ready when every station is done", async ({ page, browser }) => {
  test.setTimeout(360_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await makeCloudShop(page.request, "kitchen");
  const { catalog } = await cloudGraphql<{ catalog: { categories: { id: string; nameEn: string }[] } }>(page.request, "{ catalog { categories { id nameEn } } }", {}, shop.token);
  const category = (name: string) => catalog.categories.find((entry) => entry.nameEn === name)!.id;

  // On Dan Basic: locked in Settings, Kitchen screens, and no Kitchen page in the menu.
  await openAsOwner(page, shop);
  await page.goto("/shop/settings/kitchen");
  const settings = page.getByTestId("kitchen-settings").filter({ visible: true });
  await expect(settings).toHaveAttribute("data-state", "locked");
  await expect(settings.getByTestId("kitchen-settings-locked")).toContainText("Kitchen screens are part of Dan Pro.");
  await expect(settings.getByTestId("kitchen-station-add")).toHaveCount(0);
  await expect(settings.getByTestId("kitchen-delay")).toBeDisabled();
  await expect(page.locator('a[href="/shop/kitchen"]')).toHaveCount(0);
  await picture(page, "1-settings-basic-locked");

  // Dan moves the shop to Dan Pro: stations can be added.
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  await expect(async () => {
    await page.reload();
    await expect(settings).toHaveAttribute("data-state", "open", { timeout: 3000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  await expect(settings.getByTestId("kitchen-stations-none")).toBeVisible();

  // Wok makes the rice and beef; Fryer the appetisers.
  const station = async (name: string, categories: string[]) => {
    await settings.getByTestId("kitchen-station-add").click();
    const form = page.getByTestId("kitchen-station-form");
    await form.getByTestId("kitchen-station-name-field").fill(name);
    for (const entry of categories) await form.locator(`[data-testid="kitchen-category"][data-category="${category(entry)}"]`).click();
    await form.getByTestId("kitchen-station-save").click();
    await expect(settings.getByTestId("kitchen-settings-note")).toHaveText("Station saved.");
  };
  // A name and at least one category, or Whole orders.
  await settings.getByTestId("kitchen-station-add").click();
  await page.getByTestId("kitchen-station-save").click();
  await expect(page.getByTestId("kitchen-station-error")).toHaveText("Give the station a name, up to 24 characters.");
  await page.getByTestId("kitchen-station-name-field").fill("Wok");
  await page.getByTestId("kitchen-station-save").click();
  await expect(page.getByTestId("kitchen-station-error")).toHaveText("Choose at least one category, or Whole orders.");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("kitchen-station-form")).toHaveCount(0);
  await station("Wok", ["Rice", "Beef"]);
  await station("Fryer", ["Appetisers"]);
  const rows = settings.getByTestId("kitchen-station");
  await expect(rows.getByTestId("kitchen-station-name")).toHaveText(["Wok", "Fryer"]);
  // In the menu's order, whatever order they were picked in.
  await expect(rows.getByTestId("kitchen-station-takes")).toHaveText(["Beef, Rice", "Appetisers"]);
  const wokId = (await rows.nth(0).getAttribute("data-station"))!;
  const fryerId = (await rows.nth(1).getAttribute("data-station"))!;

  // A ticket is late after 5 minutes.
  await expect(settings.getByTestId("kitchen-delay")).toHaveValue("15");
  await settings.getByTestId("kitchen-delay").selectOption("5");
  await expect(settings.getByTestId("kitchen-settings-note")).toHaveText("Saved.");
  await expect(page.locator('a[href="/shop/kitchen"]').filter({ visible: true }).first()).toBeVisible({ timeout: 10_000 });
  await picture(page, "2-settings-stations");

  // Two tablets in the kitchen: each picks its station, and keeps it.
  const wok = await tablet(browser, shop, { clock: true });
  const fryer = await tablet(browser, shop);
  await expect(wok.getByTestId("kitchen-pick-first")).toBeVisible({ timeout: 15_000 });
  await pick(wok, wokId).click();
  await pick(fryer, fryerId).click();
  await expect(pick(wok, wokId)).toHaveAttribute("aria-pressed", "true");
  await expect(pick(wok, fryerId)).toHaveAttribute("aria-pressed", "false");
  await wok.reload();
  await expect(pick(wok, wokId)).toHaveAttribute("aria-pressed", "true");
  for (const screen of [wok, fryer]) await expect(screen.getByTestId("kitchen-empty")).toHaveText("Nothing waiting. Accepted orders show here.");
  // The first tap on each tablet lets the chime play.
  for (const screen of [wok, fryer]) await screen.getByRole("heading", { level: 1 }).first().click();
  await picture(fryer, "3-kitchen-empty");

  // A customer orders egg fried rice and two spring rolls, which only adults may buy here: nothing in the kitchen until the shop accepts it.
  await adultsOnly(page.request, shop, 2);
  const order = await placeOrder(page, shop, [
    { number: 81, qty: 1 },
    { number: 2, qty: 2 },
  ]);
  await page.goto("/shop/orders");
  const docket = page.locator("article", { hasText: orderLabel(order.number) }).filter({ visible: true });
  await expect(docket).toBeVisible({ timeout: 15_000 });
  await docket.getByTestId("docket-paid").click();
  await page.waitForTimeout(1500);
  await expect(ticket(wok)).toHaveCount(0);
  await docket.getByRole("button", { name: "Accept", exact: true }).click();

  // Each station sees its own items, with the chime.
  await expect(ticket(wok)).toHaveCount(1, { timeout: 15_000 });
  await expect(ticket(fryer)).toHaveCount(1, { timeout: 15_000 });
  await expect(ticket(wok).getByTestId("kitchen-number")).toHaveText(orderLabel(order.number));
  await expect(ticket(wok).getByTestId("kitchen-line")).toHaveCount(1);
  await expect(ticket(wok).getByTestId("kitchen-line")).toContainText("Egg fried rice");
  await expect(ticket(fryer).getByTestId("kitchen-line")).toHaveCount(1);
  await expect(ticket(fryer).getByTestId("kitchen-line")).toContainText("Mini vegetable spring rolls");
  await expect(ticket(fryer).getByTestId("kitchen-qty")).toHaveText("2×");
  await expect(ticket(wok).getByTestId("kitchen-other")).toHaveText(["Fryer"]);
  // Every station's ticket says to check the customer's ID, as any of them may hand the order over (DAN-296).
  for (const screen of [wok, fryer]) await expect(ticket(screen).getByTestId("kitchen-age")).toHaveText("18+ CHECK ID");
  // Each item says the allergens that the order kept for it (DAN-308).
  await expect(ticket(wok).getByTestId("line-allergens")).toHaveText(["Allergens: Cereals containing gluten, Eggs, Soya"]);
  await expect(ticket(fryer).getByTestId("line-allergens")).toHaveText(["Allergens: Cereals containing gluten, Soya"]);
  await expect(ticket(wok)).toHaveAttribute("data-late", "false");
  await expect.poll(() => chimes(wok)).toBe(1);
  await expect.poll(() => chimes(fryer)).toBe(1);
  await picture(fryer, "4-fryer-ticket");

  // The board shows which stations are done: none yet.
  await expect(docket.getByTestId("docket-station")).toHaveText(["Wok", "Fryer"], { timeout: 15_000 });
  await expect(docket.getByTestId("docket-station").first()).toHaveAttribute("data-done", "false");

  // Six minutes on: the Wok ticket is late, red, and says so.
  await wok.clock.fastForward("06:00");
  await expect(ticket(wok)).toHaveAttribute("data-late", "true", { timeout: 20_000 });
  await expect(ticket(wok).getByTestId("kitchen-late")).toHaveText("Late");
  await picture(wok, "5-wok-late");

  // Wok is done: its ticket goes, the order stays in Preparing, and Fryer sees Wok done.
  await ticket(wok).getByTestId("kitchen-done").click();
  await expect(ticket(wok)).toHaveCount(0);
  await expect(wok.getByTestId("kitchen-empty")).toBeVisible();
  await expect(ticket(fryer).getByTestId("kitchen-other")).toHaveAttribute("data-done", "true", { timeout: 15_000 });
  await expect(docket.locator('[data-testid="docket-station"][data-done="true"]')).toHaveText(["Wok done"], { timeout: 15_000 });
  await expect(page.locator("section[data-column='preparing'] article", { hasText: orderLabel(order.number) }).filter({ visible: true })).toBeVisible();
  await picture(page, "6-board-wok-done");

  // The customer is watching their order's page.
  const customer = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: pictures ? 2 : 1 })).newPage();
  await customer.goto(`${orderingSite(shop)}/order/${order.token}`);
  await expect(customer.getByTestId("order-status")).toHaveAttribute("data-status", "preparing", { timeout: 15_000 });

  // Fryer is done too: every station is, so the order moves to Ready, on the board and the customer's page.
  await ticket(fryer).getByTestId("kitchen-done").click();
  await expect(ticket(fryer)).toHaveCount(0);
  await expect(page.locator("section[data-column='ready'] article", { hasText: orderLabel(order.number) }).filter({ visible: true })).toBeVisible({ timeout: 15_000 });
  await expect(customer.getByTestId("order-status")).toHaveAttribute("data-status", "ready", { timeout: 15_000 });
  await picture(customer, "7-customer-ready");

  // Fryer tapped Done too soon: Recall brings the ticket back, and the order back to Preparing.
  await fryer.locator(`[data-testid="kitchen-recall"][data-station="${fryerId}"]`).click();
  await expect(fryer.getByTestId("kitchen-note")).toHaveText(`${orderLabel(order.number)} is back on Fryer.`);
  await expect(ticket(fryer)).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator("section[data-column='preparing'] article", { hasText: orderLabel(order.number) }).filter({ visible: true })).toBeVisible({ timeout: 15_000 });
  await expect(customer.getByTestId("order-status")).toHaveAttribute("data-status", "preparing", { timeout: 15_000 });
  await picture(fryer, "8-fryer-recalled");
  await ticket(fryer).getByTestId("kitchen-done").click();
  await expect(page.locator("section[data-column='ready'] article", { hasText: orderLabel(order.number) }).filter({ visible: true })).toBeVisible({ timeout: 15_000 });

  // Settings, Activity: a line for each station and the delay; none for Done or Recall, and each move they made, named as on the board.
  await page.goto("/shop/settings/activity");
  const what = page.getByTestId("activity-what").filter({ visible: true });
  await expect(what.filter({ hasText: "Added a kitchen station · Wok" })).toHaveCount(1, { timeout: 15_000 });
  await expect(what.filter({ hasText: "Added a kitchen station · Fryer" })).toHaveCount(1);
  await expect(what.filter({ hasText: "Set when a kitchen ticket is late · 5 minutes" })).toHaveCount(1);
  await expect(what.filter({ hasText: `Moved order ${orderLabel(order.number)} · Ready` })).toHaveCount(2);
  // Accept, then Recall.
  await expect(what.filter({ hasText: `Moved order ${orderLabel(order.number)} · Preparing` })).toHaveCount(2);
  for (const raw of ["kitchen_done", "kitchen_recall", "Kitchen done"]) await expect(what.filter({ hasText: new RegExp(`^${raw}`) })).toHaveCount(0);
  await picture(page, "9-activity");

  // Held upright with the words enlarged, a ticket still has room for them (DAN-190): as many side by side as the page has room for.
  await cloudGraphql(page.request, "mutation($i: NewItem!) { createItem(input: $i) { id } }", { i: { number: 62, nameEn: "Beef with mushrooms", nameZh: "鮮菇牛肉", pricePence: 780, categoryId: category("Beef") } }, shop.token);
  await counterOrder(page.request, shop, { lines: [{ number: 62, qty: 12 }] });
  await expect(ticket(wok).getByTestId("kitchen-line")).toContainText("Beef with mushrooms", { timeout: 15_000 });
  await wok.setViewportSize({ width: 768, height: 1024 });
  for (const step of ["reading-larger", "reading-larger"]) await wok.getByTestId("corner-tools").getByTestId(step).click();
  await expect.poll(() => unreadable(wok)).toEqual([]);
  await picture(wok, "10-kitchen-upright");

  await customer.context().close();
  await wok.context().close();
  await fryer.context().close();
});
