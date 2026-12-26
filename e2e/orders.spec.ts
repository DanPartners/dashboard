import { expect, test, type Page } from "@playwright/test";
import { boardOrders, cloudGraphql, cloudShopOn, cloudShopSkip, counterOrder, customerOrder, makeCloudShop, moveTo, openAsOwner, paidCardOrder, tableService, type CloudShop } from "./cloud-shop";
import { addDish, backToOrders, placeOrder } from "./create-order";
import { changeShopType } from "./settings";
import { orderLabel } from "../src/lib/format";

/**
 * The Orders page: the board or a list, and New order (picked from the
 * menu: there is no keypad, DAN-91). Then the owner's changes to an order,
 * and cancelling one. Each on a shop of its own in a local Dan cloud
 * (e2e/cloud-shop.ts), with the orders it needs placed first.
 */
test.skip(!cloudShopOn, cloudShopSkip);
test.setTimeout(150_000);

async function openShop(page: Page, shop: CloudShop) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openAsOwner(page, shop);
}

/** Words of the list that are cut short, or drawn over the words beside them. */
const crowded = (page: Page) =>
  page.getByTestId("orders-list").evaluate((list) => {
    const wrong: string[] = [];
    const rows = [...list.querySelectorAll("[data-testid='list-headings'], [data-testid='list-row'] button[aria-expanded]")].filter((row) => row.checkVisibility());
    for (const row of rows) {
      const cells = ([...row.children] as HTMLElement[]).filter((cell) => cell.checkVisibility() && cell.textContent!.trim());
      const words = cells.map((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        const lines = [...range.getClientRects()].filter((line) => line.width > 0);
        return { cell, lines };
      });
      for (const { cell } of words) if (cell.scrollWidth > cell.clientWidth + 1) wrong.push(`${cell.textContent}: cut`);
      for (const [at, one] of words.entries())
        for (const other of words.slice(at + 1))
          if (one.lines.some((a) => other.lines.some((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 4)))
            wrong.push(`${one.cell.textContent}: over ${other.cell.textContent}`);
    }
    return { rows: rows.length, wrong };
  });

test("the list keeps every word whole and apart at every width, on the page's own room and not the window's (DAN-190)", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "list-room");
  await customerOrder(page.request, shop.address, { name: "Mrs Wong" });
  await paidCardOrder(page.request, shop, "Tom Bradley");
  const collected = await counterOrder(page.request, shop, { name: "Ann Hill" });
  await moveTo(page.request, shop, collected.id, "completed");
  await openShop(page, shop);
  await page.getByTestId("orders-layout-list").click();
  await expect(page.getByTestId("list-row")).toHaveCount(3);
  const headings = page.getByTestId("list-headings");
  // Room for a table: its headings are over its columns. Less, and a row takes two lines, with no headings.
  for (const [width, table] of [[1440, true], [1280, true], [1194, false], [1024, false], [834, false], [768, false], [390, false]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await expect(headings, `${width} wide`).toBeVisible({ visible: table });
    await expect.poll(async () => (await crowded(page)).wrong, { message: `${width} wide` }).toEqual([]);
  }
  // The menu put away gives the list more room.
  await page.setViewportSize({ width: 1194, height: 834 });
  await page.getByTestId("menu-toggle").filter({ visible: true }).click();
  await expect(headings).toBeVisible();
  await expect.poll(async () => (await crowded(page)).wrong).toEqual([]);
  // Larger words need more room, so the table gives way.
  for (let i = 0; i < 2; i++) await page.getByTestId("corner-tools").getByTestId("reading-larger").click();
  await expect(headings).toBeHidden();
  for (const width of [1194, 1024, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => (await crowded(page)).wrong, { message: `largest words, ${width} wide` }).toEqual([]);
  }
});

