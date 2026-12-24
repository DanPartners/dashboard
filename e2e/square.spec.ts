import crypto from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { boardOrders, caller, cloud, cloudGraphql, cloudShopOn, cloudShopSkip, customerSite, fakeSquare, makeCloudShop, signInOwner, squareSkip, type CloudShop } from "./cloud-shop";
import { openSettings } from "./settings";

/**
 * A shop takes its card payments on its own Square account (DAN-98, DAN-243):
 * the owner makes Square the POS, connects, picks where orders go, matches an
 * item and disconnects, on a shop of its own in a local Dan cloud with the
 * stand-in Square (e2e/stand-ins/fake-square.mjs). Never the real Square.
 */
test.skip(!cloudShopOn, cloudShopSkip);
test.skip(!fakeSquare, squareSkip);

const seen = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

const SQUARE = "https://square.test";

/**
 * Square's page, from the stand-in, for one seller: its id there. The dashboard goes only to an https address, as
 * Square's is, and the stand-in has none, so the browser is given one for it.
 */
async function asSeller(page: Page): Promise<string> {
  const merchant = `ML_${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
  await page.context().route(`${cloud}/graphql`, async (route) => {
    if (!route.request().postData()?.includes("connectSquare(")) return route.fallback();
    const answer = await route.fetch();
    await route.fulfill({ response: answer, body: (await answer.text()).replace(fakeSquare, SQUARE) });
  });
  await page.context().route(`${SQUARE}/**`, async (route) => {
    const answer = await fetch(`${route.request().url().replace(SQUARE, fakeSquare)}&seller=${merchant}`);
    await route.fulfill({ contentType: "text/html; charset=utf-8", body: await answer.text() });
  });
  return merchant;
}

/** On Integrations: Square chosen as the POS, and its page open. */
async function chooseSquare(page: Page, shop: CloudShop) {
  await signInOwner(page, shop);
  await openSettings(page, "integrations");
  const square = page.locator('[data-integration="square"]').filter({ visible: true });
  await expect(square).toHaveAttribute("data-state", "disabled", { timeout: 15_000 });
  await square.click();
  await expect(page.getByTestId("pos-switch-dialog")).toBeVisible();
  await page.getByTestId("pos-switch-confirm").click();
  await expect(square).not.toHaveAttribute("data-state", "disabled");
  await square.click();
  await expect(page).toHaveURL(/\/shop\/settings\/integrations\/square$/);
}

/** Presses Connect: Square's page, in a tab of its own while Dan is on Square's test system. */
async function toSquare(page: Page): Promise<Page> {
  const opening = page.waitForEvent("popup");
  await seen(page, "square-connect").click();
  const tab = await opening;
  await expect(tab.getByRole("heading", { name: "Let Dan use your Square account?" })).toBeVisible();
  return tab;
}

const cards = async (page: Page, shop: CloudShop) =>
  (await cloudGraphql<{ payments: { squareReady: boolean; cardPayments: boolean } }>(page.request, "{ payments { squareReady cardPayments } }", {}, shop.token)).payments;

test("the owner connects Square, picks a location, matches an item and disconnects", async ({ page, request }) => {
  test.setTimeout(120_000);
  const shop = await makeCloudShop(request, "square");
  const merchant = await asSeller(page);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await chooseSquare(page, shop);

  // The POS was chosen on Integrations: this page does not ask again. It says what Square's test system needs first,
  // since Square's own page refuses without it.
  await expect(page.getByTestId("till-picker").filter({ visible: true })).toHaveCount(0);
  await expect(seen(page, "square-sandbox")).toContainText("Square Dashboard");
  await expect(seen(page, "square-sandbox").getByRole("link")).toHaveAttribute("href", "https://developer.squareup.com/apps");

  const tab = await toSquare(page);
  // Whatever Square shows, this page is still here and says what to do.
  await expect(seen(page, "square-opened")).toBeVisible();
  await tab.getByRole("link", { name: "Allow" }).click();
  await expect(tab).toHaveURL(/\/shop\/settings\/integrations\/square$/, { timeout: 20_000 });
  await expect(tab.getByTestId("square-integration").filter({ visible: true })).not.toContainText("squareKey");

  // Two locations in pounds, and the one in euros is not offered.
  const location = seen(tab, "square-location");
  await expect(location.locator("option")).toHaveText(["Choose…", "High Street", "Harbour"], { timeout: 15_000 });
  await expect(seen(tab, "square-on")).toHaveCount(0);
  expect(await cards(page, shop)).toMatchObject({ squareReady: false });
  await location.selectOption({ label: "High Street" });
  await seen(tab, "square-save-location").click();
  await expect(seen(tab, "square-on")).toHaveText("Square is connected. Customers can pay by card, and paid orders appear on Square.");
  expect(await cards(page, shop)).toEqual({ squareReady: true, cardPayments: true });

  // The first tab follows once the owner is back on it, and Integrations says connected.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(seen(page, "square-on")).toBeVisible({ timeout: 15_000 });
  await tab.close();

  // The location can be changed later.
  await seen(page, "square-location").selectOption({ label: "Harbour" });
  await seen(page, "square-save-location").click();
  await expect(seen(page, "square-save-location")).toHaveCount(0);
  await page.reload();
  await expect(seen(page, "square-location").locator("option:checked")).toHaveText("Harbour", { timeout: 15_000 });

  // An item matched with Square's own, for Square's reports, and taken off again.
  await seen(page, "square-map").locator("summary").click();
  await seen(page, "square-map-item").selectOption({ label: "81. Egg fried rice" });
  await seen(page, "square-map-square").selectOption({ label: "Egg fried rice" });
  await seen(page, "square-map-add").click();
  await expect(seen(page, "square-map-list")).toContainText("Square: Egg fried rice");
  await seen(page, "square-map-list").getByRole("button").click();
  await expect(seen(page, "square-map-list")).toHaveCount(0);

  await openSettings(page, "integrations");
  await expect(page.locator('[data-integration="square"]').filter({ visible: true })).toHaveAttribute("data-state", "connected", { timeout: 15_000 });
  await page.locator('[data-integration="square"]').filter({ visible: true }).click();

  // Disconnecting asks first, and Square is told: Dan's access ends there too.
  await seen(page, "square-disconnect").click();
  await expect(page.getByTestId("square-disconnect-dialog")).toBeVisible();
  await page.getByTestId("square-disconnect-confirm").click();
  await expect(seen(page, "square-connect")).toBeVisible({ timeout: 15_000 });
  await expect(seen(page, "square-on")).toHaveCount(0);
  const state = (await (await request.get(`${fakeSquare}/__state?merchant=${merchant}`)).json()) as { revoked: unknown[] };
  expect(state.revoked).toHaveLength(1);
  expect(await cards(page, shop)).toEqual({ squareReady: false, cardPayments: false });
});

test("an owner who says no at Square, or comes back too late, is told so on Dan's page", async ({ page, request }) => {
  test.setTimeout(90_000);
  const shop = await makeCloudShop(request, "square-no");
  await asSeller(page);
  await chooseSquare(page, shop);
  const tab = await toSquare(page);
  const allow = await tab.getByRole("link", { name: "Allow" }).getAttribute("href");
  await tab.getByRole("link", { name: "Deny" }).click();
  await expect(seen(tab, "square-returned")).toHaveAttribute("data-returned", "denied", { timeout: 20_000 });
  await expect(seen(tab, "square-connect")).toBeVisible();
  // The same trip to Square, used a second time.
  await tab.goto(allow!);
  await expect(seen(tab, "square-returned")).toHaveAttribute("data-returned", "expired", { timeout: 20_000 });
  expect(await cards(page, shop)).toMatchObject({ squareReady: false });
});

/** Connects the shop's Square and comes back to its page, in the tab it finished in. */
async function connected(page: Page): Promise<Page> {
  const tab = await toSquare(page);
  await tab.getByRole("link", { name: "Allow" }).click();
  await expect(seen(tab, "square-locations")).toBeVisible({ timeout: 20_000 });
  return tab;
}

test("a location that cannot take cards is shown but cannot be chosen, and the owner is told when the one in use stops", async ({ page, request }) => {
  test.setTimeout(120_000);
  const shop = await makeCloudShop(request, "square-cards");
  const merchant = await asSeller(page);
  const cardsOff = (names: string) => request.post(`${fakeSquare}/__cards?merchant=${merchant}&off=${encodeURIComponent(names)}`);
  await cardsOff("High Street,Harbour");
  await chooseSquare(page, shop);
  const tab = await connected(page);
  const location = seen(tab, "square-location");
  await expect(location.locator("option")).toHaveText(["Choose…", "High Street (cannot take cards yet)", "Harbour (cannot take cards yet)"]);
  await expect(location.locator("option:disabled")).toHaveCount(2);
  await expect(seen(tab, "square-location-no-cards")).toBeVisible();
  await expect(seen(tab, "square-on")).toHaveCount(0);

  // Finished at Square for one of them: it can be chosen now.
  await cardsOff("Harbour");
  await tab.reload();
  await location.selectOption({ label: "High Street" });
  await seen(tab, "square-save-location").click();
  await expect(seen(tab, "square-on")).toBeVisible({ timeout: 15_000 });
  await expect(location.locator("option:disabled")).toHaveText(["Harbour (cannot take cards yet)"]);

  // Square stops cards at the one in use: said here, and on Integrations.
  await cardsOff("High Street");
  await tab.reload();
  await expect(seen(tab, "square-cards-off")).toContainText("customers' cards will be refused", { timeout: 15_000 });
  await expect(seen(tab, "square-on")).toHaveCount(0);
  await openSettings(tab, "integrations");
  await expect(tab.locator('[data-integration="square"]').filter({ visible: true })).toHaveAttribute("data-state", "attention", { timeout: 15_000 });
});

/** An order a customer paid by card on the shop's Square, as it is on the board. */
async function paidOnSquare(request: APIRequestContext, shop: CloudShop) {
  const customer = async <T>(query: string, variables: Record<string, unknown>): Promise<T> => {
    const answer = await request.post(`${cloud}/graphql?shop=${shop.address}`, { headers: { origin: customerSite, "do-connecting-ip": caller() }, data: { query, variables } });
    const body = (await answer.json()) as { data?: T; errors?: { message: string }[] };
    expect(body.errors, JSON.stringify(body.errors)).toBeUndefined();
    return body.data!;
  };
  const input = { customerName: "Alex", phone: "07700 900556", lines: [{ number: 80, qty: 1 }], payWith: "card", allergensConfirmed: true };
  const { placeOrder } = await customer<{ placeOrder: { token: string } }>("mutation($i: PlaceOrderInput!) { placeOrder(input: $i) { token } }", { i: input });
  const { paySquareOrder } = await customer<{ paySquareOrder: { number: number } }>("mutation($t: String!) { paySquareOrder(token: $t, sourceId: \"cnon:ok\") { number } }", { t: placeOrder.token });
  return (await boardOrders(request, shop)).find((row) => row.number === paySquareOrder.number)!;
}

test("an order cancelled in Dan is cancelled on Square, and Activity says so when Square keeps it", async ({ page, request }) => {
  test.setTimeout(120_000);
  const shop = await makeCloudShop(request, "square-cancel");
  const merchant = await asSeller(page);
  await chooseSquare(page, shop);
  const tab = await connected(page);
  await seen(tab, "square-location").selectOption({ label: "High Street" });
  await seen(tab, "square-save-location").click();
  await expect(seen(tab, "square-on")).toBeVisible({ timeout: 15_000 });

  /** Paid by a customer, then cancelled by the owner. */
  const paidAndCancelled = async () => {
    const order = await paidOnSquare(request, shop);
    await cloudGraphql(request, "mutation($id: ID!) { cancelOrder(id: $id) { status } }", { id: order.id }, shop.token);
  };
  const onSquare = async () => {
    const state = (await (await request.get(`${fakeSquare}/__state?merchant=${merchant}`)).json()) as { orders: Record<string, { fulfillments: { state: string }[] }>; refunds: unknown[] };
    return { states: Object.values(state.orders).map((order) => order.fulfillments[0].state), refunds: state.refunds.length };
  };

  await paidAndCancelled();
  await expect.poll(onSquare, { timeout: 30_000 }).toEqual({ states: ["CANCELED"], refunds: 1 });

  // Square will not have it changed: the refund is made all the same, and the owner is told what to do.
  await request.post(`${fakeSquare}/__orders/keep?merchant=${merchant}`);
  await paidAndCancelled();
  await expect.poll(onSquare, { timeout: 30_000 }).toEqual({ states: ["CANCELED", "PROPOSED"], refunds: 2 });
  await tab.goto("/shop/settings/activity");
  const told = tab.locator('[data-testid="activity-entry"][data-action="square_cancel_failed"]').filter({ visible: true });
  await expect(told).toHaveCount(1);
  await expect(told.getByTestId("activity-what")).toContainText("cancel it there");
});

test("a paid order changed in Dan moves on and is noted on Square, and its page says Square shows the first items", async ({ page, request }) => {
  test.setTimeout(120_000);
  const shop = await makeCloudShop(request, "square-change");
  const merchant = await asSeller(page);
  await chooseSquare(page, shop);
  const tab = await connected(page);
  await seen(tab, "square-location").selectOption({ label: "High Street" });
  await seen(tab, "square-save-location").click();
  await expect(seen(tab, "square-on")).toBeVisible({ timeout: 15_000 });

  type OnSquare = { state: string; line_items: { quantity: string }[]; fulfillments: { state: string; pickup_details: { note: string; recipient: { display_name: string } } }[] };
  const onSquare = async () => {
    const { orders } = (await (await request.get(`${fakeSquare}/__state?merchant=${merchant}`)).json()) as { orders: Record<string, OnSquare> };
    return Object.values(orders).map(({ state, line_items, fulfillments: [part] }) => `${state} ${part.state} ${line_items[0].quantity} ${part.pickup_details.recipient.display_name}: ${part.pickup_details.note}`);
  };
  const owner = (query: string, variables: Record<string, unknown>) => cloudGraphql(request, query, variables, shop.token);
  const edit = (id: string, input: Record<string, unknown>) => owner("mutation($id: ID!, $i: OrderEditInput!) { editOrder(id: $id, input: $i) { id } }", { id, i: input });
  const move = (id: string, column: string) => owner("mutation($id: ID!, $c: ID!) { moveOrderTo(id: $id, column: $c) { id } }", { id, c: column });

  // Who it is for, and a step on: nothing to tell the shop.
  const order = await paidOnSquare(request, shop);
  await edit(order.id, { customerName: "Sam", notes: "No nuts" });
  await move(order.id, "preparing");
  await expect.poll(onSquare, { timeout: 30_000 }).toEqual(["OPEN RESERVED 1 Sam: Collection. Note: No nuts"]);
  await tab.goto(`/shop/orders/${order.id}`);
  await expect(seen(tab, "paid-difference")).toHaveCount(0);
  await expect(seen(tab, "square-first-note")).toHaveCount(0);

  // The items: Square keeps the first ones. The order's page says so, and Square's note does.
  await edit(order.id, { lines: [{ number: 80, qty: 2 }] });
  await expect(seen(tab, "square-first-note")).toHaveText("The items changed after this was paid on Square. Square still shows the first version.", { timeout: 15_000 });
  await expect(seen(tab, "paid-difference")).toBeVisible();
  // The difference is the shop's to settle, on Square (DAN-273).
  await seen(tab, "order-open-details").click();
  await expect(seen(tab, "edit-paid-ask")).toHaveText("Ask the customer before you change a paid order. Dan does not collect or refund the difference: do that yourself, in person or in Square.");
  await seen(tab, "order-back").click();
  await expect.poll(onSquare, { timeout: 30_000 }).toEqual(["OPEN RESERVED 1 Sam: Items changed in Dan. Collection. Note: No nuts"]);

  // Handed over: closed there too.
  await move(order.id, "completed");
  await expect.poll(onSquare, { timeout: 30_000 }).toEqual(["COMPLETED COMPLETED 1 Sam: Items changed in Dan. Collection. Note: No nuts"]);

  // Square will not have the next one changed: Activity says what to do.
  const other = await paidOnSquare(request, shop);
  await request.post(`${fakeSquare}/__orders/keep?merchant=${merchant}`);
  await move(other.id, "ready");
  await tab.goto("/shop/settings/activity");
  const told = tab.locator('[data-testid="activity-entry"][data-action="square_update_failed"]').filter({ visible: true });
  await expect(async () => {
    await tab.reload();
    await expect(told).toHaveCount(1, { timeout: 3_000 });
  }).toPass({ timeout: 40_000 });
  await expect(told.getByTestId("activity-what")).toContainText("update the order there");
});
