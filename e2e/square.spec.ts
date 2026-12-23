import crypto from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { cloud, cloudGraphql, cloudShopOn, cloudShopSkip, fakeSquare, makeCloudShop, signInOwner, squareSkip, type CloudShop } from "./cloud-shop";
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
  // since Square's own page is blank without it.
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