test("orders as a list: searched, narrowed, opened and moved on; the choice is kept on the device", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "list");
  // Customers' orders in New, two of them from Mrs Wong; two taken at the counter, one of them since collected.
  await customerOrder(page.request, shop.address, { name: "Mrs Wong", phone: "07700 900101" });
  await customerOrder(page.request, shop.address, { name: "Mrs Wong", phone: "07700 900102", lines: [{ number: 2, qty: 1 }] });
  await customerOrder(page.request, shop.address, { name: "Aisha Khan", phone: "07700 900219" });
  await customerOrder(page.request, shop.address, { name: "Tom Bradley", phone: "07700 900333" });
  const duck = await counterOrder(page.request, shop, { name: "Mr Lee", lines: [{ number: 1, qty: 1 }] });
  const collected = await counterOrder(page.request, shop, { name: "Ann Hill" });
  await moveTo(page.request, shop, collected.id, "completed");
  const preparing = orderLabel(duck.number);
  await openShop(page, shop);
  // (Pages visited before can stay in the document, hidden: the one in view.)
  const screen = page.locator("[data-orders-layout]").filter({ visible: true });
  await expect(screen).toHaveAttribute("data-orders-layout", "board");
  await page.getByTestId("orders-layout-list").click();
  await expect(screen).toHaveAttribute("data-orders-layout", "list");
  const rows = page.getByTestId("list-row");
  await expect(rows.first()).toBeVisible();
  const all = await rows.count();
  expect(all).toBeGreaterThan(5);
  // The shop's orders fit one page: the list says it has reached the end.
  await expect(page.getByTestId("list-end")).toHaveText("That is every order.");

  // Newest first.
  const numbers = (await rows.getByTestId("list-number").allTextContents()).map((text) => Number(text.replace("#", "")));
  expect(numbers).toEqual([...numbers].sort((a, b) => b - a));

  // By name, in any case; by number; by phone digits.
  const search = page.getByTestId("list-search");
  await search.fill("WONG");
  await expect(rows.first().getByTestId("list-customer")).toContainText("Mrs Wong");
  for (const customer of await rows.getByTestId("list-customer").allTextContents()) expect(customer).toContain("Mrs Wong");
  expect(await rows.count()).toBeLessThan(all);
  await search.fill(preparing);
  await expect(rows).toHaveCount(1);
  await expect(rows.getByTestId("list-number")).toHaveText(preparing);
  await search.fill("900 219");
  await expect(rows.first().getByTestId("list-customer")).toContainText("Aisha Khan");
  for (const customer of await rows.getByTestId("list-customer").allTextContents()) expect(customer).toContain("07700 900219");
  await search.fill("nobody at all");
  await expect(page.getByTestId("list-none")).toHaveText("No orders match.");
  await search.fill("");
  await expect(rows).toHaveCount(all);

  // Open, completed, cancelled.
  const which = page.getByTestId("list-which");
  await which.selectOption("completed");
  await expect(rows.first()).toHaveAttribute("data-status", "completed");
  for (const row of await rows.all()) await expect(row).toHaveAttribute("data-status", "completed");
  await which.selectOption("open");
  await expect(rows.first()).not.toHaveAttribute("data-status", "completed");
  for (const row of await rows.all()) await expect(row).toHaveAttribute("data-status", /^(new|preparing|ready)$/);
  await which.selectOption("all");

  // Today only (each row then says a time and no date; just after midnight there may be none), then every day again.
  // (Every order here is today's: the cloud dates an order as it is placed.)
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(page.getByTestId("list-day")).not.toHaveValue("");
  await expect(async () => {
    const times = await rows.getByTestId("list-time").allTextContents();
    expect(times.length).toBeLessThanOrEqual(all);
    for (const time of times) expect(time.trim()).toMatch(/^\d{2}:\d{2}$/);
    if (times.length === 0) await expect(page.getByTestId("list-none")).toBeVisible();
  }).toPass();
  await page.getByRole("button", { name: "All days" }).click();
  await expect(rows).toHaveCount(all);

  // A row opens its docket; the order moves on from there, and the row follows.
  const row = page.locator('[data-testid="list-row"]', { has: page.getByText(preparing, { exact: true }) });
  await expect(row.getByTestId("list-where")).toHaveText("Preparing");
  await row.getByRole("button").first().click();
  const docket = row.getByTestId("list-docket");
  await expect(docket).toContainText("Crispy aromatic duck");
  await docket.getByRole("button", { name: "Ready", exact: true }).click();
  await expect(row.getByTestId("list-where")).toHaveText("Ready");
  await expect(row).toHaveAttribute("data-status", "ready");

  // The list is this device's choice from now on; the board is one tap away.
  await page.reload();
  await expect(screen).toHaveAttribute("data-orders-layout", "list");
  await expect(rows.first()).toBeVisible();
  await page.getByTestId("orders-layout-board").click();
  await expect(page.locator("section[data-column='ready'] article", { hasText: preparing })).toBeVisible();
});

