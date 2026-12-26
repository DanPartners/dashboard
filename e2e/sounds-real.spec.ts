import { expect, test, type Page } from "@playwright/test";
import { checkoutToPay, cloudShopOn, cloudShopSkip, makeCloudShop, orderingSite, signInOwner } from "./cloud-shop";
import { openSettings } from "./settings";

/**
 * The new-order sound (DAN-93) with a real order, on a shop of its own in a
 * local Dan cloud with its ordering site (e2e/cloud-shop.ts).
 */
const played = (page: Page) => page.evaluate(() => ((window as unknown as { __danSounds?: { key: string }[] }).__danSounds ?? []).slice());
/** One way of ordering's tick for one payment (DAN-63). */
const pay = (page: Page, way: "collection", kind: "bankTransfer") => page.getByTestId(`ordering-${way}-${kind}`).filter({ visible: true });

test("a held bank transfer dings once when it starts to wait and once on the Orders page when paid, and a reload replays nothing", async ({ browser, request }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(180_000);
  const shop = await makeCloudShop(request, "sounds");
  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const counter = await ownerContext.newPage();
  await signInOwner(counter, shop);

  // Collection, which the shop takes, can also be paid by bank transfer.
  await openSettings(counter, "ordering");
  await pay(counter, "collection", "bankTransfer").check();
  await counter.getByLabel("Account name").fill("Golden Dragon Ltd");
  await counter.getByLabel("Sort code").fill("12-34-56");
  await counter.getByLabel("Account number").fill("12345678");
  // The form's own button: the bar of changes not saved has another.
  await counter.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(counter.getByTestId("ordering-message")).toContainText("Saved.");
  await counter.getByRole("link", { name: /^Orders/ }).first().click();

  // A second tablet on the Orders page, with the sound on (it is on by default; a tap lets the browser play it).
  const board = await ownerContext.newPage();
  await board.goto("/shop/orders");
  await board.getByRole("heading", { name: "Orders" }).click();
  await expect(board.getByTestId("sounds-mute").filter({ visible: true })).toHaveAttribute("data-unlocked", "true");

  // A customer orders and chooses bank transfer: held off the board, with one 叮 on this device, since it ends by itself (RK, 24 Dec 2026, DAN-272).
  const who = `Sasha ${String(Date.now()).slice(-6)}`;
  const customer = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await customer.goto(orderingSite(shop));
  await customer.getByRole("button", { name: "Add: 81 Egg fried rice", exact: true }).click();
  await customer.goto(`${orderingSite(shop)}/checkout`);
  // Paid as it is placed: it goes without the name and phone (DAN-165), so the ticket is found by its number.
  await checkoutToPay(customer, who, "bank_transfer");
  await customer.getByTestId("send-order").click();
  const reference = (await customer.getByTestId("bank-reference").textContent({ timeout: 15_000 }))!.trim();
  const waiting = counter.getByTestId("awaiting-transfer").filter({ hasText: reference });
  await expect(waiting).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await played(board)).length + (await played(counter)).length).toBe(1);
  await board.waitForTimeout(2000);
  expect([...(await played(board)), ...(await played(counter))].map((entry) => entry.key)).toEqual([expect.stringMatching(/^transfer\|/)]);

  // Marked paid: it lands in New on the board, and one 叮 plays for it on this device. Both tabs are on the
  // Orders page, so whichever sees it first plays it, never both.
  await waiting.getByRole("button", { name: "Paid" }).click();
  const number = customer.getByTestId("order-number");
  await expect(number).toHaveText(/^#\d+$/, { timeout: 20_000 });
  const ticket = board.locator("section[data-column='new'] article[data-order-id]", { has: board.getByTestId("docket-number").getByText((await number.textContent())!.trim(), { exact: true }) });
  await expect(ticket).toBeVisible({ timeout: 20_000 });
  const id = (await ticket.getAttribute("data-order-id"))!;
  const forIt = async () => [...(await played(board)), ...(await played(counter))].filter((entry) => entry.key.startsWith(`${id}|`));
  await expect(async () => expect(await forIt()).toHaveLength(1)).toPass({ timeout: 20_000 });
  await board.waitForTimeout(3000);
  expect(await forIt()).toHaveLength(1);

  // A reload, and the live channel reconnecting with it, replays nothing.
  await board.reload();
  await board.getByRole("heading", { name: "Orders" }).click();
  await expect(board.getByTestId("sounds-mute").filter({ visible: true })).toHaveAttribute("data-unlocked", "true");
  await board.waitForTimeout(3000);
  expect(await played(board)).toEqual([]);
});
