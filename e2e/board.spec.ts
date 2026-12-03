import { expect, test } from "@playwright/test";
import { boardOrders, cloud, cloudShopOn, cloudShopSkip, counterOrder, customerOrder, makeCloudShop, openAsOwner } from "./cloud-shop";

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
  const ticket = page.locator("article[data-order-id]", { hasText: `#${online}` });
  await expect(newColumn.locator("[data-split='to_pay'] article", { hasText: `#${online}` })).toBeVisible();
  await expect(ticket.getByRole("button", { name: "Accept" })).toHaveCount(0);
  // The cloud refuses to move it on, by any way of moving it.
  const id = (await boardOrders(page.request, shop)).find((order) => order.number === online)!.id;
  const early = await page.request.post(`${cloud}/graphql`, {
    headers: { authorization: `Bearer ${shop.token}` },
    data: { query: "mutation($id: ID!) { moveOrder(id: $id, column: \"preparing\") { id } }", variables: { id } },
  });
  expect(((await early.json()) as { errors?: { extensions?: { code?: string } }[] }).errors?.[0]?.extensions?.code).toBe("payment_due");

  // The owner took the other at the counter: it starts in Preparing, and is not held.
  await expect(page.locator("section[data-column='preparing'] article", { hasText: `#${counter.number}` })).toBeVisible();

  // Marked Paid: across to Paid, then accepted into Preparing.
  await ticket.getByTestId("docket-paid").click();
  await expect(newColumn.locator("[data-split='paid'] article", { hasText: `#${online}` })).toBeVisible();
  await expect(ticket.getByTestId("docket-payment")).toHaveText("Paid");
  await ticket.getByRole("button", { name: "Accept" }).click();
  await expect(page.locator("section[data-column='preparing'] article", { hasText: `#${online}` })).toBeVisible();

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
  await expect(toPay.locator("article", { hasText: `#${first}` })).toBeVisible();
  const [above, below] = await Promise.all([toPay.boundingBox(), paid.boundingBox()]);
  expect(above!.y + above!.height).toBeLessThanOrEqual(below!.y);
});