test("new order: picked from the menu, paid now or later, and To pay finds what is still to pay", async ({ page }) => {
  await openShop(page, await makeCloudShop(page.request, "neworder"));
  // The Till is no longer in the menu: Create order is the last thing in the board's New column (DAN-172).
  await expect(page.getByRole("link", { name: /^Till/ })).toHaveCount(0);
  await page.getByTestId("create-order").click();
  await expect(page).toHaveURL(/\/shop\/orders\/new$/);
  await expect(page.getByRole("heading", { name: "Create order" })).toBeVisible();
  // At this width new order is one till screen, the whole screen: the menu on the left, the order on the right (DAN-82).
  await expect(page.locator('[data-testid="create-order"][data-layout="till"]')).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Dan" }).filter({ visible: true })).toHaveCount(0);
  // There is no keypad (DAN-91): items are picked from the menu.
  await expect(page.getByTestId("create-mode-till")).toHaveCount(0);
  // The shop takes collection orders: a manual order is Collection, and nothing else (DAN-91).
  const kind = page.getByTestId("order-kind");
  await expect(kind.getByRole("button")).toHaveText(["Collection"]);
  await expect(kind.getByTestId("kind-collection")).toHaveAttribute("aria-pressed", "true");
  // The order's panel says so too, in the same word (DAN-211, text 59).
  await expect(page.getByTestId("till-order").getByTestId("order-goes")).toHaveText("Collection");

  // From the menu: a category, a search by number, a search by name.
  const picker = page.getByTestId("till-menu").getByTestId("menu-picker");
  const dishes = picker.getByTestId("menu-picker-dish");
  // The shop's six items (e2e/cloud-shop.ts).
  await expect(dishes).toHaveCount(6);
  await picker.getByTestId("menu-picker-categories").getByRole("button", { name: /^Rice/ }).click();
  await expect(picker.locator('[data-number="81"]')).toBeVisible();
  await expect(picker.locator('[data-number="1"]')).toHaveCount(0);
  await picker.locator('[data-number="81"]').click();
  await picker.locator('[data-number="81"]').click();
  const order = page.getByTestId("till-order");
  const slip = order.getByTestId("order-slip");
  await expect(slip.getByTestId("slip-line")).toHaveCount(1);
  await expect(slip.getByTestId("slip-qty")).toHaveText("2");
  await expect(picker.locator('[data-number="81"]')).toContainText("×2");
  const search = page.getByTestId("menu-picker-search");
  await search.fill("3");
  await expect(dishes.first()).toHaveAttribute("data-number", "3");
  await search.fill("prawn toast");
  await expect(dishes).toHaveCount(1);
  await dishes.first().click();
  await expect(slip.getByTestId("slip-line")).toHaveCount(2);
  await search.fill("no such dish");
  await expect(picker).toContainText("Nothing on the menu matches.");
  await search.fill("");
  // Typing a number outside the search box does nothing: there is no keypad.
  await page.keyboard.press("8");
  await expect(slip.getByTestId("slip-line")).toHaveCount(2);

  // A name is not asked for: it is behind a link in the order's panel (DAN-78).
  await expect(slip.getByTestId("order-name")).toHaveCount(0);
  await slip.getByTestId("order-add-note").click();
  await slip.getByTestId("order-name").fill("Picker Test");
  // There is no Send button: saying when it is paid places the order, and nothing asks cash or card machine (DAN-91).
  // Each button says what its tap does, and Take payment now is first and the only filled one (DAN-221).
  await expect(order.getByRole("button", { name: /Send to kitchen|Place order|cash|card machine/i })).toHaveCount(0);
  await expect(order.getByTestId("order-pay").getByRole("button")).toHaveText(["Take payment now", "Pay later"]);
  await expect(order.getByTestId("pay-paid")).toHaveClass(/(^| )bg-accent( |$)/);
  await expect(order.getByTestId("pay-later")).not.toHaveClass(/(^| )bg-accent( |$)/);
  // The total rolls to its new figure: it is read once it has landed (DAN-302).
  await expect(order.getByTestId("slip-total")).toHaveText("£13.40");
  const total = (await order.getByTestId("slip-total").textContent())!.trim();
  await placeOrder(page, "paid");
  const sent = order.getByTestId("order-sent");
  await expect(sent).toContainText("Order placed");
  await expect(sent).toContainText(total);
  await expect(sent.getByTestId("order-sent-payment")).toHaveText("Paid");
  const picked = (await sent.textContent())!.match(/#(\d+)/)![1];
  // The next order starts on a clean slip, with nothing of the last customer.
  await sent.getByTestId("create-another").click();
  await expect(sent).toHaveCount(0);
  await expect(slip.getByTestId("slip-line")).toHaveCount(0);
  await expect(slip.getByTestId("order-name")).toHaveCount(0);
  await expect(order.getByTestId("slip-total")).toHaveText("£0.00");

  // The next order is left to pay (DAN-91).
  await picker.locator('[data-number="81"]').click();
  await expect(slip.getByTestId("slip-line")).toHaveCount(1);
  await placeOrder(page, "later");
  await expect(sent).toContainText("Order placed");
  await expect(sent.getByTestId("order-sent-payment")).toHaveText("To pay");
  const keyed = (await sent.textContent())!.match(/#(\d+)/)![1];
  expect(Number(keyed)).toBe(Number(picked) + 1);

  // The old Till address leads to New order.
  await page.goto("/shop/till");
  await expect(page).toHaveURL(/\/shop\/orders\/new$/);
  await expect(page.getByTestId("menu-picker")).toBeVisible();

  // Both orders are on the board, each saying whether it is paid, and in the list by name.
  // (The till screen has no side menu: Back to orders leaves it, DAN-82.)
  await backToOrders(page);
  const docket = (number: string) => page.locator("section[data-column] article").filter({ visible: true }).filter({ has: page.getByTestId("docket-number").filter({ hasText: `#${number}` }) });
  await expect(docket(keyed).getByTestId("docket-payment")).toContainText("To pay");
  await expect(docket(picked).getByTestId("docket-payment")).toHaveText("Paid");
  await expect(docket(picked).getByTestId("docket-paid")).toHaveCount(0);
  await page.getByTestId("orders-layout-list").click();
  await page.getByTestId("list-search").fill("picker test");
  await expect(page.getByTestId("list-row")).toHaveCount(1);
  await expect(page.getByTestId("list-number")).toHaveText(`#${picked}`);
  // The owner took it, and is the one signed in: the list does not name them (DAN-94).
  await expect(page.getByTestId("list-row").getByTestId("list-taken-by")).toHaveCount(0);
  await page.getByTestId("list-search").fill("");

  // To pay on the list finds the order still to pay, and not the paid one (DAN-91).
  await page.getByTestId("list-which").selectOption("to_pay");
  await expect(page.getByTestId("list-number").filter({ hasText: `#${keyed}` })).toHaveCount(1);
  await expect(page.getByTestId("list-number").filter({ hasText: `#${picked}` })).toHaveCount(0);
  // Paid, with one tap on its card on the board: it leaves To pay.
  await page.getByTestId("orders-layout-board").click();
  await docket(keyed).getByTestId("docket-paid").click();
  await expect(docket(keyed).getByTestId("docket-payment")).toHaveText("Paid");
  await page.getByTestId("orders-layout-list").click();
  await page.getByTestId("list-which").selectOption("to_pay");
  await expect(page.getByTestId("list-number").filter({ hasText: `#${keyed}` })).toHaveCount(0);

  // On a phone, New order is the round + at the bottom right (DAN-152).
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("create-order-fab").click();
  await expect(page).toHaveURL(/\/shop\/orders\/new$/);
  await page.getByTestId("menu-picker").locator('[data-number="1"]').click();
  // A phone keeps its pages (DAN-77): a bar says what is on the order and goes on to the bill,
  // where the buttons that place it are.
  await expect(page.getByTestId("step-next")).toContainText("×1");
  await page.getByTestId("step-next").click();
  await expect(page.getByTestId("order-slip").getByTestId("slip-line")).toHaveCount(1);
  await expect(page.getByTestId("pay-paid")).toBeInViewport();
  await expect(page.getByTestId("order-pay").getByRole("button")).toHaveText(["Take payment now", "Pay later"]);
});

test("an order whose answer is lost is placed once, however often it is pressed; and only a failed reload after it is not a failed order (DAN-257)", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "lost-answer");
  await openShop(page, shop);
  const placed = async () => (await boardOrders(page.request, shop)).map((order) => order.number).sort((a, b) => a - b);
  // What goes wrong with the next order: its answer is lost once the cloud has it, or it is answered and nothing after it is.
  let next: "answered" | "lost" | "only-the-order" = "answered";
  let cut = false;
  const keys: string[] = [];
  await page.route("**/graphql", async (route) => {
    const asked = route.request().postDataJSON() as { query?: string; variables?: { input?: { sendKey?: string } } } | null;
    if (!asked?.query?.includes("createOrder")) return cut ? route.abort("connectionreset") : route.fallback();
    keys.push(asked.variables?.input?.sendKey ?? "");
    const wrong = next;
    next = "answered";
    if (wrong === "answered") return route.fallback();
    const answer = await route.fetch();
    if (wrong === "lost") return route.abort("connectionreset");
    cut = true;
    await route.fulfill({ response: answer });
  });
  await page.getByTestId("create-order").click();
  const order = page.getByTestId("till-order");
  await addDish(page, 81, 2);

  // Lost on its way back: the page cannot know, says so, and keeps the slip. The shop has the order.
  next = "lost";
  await order.getByTestId("pay-later").click();
  await expect(page.getByTestId("create-error")).toHaveText("We could not hear back. The order may have arrived. Press the same button again to check, before you change anything.");
  await expect(order.getByTestId("slip-line")).toHaveCount(1);
  const [first] = await placed();
  expect(await placed()).toEqual([first]);

  // Pressed again: the same order, and still one.
  await placeOrder(page, "later");
  const sent = order.getByTestId("order-sent");
  await expect(sent).toContainText(orderLabel(first));
  expect(await placed()).toEqual([first]);
  expect(keys[0]).toMatch(/^[0-9a-f]{32}$/);
  expect(keys).toEqual([keys[0], keys[0]]);

  // The next customer with the same dishes is another order.
  await sent.getByTestId("create-another").click();
  await addDish(page, 81, 2);
  await placeOrder(page, "later");
  await expect(sent).toContainText(orderLabel(first + 1));
  expect(await placed()).toEqual([first, first + 1]);
  expect(keys[2]).not.toBe(keys[0]);

  // Answered, and the connection goes before the board can be read again: it was placed, and the slip is clean for the next.
  await sent.getByTestId("create-another").click();
  await addDish(page, 42);
  next = "only-the-order";
  await placeOrder(page, "paid");
  await expect(sent).toContainText(orderLabel(first + 2));
  await expect(page.getByTestId("create-error")).toHaveCount(0);
  await sent.getByTestId("create-another").click();
  await expect(order.getByTestId("slip-line")).toHaveCount(0);
  cut = false;
  expect(await placed()).toEqual([first, first + 1, first + 2]);
  expect(new Set(keys).size).toBe(3);

  // The kitchen has three tickets.
  await backToOrders(page);
  await expect(page.locator("section[data-column='preparing'] article[data-order-id]").filter({ visible: true })).toHaveCount(3);
});

