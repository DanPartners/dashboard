import { expect, test, type Page } from "@playwright/test";
import { expectPinCannotSee, openSettings, STAFF_NAME } from "./settings";

/**
 * The new-order sound (DAN-93) with a real shop server syncing to a cloud,
 * and the customer site (same environment as ordering.spec.ts):
 *
 *   DAN_E2E_SERVER_URL=… DAN_E2E_CLOUD_URL=… DAN_E2E_OWNER_EMAIL=… DAN_E2E_OWNER_PASSWORD=… \
 *   DAN_E2E_PIN=… DAN_E2E_CUSTOMER_ORIGIN=http://localhost:3001 npx playwright test sounds-real
 *
 * It changes the shop's settings and puts them back at the end.
 */
const server = process.env.DAN_E2E_SERVER_URL;
const cloud = process.env.DAN_E2E_CLOUD_URL;
const ownerEmail = process.env.DAN_E2E_OWNER_EMAIL ?? "";
const ownerPassword = process.env.DAN_E2E_OWNER_PASSWORD ?? "";
const pin = process.env.DAN_E2E_PIN ?? "";
const customerSite = process.env.DAN_E2E_CUSTOMER_ORIGIN;

const played = (page: Page) => page.evaluate(() => ((window as unknown as { __danSounds?: { key: string }[] }).__danSounds ?? []).slice());
const sw = (page: Page, key: string) => page.getByTestId(`switch-${key}`);
async function turn(page: Page, key: string, on: boolean) {
  if ((await sw(page, key).getAttribute("aria-checked")) !== String(on)) await sw(page, key).click();
  await expect(sw(page, key)).toHaveAttribute("aria-checked", String(on));
}

async function signIn(page: Page, who: "owner" | "pin") {
  await page.goto("/connect");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
  await page.getByLabel("Shop server").fill(server!);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  if (who === "owner") {
    await page.getByLabel("Email").fill(ownerEmail);
    await page.getByLabel("Password").fill(ownerPassword);
  } else {
    await page.getByRole("button", { name: "PIN", exact: true }).click();
    await page.getByLabel("Your name").fill(STAFF_NAME);
    await page.getByLabel("PIN").fill(pin);
  }
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
}

test("a held bank transfer stays quiet, dings once on the Orders page when paid, and a reload replays nothing", async ({ browser }) => {
  test.skip(!server || !cloud || !ownerEmail || !pin || !customerSite, "Set the shop server, cloud, owner, PIN and customer site to run this.");
  test.setTimeout(180_000);
  const staffContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const counter = await staffContext.newPage();
  await signIn(counter, "owner");

  // Collection paid by bank transfer.
  await openSettings(counter, "ordering");
  await turn(counter, "collection", true);
  await turn(counter, "bankTransfer", true);
  await counter.getByLabel("Account name").fill("Golden Dragon Ltd");
  await counter.getByLabel("Sort code").fill("12-34-56");
  await counter.getByLabel("Account number").fill("12345678");
  await counter.getByRole("button", { name: "Save", exact: true }).click();
  await expect(counter.getByTestId("ordering-message")).toContainText("Saved.");
  await counter.getByRole("link", { name: /^Orders/ }).first().click();

  // A second tablet on the Orders page, with the sound on (it is on by default; a tap lets the browser play it).
  const board = await staffContext.newPage();
  await board.goto("/shop/orders");
  await board.getByRole("heading", { name: "Orders" }).click();
  await expect(board.getByTestId("sounds-mute").filter({ visible: true })).toHaveAttribute("data-unlocked", "true");

  // A customer orders and chooses bank transfer: held off the board, no 叮.
  const who = `Sasha ${String(Date.now()).slice(-6)}`;
  const customer = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await expect(async () => {
    await customer.goto(`${customerSite}/`);
    await customer.getByRole("button", { name: /Rice/ }).first().click();
    await customer.getByRole("button", { name: /^Add: 81/ }).click({ timeout: 3000 });
    await customer.goto(`${customerSite}/checkout`);
    await customer.getByTestId("pay-bank_transfer").check({ timeout: 3000 });
  }).toPass({ timeout: 30_000 });
  await customer.getByTestId("allergen-confirm").check();
  await customer.getByLabel("Name").fill(who);
  await customer.getByLabel("Phone").fill(`07700 9${String(Date.now()).slice(-5)}`);
  await customer.getByTestId("send-order").click();
  const reference = (await customer.getByTestId("bank-reference").textContent({ timeout: 15_000 }))!.trim();
  const waiting = counter.getByTestId("awaiting-transfer").filter({ hasText: reference });
  await expect(waiting).toBeVisible({ timeout: 20_000 });
  await board.waitForTimeout(2000);
  expect(await played(board)).toEqual([]);

  // Marked paid: it lands in New on the board, and one 叮 plays for it.
  await waiting.getByRole("button", { name: "Paid" }).click();
  const ticket = board.locator("section[data-column='new'] article[data-order-id]", { hasText: who });
  await expect(ticket).toBeVisible({ timeout: 20_000 });
  const id = (await ticket.getAttribute("data-order-id"))!;
  const forIt = async () => (await played(board)).filter((entry) => entry.key.startsWith(`${id}|`));
  await expect(async () => expect(await forIt()).toHaveLength(1)).toPass({ timeout: 20_000 });
  await board.waitForTimeout(3000);
  expect(await forIt()).toHaveLength(1);

  // A reload, and the live channel reconnecting with it, replays nothing.
  await board.reload();
  await board.getByRole("heading", { name: "Orders" }).click();
  await expect(board.getByTestId("sounds-mute").filter({ visible: true })).toHaveAttribute("data-unlocked", "true");
  await board.waitForTimeout(3000);
  expect(await played(board)).toEqual([]);

  // The counter PIN does not see the board's set-up (RK, 27 Nov 2026), and there is no sounds editor anywhere (DAN-93).
  const pinPage = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await signIn(pinPage, "pin");
  await expectPinCannotSee(pinPage, "flow");
  await expect(pinPage.getByTestId("board-presets")).toHaveCount(0);

  // Put the shop back as it was.
  await openSettings(counter, "ordering");
  await turn(counter, "bankTransfer", false);
  await counter.getByRole("button", { name: "Save", exact: true }).click();
  await expect(counter.getByTestId("ordering-message")).toContainText("Saved.");
});
