import { expect, test } from "@playwright/test";
import { caller, checkoutToPay, cloud, cloudGraphql, customerSite, demoOn, demoSkip, openAsVisitor, sample } from "./cloud-shop";

/*
 * A demo shop's visitor (DAN-111), on the cloud's own demo shops: a real
 * order from the demo's ordering page reaches the board live and the visitor
 * moves it along; the visitor marks a sample Paid; everything else is the
 * owner's, on the screen and in the cloud (`demo_read_only`). The demo is
 * shared with the other specs, so a spec finds its own order by its number.
 */
test.skip(!demoOn, demoSkip);

type Seen = { id: string; number: number; customerName: string; column: string };
const ordersAs = async (request: Parameters<typeof cloudGraphql>[0], token: string) =>
  (await cloudGraphql<{ orders: Seen[] }>(request, "{ orders { id number customerName column } }", {}, token)).orders;

test("an order on a demo's ordering page reaches its visitor's board live, and the visitor moves it along", async ({ page, browser }) => {
  test.skip(!customerSite, "Needs the ordering site as well: see e2e/cloud-shop.ts.");
  test.setTimeout(120_000);
  // Pearl Party: Takoyaki Party is a stall, paid by card before the shop sees the order.
  const token = await openAsVisitor(page, "pearl-party");

  // A customer orders on Pearl Party's ordering page, to pay at the shop.
  const customer = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await customer.goto(`${customerSite}/pearl-party`);
  await customer.getByTestId("choose-3").click();
  await customer.getByTestId("chooser-add").click();
  await customer.goto(`${customerSite}/pearl-party/checkout`);
  await checkoutToPay(customer, "Visitor Spec", "at_shop");
  await customer.getByTestId("send-order").click();
  await expect(customer.getByTestId("order-number")).toHaveText(/^#\d+$/, { timeout: 20_000 });
  const number = Number((await customer.getByTestId("order-number").textContent())!.trim().slice(1));

  // The cloud shows it to the visitor without the customer's name.
  const mine = (await ordersAs(page.request, token)).find((order) => order.number === number)!;
  expect(mine).toMatchObject({ customerName: "", column: "new" });

  // It is on the board in New at once, without a reload: a real order, no Sample on it, no name.
  const ticket = page.locator(`article[data-order-id="${mine.id}"]`).filter({ visible: true });
  await expect(page.locator("section[data-column='new']").filter({ visible: true }).locator(`article[data-order-id="${mine.id}"]`)).toBeVisible({ timeout: 20_000 });
  await expect(ticket.getByTestId("docket-sample")).toHaveCount(0);
  await expect(ticket).not.toContainText("Visitor Spec");
  await expect(ticket.getByTestId("docket-payment")).toContainText("To pay");

  // To pay at the counter: greyed in New, with Mark paid and no Accept, until it is paid (DAN-118, DAN-183).
  const newColumn = page.locator("section[data-column='new']").filter({ visible: true });
  await expect(newColumn.locator(`article[data-to-pay="true"][data-order-id="${mine.id}"]`)).toBeVisible();
  await expect(ticket.getByRole("button", { name: "Accept" })).toHaveCount(0);
  // The visitor marks it paid at the counter: it is no longer greyed, and can be accepted.
  await ticket.getByTestId("docket-paid").click();
  await expect(newColumn.locator(`article[data-to-pay="false"][data-order-id="${mine.id}"]`)).toBeVisible();
  await expect(ticket.getByTestId("docket-paid")).toHaveCount(0);
  await expect(ticket.getByTestId("docket-payment")).toHaveText("Paid");
  // A ticket takes no second press for a moment after the first has landed, so that a double tap counts once (src/lib/tap-guard.ts).
  await page.waitForTimeout(1500);

  // The visitor accepts it: the cloud moves it on, for everyone.
  await ticket.getByRole("button", { name: "Accept" }).click();
  let moved = "new";
  await expect(async () => {
    moved = (await ordersAs(page.request, token)).find((order) => order.id === mine.id)!.column;
    expect(moved).not.toBe("new");
  }).toPass({ timeout: 15_000 });
  await expect(page.locator(`section[data-column='${moved}']`).filter({ visible: true }).locator(`article[data-order-id="${mine.id}"]`)).toBeVisible();
  await customer.context().close();
});

test("a visitor marks a sample Paid in their tab; the cloud refuses a visitor's menu change", async ({ page, browser }) => {
  const token = await openAsVisitor(page);

  // Sample 1, in New, is to pay at the counter: greyed, with Mark paid and no Accept (DAN-118, DAN-183).
  const first = sample(page, 1);
  const newColumn = page.locator("section[data-column='new']").filter({ visible: true });
  await expect(newColumn.locator("article[data-to-pay='true'][data-order-id='sample-1']")).toBeVisible();
  await expect(first.getByTestId("docket-payment")).toContainText("To pay");
  await expect(first.getByRole("button", { name: "Accept" })).toHaveCount(0);
  // Mark paid, on the ticket itself: no longer greyed, and it can be accepted.
  await first.getByTestId("docket-paid").click();
  await expect(newColumn.locator("article[data-to-pay='false'][data-order-id='sample-1']")).toBeVisible();
  await expect(first.getByTestId("docket-paid")).toHaveCount(0);
  await expect(first.getByTestId("docket-payment")).toHaveText("Paid");
  await expect(first.getByRole("button", { name: "Accept" })).toBeVisible();
  // It stays paid in this tab, through a reload.
  await page.reload();
  await expect(sample(page, 1).getByTestId("docket-payment")).toHaveText("Paid");

  // Someone else trying the demo has samples of their own, still to pay: the cloud never saw them.
  const other = await (await browser.newContext()).newPage();
  await openAsVisitor(other);
  await expect(sample(other, 1).getByTestId("docket-payment")).toContainText("To pay");
  await other.context().close();

  // Changing the menu is the owner's: the cloud refuses it before it runs, whatever the screen shows.
  const refused = await page.request.post(`${cloud}/graphql`, {
    headers: { "do-connecting-ip": caller(), authorization: `Bearer ${token}` },
    data: { query: 'mutation { updateItem(id: "takoyaki-1", patch: { soldOut: true }) { id } }' },
  });
  const answer = (await refused.json()) as { data?: unknown; errors?: { extensions?: { code?: string } }[] };
  expect(answer.errors?.[0]?.extensions?.code).toBe("demo_read_only");
  const menu = await cloudGraphql<{ catalog: { items: { id: string; soldOut: boolean }[] } }>(page.request, "{ catalog { items { id soldOut } } }", {}, token);
  expect(menu.catalog.items.find((item) => item.id === "takoyaki-1")?.soldOut).toBe(false);
});

test("a visitor's menu and settings are to look at; the till, the open switch and the activity log are the owner's", async ({ page }) => {
  await openAsVisitor(page);
  // No open switch: whether the demo is open is Dan's. Nor a list of what is left to set up (DAN-220).
  await expect(page.getByTestId("open-switch").filter({ visible: true })).toHaveCount(0);
  await expect(page.getByTestId("first-day")).toHaveCount(0);
  await expect(page.getByTestId("first-day-left")).toHaveCount(0);

  // New order goes back to the board.
  await page.goto("/shop/orders/new");
  await expect(page).toHaveURL(/\/shop\/orders$/);
  await expect(page.getByTestId("visitor-note")).toBeVisible();

  // The menu says it is the owner's to change, with no tools to change it.
  await page.getByRole("link", { name: /^Menu/ }).first().click();
  await expect(page.getByRole("heading", { name: "Menu" }).filter({ visible: true })).toBeVisible();
  await expect(page.getByTestId("visitor-read-only").filter({ visible: true })).toBeVisible();
  await expect(page.getByTestId("menu-tools")).toHaveCount(0);
  await expect(page.getByText("Original Osaka").filter({ visible: true }).first()).toBeVisible();

  // Settings: the three sections the cloud shows a visitor, switched off, and Account for leaving the demo (DAN-161).
  await page.getByRole("link", { name: /^Settings/ }).first().click();
  const sections = page.getByTestId("settings-section").filter({ visible: true });
  await expect(sections).toHaveCount(4);
  expect(await sections.evaluateAll((links) => links.map((link) => link.getAttribute("data-section")))).toEqual(["shop", "ordering", "tables", "account"]);
  await page.locator('[data-testid="settings-section"][data-section="ordering"]').filter({ visible: true }).click();
  const ordering = page.locator('[data-testid="settings-page"][data-section="ordering"]').filter({ visible: true });
  await expect(ordering.getByTestId("visitor-read-only")).toBeVisible();
  // Every field, switch and button on it is switched off.
  const controls = ordering.getByTestId("read-only").locator("input, button, select, textarea");
  expect(await controls.count()).toBeGreaterThan(0);
  expect(await controls.evaluateAll((all) => all.filter((control) => !control.matches(":disabled")).length)).toBe(0);

  // The activity log names people: the owner's only, even by its address.
  await page.goto("/shop/settings/activity");
  await expect(page.getByTestId("visitor-owner-only").filter({ visible: true })).toBeVisible();
  await expect(page.getByTestId("activity")).toHaveCount(0);
});