/** The words this device reads the dashboard in. */
const read = (page: Page, locale: "en" | "zh-Hant") =>
  page.evaluate((to) => localStorage.setItem("dan.v1", JSON.stringify({ ...JSON.parse(localStorage.getItem("dan.v1")!), locale: to })), locale);

test("Create order says where the order goes, and the next one from a table is that table's again (DAN-211, text 59)", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "nexttable");
  await tableService(page.request, shop);
  await openShop(page, shop);
  const placed = async () =>
    (await cloudGraphql<{ orders: { number: number; fulfilment: string; table: string | null }[] }>(page.request, "{ orders { number fulfilment table } }", {}, shop.token)).orders
      .sort((a, b) => a.number - b.number)
      .map((order) => `${order.fulfilment} ${order.table ?? "none"}`);
  const line = page.getByTestId("order-goes").filter({ visible: true });
  const box = page.getByTestId("order-table").filter({ visible: true });
  const slip = page.getByTestId("slip-line").filter({ visible: true });
  const dish = page.locator("[data-testid='menu-picker-dish'][data-number='81']").filter({ visible: true });
  const send = async (count: number) => {
    await dish.click();
    await page.getByTestId("pay-later").click();
    await expect(page.getByTestId("order-sent")).toBeVisible();
    await expect.poll(async () => (await placed()).length).toBe(count);
  };

  // From table 5: its order, then what the guests ask for a minute later.
  await page.goto("/shop/orders/new?table=5");
  await expect(line).toHaveText("Eat in · Table 5");
  await expect(line).toHaveAttribute("data-table", "5");
  await send(1);
  await dish.click();
  await expect(line).toHaveText("Eat in · Table 5");
  await expect(box).toHaveValue("5");
  await page.getByTestId("pay-later").click();
  await expect.poll(async () => (await placed()).length).toBe(2);
  // Until the page has the cloud's answer the slip is still that order's: what is tapped now would go with it.
  await expect(slip).toHaveCount(0);

  // One to take away in between: it says so, and the one after it is the table's again.
  await page.getByTestId("kind-collection").click();
  await dish.click();
  await expect(line).toHaveText("Takeaway");
  await expect(line).toHaveJSProperty("tagName", "P");
  await page.getByTestId("pay-later").click();
  await expect.poll(async () => (await placed()).length).toBe(3);
  await expect(slip).toHaveCount(0);
  await dish.click();
  await expect(line).toHaveText("Eat in · Table 5");
  expect(await placed()).toEqual(["eat_in 5", "eat_in 5", "collection none"]);

  // Opened from the menu: without a table, in amber, and a tap on the line leads to the box, however far the menu has scrolled.
  await page.setViewportSize({ width: 1180, height: 420 });
  await page.goto("/shop/orders/new");
  await expect(line).toHaveText("Eat in · no table");
  await expect(line).toHaveAttribute("data-table", "");
  expect((await line.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await line.click();
  await expect(box).toBeFocused();
  await expect(box).toBeInViewport({ ratio: 1 });
  await page.keyboard.type("7");
  await expect(line).toHaveText("Eat in · Table 7");
  await send(4);
  await dish.click();
  await expect(line).toHaveText("Eat in · no table");
  expect((await placed()).at(-1)).toBe("eat_in 7");

  await read(page, "zh-Hant");
  await page.goto("/shop/orders/new?table=5");
  await expect(line).toHaveText("堂食 · 5 號枱");
  await box.fill(" ");
  await expect(line).toHaveText("堂食 · 未填枱號");
  await page.getByTestId("kind-collection").click();
  await expect(line).toHaveText("外賣");

  // A cafe eats in with no tables: nothing is missing, so nothing is amber and there is nowhere to go.
  await read(page, "en");
  await page.goto("/shop/settings/ordering");
  await changeShopType(page, "cafe");
  await tableService(page.request, shop, false);
  await page.goto("/shop/orders/new");
  await expect(line).toHaveText("Eat in");
  await expect(line).toHaveJSProperty("tagName", "P");
});

for (const height of [844, 568]) {
  test(`on a phone ${height}px high the bill says where the order goes, just above the buttons (DAN-211, text 59)`, async ({ page }) => {
    const shop = await makeCloudShop(page.request, `phonetable${height}`);
    await tableService(page.request, shop);
    await openShop(page, shop);
    await page.setViewportSize({ width: height === 844 ? 390 : 320, height });
    await page.goto("/shop/orders/new");
    const line = page.getByTestId("order-goes").filter({ visible: true });
    const box = page.getByTestId("order-table").filter({ visible: true });
    await page.locator("[data-testid='menu-picker-dish'][data-number='81']").filter({ visible: true }).click();
    await page.getByTestId("step-next").filter({ visible: true }).click();
    await expect(line).toHaveText("Eat in · no table");
    const [said, button] = [(await line.boundingBox())!, (await page.getByTestId("order-pay").getByRole("button", { name: "Take payment now" }).boundingBox())!];
    expect(said.height).toBeGreaterThanOrEqual(44);
    expect(button.y - (said.y + said.height)).toBeGreaterThanOrEqual(0);
    expect(button.y - (said.y + said.height)).toBeLessThanOrEqual(24);
    // It moves with the page, not fixed along the foot, so a keyboard has nothing to cover.
    expect(await line.evaluate((one) => { for (let up: Element | null = one; up; up = up.parentElement) if (getComputedStyle(up).position === "fixed") return true; return false; })).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // A tap leads to the box, on the page before; the order is kept.
    await line.click();
    await expect(page.getByTestId("step").filter({ visible: true })).toHaveAttribute("data-step", "items");
    await expect(box).toBeFocused();
    await expect(box).toBeInViewport({ ratio: 1 });
    await page.keyboard.type("12");
    await page.getByTestId("step-next").filter({ visible: true }).click();
    await expect(line).toHaveText("Eat in · Table 12");
  });
}

test("on a phone, too, the next order from a table is that table's again (DAN-211, text 59)", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "phonenext");
  await tableService(page.request, shop);
  await openShop(page, shop);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/shop/orders/new?table=5");
  for (const more of [true, false]) {
    await page.locator("[data-testid='menu-picker-dish'][data-number='81']").filter({ visible: true }).click();
    await page.getByTestId("step-next").filter({ visible: true }).click();
    await expect(page.getByTestId("order-goes").filter({ visible: true })).toHaveText("Eat in · Table 5");
    await page.getByTestId("pay-later").filter({ visible: true }).click();
    await expect(page.getByTestId("order-sent")).toBeVisible();
    if (more) await page.getByTestId("create-another").click();
  }
  const { orders } = await cloudGraphql<{ orders: { fulfilment: string; table: string | null }[] }>(page.request, "{ orders { fulfilment table } }", {}, shop.token);
  expect(orders.map((order) => `${order.fulfilment} ${order.table}`)).toEqual(["eat_in 5", "eat_in 5"]);
});

test("the owner changes an order: details and dishes, what was paid, the record, and a move back", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "change");
  // An order being prepared, to cancel at the end.
  const other = await counterOrder(page.request, shop, { name: "Mr Lee", lines: [{ number: 1, qty: 1 }] });
  // An online order, paid by card, waiting in New: chilli beef, egg fried rice and spring rolls, £16.20.
  await paidCardOrder(page.request, shop, "Tom Bradley", [
    { number: 42, qty: 1 },
    { number: 81, qty: 1 },
    { number: 2, qty: 1 },
  ]);
  await openShop(page, shop);
  const fresh = page.locator("section[data-column='new'] article").first();
  await expect(fresh.getByTestId("docket-payment")).toHaveText("Paid");
  await expect(fresh.getByTestId("docket-changed")).toHaveCount(0);
  const number = (await fresh.getByTestId("docket-number").textContent())!.trim();
  await fresh.getByTestId("docket-number").click();
  await expect(page).toHaveURL(/\/shop\/orders\/[^/]+$/);
  await expect(page.getByRole("heading", { name: `Order ${number}` })).toBeVisible();
  // (Pages visited before can stay in the document, hidden: everything here is looked for on the page in view.)
  const screen = page.getByTestId("order-screen").filter({ visible: true });
  // The order's page lists what the owner can do; each opens as a page of its own, with the way back to the order (DAN-77).
  const open = async (section: "items" | "details" | "move" | "cancel" | "record") => {
    await screen.getByTestId(`order-open-${section}`).click();
    await expect(screen).toHaveAttribute("data-section", section);
  };
  const toOrder = async () => {
    await screen.getByTestId("order-back").click();
    await expect(screen).toHaveAttribute("data-section", "order");
  };
  await expect(screen.getByTestId("order-actions").getByRole("button")).toHaveCount(5);
  const record = screen.getByTestId("order-record").getByTestId("record-entry");
  await open("record");
  await expect(screen.getByTestId("order-record").getByTestId("record-none")).toBeVisible();
  await toOrder();

  // What is on the order.
  await open("items");
  const editor = screen.getByTestId("order-editor");
  const save = editor.getByRole("button", { name: "Save changes" });
  const lines = editor.getByTestId("edit-line");
  await expect(save).toBeDisabled();
  await expect(lines).toHaveCount(3);
  const billBefore = (await editor.getByTestId("edit-total").textContent())!.trim();

  // Every dish off: an order needs one. Undo puts the form back.
  for (let left = 3; left > 0; left -= 1) await lines.first().getByRole("button", { name: "Remove" }).click();
  await save.click();
  await expect(editor.getByTestId("edit-status")).toHaveText("An order needs at least one item.");
  await editor.getByRole("button", { name: "Undo" }).click();
  await expect(lines).toHaveCount(3);
  await expect(save).toBeDisabled();

  // One dish off (taken down to none), another egg fried rice on.
  await editor.locator('[data-testid="edit-line"][data-number="42"]').getByRole("button", { name: "−" }).click();
  await expect(editor.locator('[data-testid="edit-line"][data-number="42"]')).toHaveCount(0);
  await editor.getByTestId("edit-add-search").fill("81");
  await editor.getByTestId("edit-add-dish").first().click();
  await expect(editor.locator('[data-testid="edit-line"][data-number="81"]').getByTestId("edit-qty")).toHaveText("2");
  // The bill as it will be, and what that means for a card already charged.
  await expect(editor.getByTestId("edit-total")).toHaveText(`${billBefore}£12.00`);
  await expect(editor.getByTestId("paid-difference")).toHaveText(`Paid by card: ${billBefore}. Bill is now £12.00. £4.20 to refund.`);
  await save.click();
  await expect(editor.getByTestId("edit-status")).toHaveText("Saved. The change is in the record of changes.");
  await expect(save).toBeDisabled();

  // The name: the customer's details are a page of their own, saved by itself (DAN-77).
  await toOrder();
  await open("details");
  await expect(save).toBeDisabled();
  await editor.locator('input[name="edit-name"]').fill("Tom B.");
  await save.click();
  await expect(editor.getByTestId("edit-status")).toHaveText("Saved. The change is in the record of changes.");
  await expect(save).toBeDisabled();

  // The docket says it was changed, and what was taken; the record says who, when and what.
  await toOrder();
  const docket = screen.locator("article").first();
  await expect(docket.getByTestId("docket-changed")).toHaveText("Changed");
  await expect(docket.getByTestId("paid-difference")).toContainText("£4.20 to refund");
  await expect(docket).toContainText("Tom B.");
  // Two pages saved, so two entries, the newest first.
  await open("record");
  await expect(record).toHaveCount(2);
  await expect(record.first()).toContainText("Mei");
  await expect(record.first()).toContainText("Name: Tom Bradley → Tom B.");
  await expect(record.last()).toContainText("Mei");
  await expect(record.last()).toContainText("−1 × 42 Crispy chilli beef (none now)");
  await expect(record.last()).toContainText("+1 × 81 Egg fried rice (now 2)");
  await expect(record.last()).toContainText(`Bill: ${billBefore} → £12.00`);
  await toOrder();

  // Back to what was paid: nothing to collect or refund.
  await open("items");
  await editor.getByTestId("edit-add-search").fill("spring");
  await editor.getByTestId("edit-add-dish").first().click();
  await expect(editor.getByTestId("edit-total")).toContainText(billBefore);
  await expect(editor.getByTestId("paid-difference")).toHaveCount(0);
  await editor.getByRole("button", { name: "Undo" }).click();
  await toOrder();

  // The owner finishes it from here, then takes it back to Ready.
  await open("move");
  const move = screen.getByTestId("order-move");
  await expect(move.getByRole("button", { name: "Move", exact: true })).toBeDisabled();
  await move.getByTestId("move-column").selectOption("completed");
  await move.getByRole("button", { name: "Move", exact: true }).click();
  await expect(move.getByTestId("move-status")).toHaveText("Moved. It is in the record of changes.");
  await toOrder();
  await open("record");
  await expect(record).toHaveCount(3);
  await expect(record.first()).toHaveText(/Moved: New → Completed/);
  await toOrder();
  await open("move");
  await expect(move.getByTestId("move-column")).toHaveValue("completed");
  await move.getByTestId("move-column").selectOption("ready");
  await move.getByRole("button", { name: "Move", exact: true }).click();
  await expect(move.getByTestId("move-status")).toHaveText("Moved. It is in the record of changes.");
  await toOrder();
  await open("record");
  await expect(record).toHaveCount(4);
  await expect(record.first()).toHaveText(/Moved: Completed → Ready/);
  await toOrder();
  await expect(docket.getByRole("button", { name: "Collected", exact: true })).toBeVisible();

  // On the board it is in Ready, marked, with the difference; the record is still there after a reload.
  await screen.getByRole("link", { name: "Back to orders" }).click();
  const onBoard = page.locator("section[data-column='ready'] article").filter({ visible: true }).filter({ has: page.getByTestId("docket-changed") });
  await expect(onBoard).toHaveCount(1);
  await expect(onBoard.getByTestId("docket-number")).toContainText(number);
  await expect(onBoard.getByTestId("paid-difference")).toBeVisible();
  await onBoard.getByTestId("docket-number").click();
  await expect(page).toHaveURL(/\/shop\/orders\/[^/]+$/);
  await page.reload();
  await open("record");
  await expect(record).toHaveCount(4);
  await toOrder();

  // A cancelled order is final: its page shows it, and offers no change.
  await screen.getByRole("link", { name: "Back to orders" }).click();
  await page.locator("section[data-column='preparing'] article").filter({ visible: true }).filter({ hasText: orderLabel(other.number) }).getByTestId("docket-number").click();
  await open("cancel");
  await screen.getByTestId("cancel-start").click();
  await screen.getByTestId("cancel-confirm").click();
  await expect(screen.getByTestId("order-cancelled-note")).toBeVisible();
  await screen.getByRole("link", { name: "Back to orders" }).click();
  await page.getByTestId("orders-layout-list").filter({ visible: true }).click();
  await page.getByTestId("list-which").selectOption("cancelled");
  const cancelled = page.getByTestId("list-row");
  await expect(cancelled).toHaveCount(1);
  const id = await cancelled.getAttribute("data-order");
  await cancelled.getByRole("button").first().click();
  // Nothing to do to it from its ticket.
  await expect(cancelled.getByTestId("docket-actions")).toBeHidden();
  await page.goto(`/shop/orders/${id}`);
  await expect(screen.getByTestId("order-cancelled-note")).toHaveText("A cancelled order cannot be changed.");
  // Its record is all the owner can open (DAN-77).
  await expect(screen.getByTestId("order-actions").getByRole("button")).toHaveCount(1);
  await expect(screen.getByTestId("order-open-record")).toBeVisible();
  for (const section of ["items", "details", "move", "cancel"]) await expect(screen.getByTestId(`order-open-${section}`)).toHaveCount(0);
  // An address that is no order says so.
  await page.goto("/shop/orders/no-such-order");
  await expect(page.getByTestId("order-missing")).toHaveText("That order is not here.");
});

test("the owner cancels any order from its page: the refund is said first, a card gets back what was taken, a new one is turned down, and it is on record", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "cancel");
  // A collected order, paid at the counter; then an online order paid by card, waiting in New.
  const done = await counterOrder(page.request, shop, { name: "Ann Hill" });
  await moveTo(page.request, shop, done.id, "completed");
  await paidCardOrder(page.request, shop, "Tom Bradley", [
    { number: 42, qty: 1 },
    { number: 81, qty: 1 },
  ]);
  await openShop(page, shop);
  const screen = page.getByTestId("order-screen").filter({ visible: true });
  const board = (column: string) => page.locator(`section[data-column='${column}'] article`).filter({ visible: true });
  // Each thing the owner can do with an order is a page of its own, with the way back to the order (DAN-77).
  const open = async (section: "items" | "cancel" | "record") => {
    await screen.getByTestId(`order-open-${section}`).click();
    await expect(screen).toHaveAttribute("data-section", section);
  };
  const toOrder = async () => {
    await screen.getByTestId("order-back").click();
    await expect(screen).toHaveAttribute("data-section", "order");
  };

  // An online order paid by card. Its bill is changed first, so what was taken and the bill differ.
  const paid = board("new").first();
  const number = (await paid.getByTestId("docket-number").textContent())!.trim();
  await expect(paid.getByTestId("docket-payment")).toHaveText("Paid");
  const taken = (await paid.getByTestId("docket-total").textContent())!.trim().split(/\s/)[0];
  await paid.getByTestId("docket-number").click();
  await open("items");
  const editor = screen.getByTestId("order-editor");
  await editor.locator('[data-testid="edit-line"][data-number="42"]').getByRole("button", { name: "Remove" }).click();
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor.getByTestId("edit-status")).toContainText("Saved.");
  await toOrder();

  // What a cancel will do is said before anything happens: the card gets back what was taken.
  await open("cancel");
  const cancel = screen.getByTestId("order-cancel");
  await expect(cancel.getByTestId("cancel-plan")).toHaveAttribute("data-refund", "card");
  await expect(cancel.getByTestId("cancel-plan")).toContainText(`${taken} will be refunded to the customer’s card, in full.`);
  // Still new: cancelling it turns it down, and the customer hears so (DAN-131).
  await expect(cancel.getByTestId("cancel-rejects")).toHaveText("It is still new, so this turns it down: the customer is told the shop could not take it.");
  await expect(cancel.getByTestId("cancel-confirm")).toHaveCount(0);
  await cancel.getByTestId("cancel-start").click();
  await expect(cancel.getByTestId("cancel-confirm")).toHaveText(`Cancel order ${number} and refund ${taken}`);
  // Second thoughts: nothing happened.
  await cancel.getByRole("button", { name: "Keep the order" }).click();
  await expect(cancel.getByTestId("cancel-start")).toBeVisible();
  await toOrder();
  await expect(screen.getByTestId("order-cancelled-note")).toHaveCount(0);
  await open("cancel");
  await cancel.getByTestId("cancel-start").click();
  await cancel.getByTestId("cancel-confirm").click();

  // Final: no more changes, the refund said (once the stand-in Stripe has made it), and the cancel on record.
  // The page goes back to the order by itself; its record is all that is left to open.
  await expect(screen).toHaveAttribute("data-section", "order");
  await expect(screen.getByTestId("order-cancelled-note")).toHaveText("Turned down while it was new. The customer was told the shop could not take it. A cancelled order cannot be changed.");
  await expect(screen.getByTestId("refund-note")).toHaveAttribute("data-refund", "refunded", { timeout: 60_000 });
  await expect(screen.getByTestId("refund-note")).toHaveText(`${taken} refunded to the card.`);
  for (const section of ["items", "details", "move", "cancel"]) await expect(screen.getByTestId(`order-open-${section}`)).toHaveCount(0);
  await open("record");
  const record = screen.getByTestId("order-record").getByTestId("record-entry");
  await expect(record).toHaveCount(2);
  await expect(record.first()).toHaveAttribute("data-kind", "reject");
  await expect(record.first()).toContainText("Rejected (it was in New)");
  await expect(record.first()).toContainText(`Refund asked for: ${taken}`);
  await toOrder();

  // It has left the board. In the list it is there, struck through, with the refund.
  await screen.getByRole("link", { name: "Back to orders" }).click();
  await expect(board("new")).toHaveCount(0);
  await page.getByTestId("orders-layout-list").filter({ visible: true }).click();
  await page.getByTestId("list-search").fill(number);
  const row = page.getByTestId("list-row");
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute("data-status", "cancelled");
  await expect(row.getByTestId("list-where")).toHaveText("Rejected");
  await row.getByRole("button").first().click();
  await expect(row.getByTestId("refund-note")).toHaveText(`${taken} refunded to the card.`);
  await page.getByTestId("list-search").fill("");
  await page.getByTestId("orders-layout-board").click();

  // A collected order can be cancelled too. It was paid at the counter: Dan refunds nothing, and says to give the money back (DAN-273).
  const served = board("completed").first();
  const doneNumber = (await served.getByTestId("docket-number").textContent())!.trim();
  await served.getByTestId("docket-number").click();
  await expect(screen.getByRole("heading", { name: `Order ${doneNumber}` })).toBeVisible();
  await open("cancel");
  await expect(cancel.getByTestId("cancel-plan")).toHaveAttribute("data-refund", "none");
  await expect(cancel.getByTestId("cancel-plan")).toHaveText(/^Paid at the counter: £\d+\.\d\d\. Give this back to the customer yourself\.$/);
  await expect(cancel.getByTestId("cancel-plan")).not.toContainText("CANCELLED");
  await expect(cancel.getByTestId("cancel-rejects")).toHaveCount(0);
  await cancel.getByTestId("cancel-start").click();
  await expect(cancel.getByTestId("cancel-confirm")).toHaveText(`Cancel order ${doneNumber}`);
  await cancel.getByTestId("cancel-confirm").click();
  await expect(screen.getByTestId("order-cancelled-note")).toHaveText("A cancelled order cannot be changed.");
  await expect(screen.getByTestId("refund-note")).toHaveCount(0);
  await expect(screen.getByTestId("counter-note")).toBeVisible();
  await open("record");
  await expect(record.first()).toContainText("Cancelled (it was in Completed)");
});

/** One page change as the browser ran it: what was on the page when it began to move, and which parts moved. */
type PageChange = { order: boolean; loading: boolean; moved: string[]; finished?: boolean };

/** Keeps a note of every page change the browser animates (a view transition), for the test below. */
async function watchPageChanges(page: Page) {
  await page.addInitScript(() => {
    const log: PageChange[] = [];
    (window as unknown as { __changes: PageChange[] }).__changes = log;
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    document.startViewTransition = ((update: never) => {
      const transition = start(update);
      const entry: PageChange = { order: false, loading: false, moved: [] };
      log.push(entry);
      void transition.ready.then(
        () => {
          entry.order = document.querySelector('[data-testid="order-screen"]') !== null;
          entry.loading = document.querySelector('[data-testid="order-waiting"]') !== null;
          // What really moves: React keeps a few zero-length animations of its own on the page change, which are not motion.
          entry.moved = document
            .getAnimations()
            .filter((animation) => Number(animation.effect?.getComputedTiming().activeDuration ?? 0) > 0)
            .map((animation) => (animation.effect as KeyframeEffect | null)?.pseudoElement ?? "")
            .filter((part) => part.startsWith("::view-transition"));
        },
        () => {},
      );
      void transition.finished.then(() => {
        entry.finished = true;
      });
      return transition;
    }) as typeof document.startViewTransition;
  });
  const count = () => page.evaluate(() => (window as unknown as { __changes: PageChange[] }).__changes.length);
  const since = (from: number) => page.evaluate((at) => (window as unknown as { __changes: PageChange[] }).__changes.slice(at), from);
  return { count, since };
}

test("a tap on a ticket is one page change: no Loading in between, and the ticket travels to its place on the order's page and back (RK, 20 Dec 2026, DAN-179)", async ({ page }) => {
  const changes = await watchPageChanges(page);
  const shop = await makeCloudShop(page.request, "transit");
  const order = await counterOrder(page.request, shop);
  await openShop(page, shop);
  const ticket = page.locator(`article[data-order-id="${order.id}"]`);
  await expect(ticket).toBeVisible();
  const travelling = `::view-transition-group(ticket-${order.id})`;
  // The board has settled: its tickets have risen in.
  await page.waitForTimeout(800);

  // To the order's page: once, straight to the order, with the ticket as its own moving part.
  let from = await changes.count();
  await ticket.locator("ul").first().click();
  const screen = page.getByTestId("order-screen").filter({ visible: true });
  await expect(screen).toBeVisible();
  await expect.poll(async () => (await changes.since(from)).every((change) => change.finished), { timeout: 5_000 }).toBe(true);
  await page.waitForTimeout(400);
  let ran = await changes.since(from);
  expect(ran).toHaveLength(1);
  expect(ran[0].order).toBe(true);
  expect(ran[0].loading).toBe(false);
  expect(ran[0].moved).toContain(travelling);
  // The page under it still crossfades as every page does.
  expect(ran[0].moved.some((part) => part.startsWith("::view-transition-new(") && !part.includes("ticket-"))).toBe(true);
  // The ticket on the page is the same ticket, whole, with the bill under it.
  await expect(screen.locator(`article[data-order-id="${order.id}"]`)).toBeVisible();

  // And back: once again, the ticket travelling home.
  from = await changes.count();
  await screen.getByTestId("order-to-orders").click();
  await expect(page).toHaveURL(/\/shop\/orders$/);
  await expect(ticket).toBeVisible();
  await expect.poll(async () => (await changes.since(from)).every((change) => change.finished), { timeout: 5_000 }).toBe(true);
  await page.waitForTimeout(400);
  ran = await changes.since(from);
  expect(ran).toHaveLength(1);
  expect(ran[0].moved).toContain(travelling);

  // With reduced motion nothing travels: the order is simply there.
  await page.emulateMedia({ reducedMotion: "reduce" });
  from = await changes.count();
  await ticket.locator("ul").first().click();
  await expect(screen).toBeVisible();
  await page.waitForTimeout(400);
  ran = await changes.since(from);
  expect(ran.flatMap((change) => change.moved)).toEqual([]);
});
