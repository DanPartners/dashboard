import { expect, test, type Browser, type Page } from "@playwright/test";
import { allergensAsked, checkoutToPay, cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, orderingSite, ownerShop, setItemAllergens, signInOwner, type CloudShop } from "./cloud-shop";
import { changeShopType, openSettings } from "./settings";

/**
 * Order and payment methods, each test on a shop of its own in a local Dan
 * cloud (e2e/cloud-shop.ts); the second with its ordering site too.
 */
test.skip(!cloudShopOn, cloudShopSkip);

// Pages visited before stay in the page, hidden, so only what is visible counts.
const sw = (page: Page, key: string) => page.getByTestId(`switch-${key}`).filter({ visible: true });

/** Sets a switch on or off whatever it was, so a run does not depend on the last one. */
async function turn(page: Page, key: string, on: boolean) {
  if ((await sw(page, key).getAttribute("aria-checked")) !== String(on)) await sw(page, key).click();
  await expect(sw(page, key)).toHaveAttribute("aria-checked", String(on));
}

/** One way of ordering's tick for one payment (DAN-63): each way has its own, there are no shop-wide payment switches. */
const pay = (page: Page, way: "table" | "collection" | "delivery", kind: "inPerson" | "card" | "bankTransfer") => page.getByTestId(`ordering-${way}-${kind}`).filter({ visible: true });

async function save(page: Page) {
  // The form's own button: the bar of changes not saved has another.
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  return page.getByTestId("ordering-message");
}

test("the owner switches methods on and off, with the cloud's rules, kept by the cloud", async ({ page }) => {
  test.setTimeout(120_000);
  await ownerShop(page, "methods");
  // The Orders page always offers Create order: the till switch is gone (DAN-91).
  await expect(page.getByTestId("create-order")).toBeVisible();
  await openSettings(page, "ordering");
  await expect(page.getByRole("heading", { name: "Ordering", exact: true })).toBeVisible();
  // A restaurant shows table service and delivery, so this test can switch each way.
  await page.getByTestId("shop-type-restaurant").click();
  await page.getByTestId("shop-type-change-confirm").click();
  await expect(page.getByTestId("shop-type-message").filter({ visible: true })).toHaveText("Kind of shop saved.");

  // Collection, table service and delivery are switches of their own (DAN-143): this shop takes collection. No Uber: it is parked.
  await expect(sw(page, "collection")).toHaveAttribute("aria-checked", "true");
  await expect(sw(page, "table")).toHaveAttribute("aria-checked", "false");
  await expect(sw(page, "delivery")).toHaveAttribute("aria-checked", "false");
  await expect(page.getByTestId("switch-till")).toHaveCount(0);
  await expect(page.getByTestId("switch-uberDirect")).toHaveCount(0);
  // Payments are set for each way of ordering that is on (DAN-63): in person and card, no bank transfer.
  await expect(pay(page, "collection", "inPerson")).toBeChecked();
  await expect(pay(page, "collection", "card")).toBeChecked();
  await expect(pay(page, "collection", "bankTransfer")).not.toBeChecked();
  // Table service is off, and delivery too, so they have no payments to choose.
  await expect(page.getByTestId("ordering-way-table")).toHaveCount(0);
  await expect(page.getByTestId("ordering-way-delivery")).toHaveCount(0);

  // Table service beside collection: both on, each with its own payments.
  await sw(page, "table").click();
  await expect(sw(page, "collection")).toHaveAttribute("aria-checked", "true");
  await expect(pay(page, "table", "inPerson")).toBeChecked();
  await expect(pay(page, "collection", "card")).toBeChecked();
  // Collection off leaves table service alone; with that off too, nothing is left to order with: refused, in plain words.
  await sw(page, "collection").click();
  await expect(page.getByTestId("ordering-way-collection")).toHaveCount(0);
  await sw(page, "table").click();
  await expect(await save(page)).toHaveText("Keep at least one way to order switched on: collection, delivery or table service.");
  await sw(page, "collection").click();
  await expect(page.getByTestId("ordering-way-table")).toHaveCount(0);

  // A way with nothing to pay with is refused, in plain words (DAN-63).
  await pay(page, "collection", "inPerson").uncheck();
  await pay(page, "collection", "card").uncheck();
  await expect(page.getByTestId("ordering-way-collection").getByRole("alert")).toHaveText("Choose at least one way to pay.");
  await expect(await save(page)).toHaveText("Choose at least one way to pay for each way of ordering that is switched on.");
  await pay(page, "collection", "inPerson").check();
  await pay(page, "collection", "card").check();

  // Delivery needs its fee and minimum; bank transfer its details.
  await sw(page, "delivery").click();
  await expect(await save(page)).toContainText("Set the delivery fee and the minimum order");
  await page.getByLabel("Delivery fee (£)").fill("2.50");
  await page.getByLabel("Minimum order for delivery (£)").fill("0");
  // Switched on, delivery has its own payments; bank transfer is ticked for it alone (DAN-63).
  await expect(page.getByTestId("bank-details")).toHaveCount(0);
  await pay(page, "delivery", "bankTransfer").check();
  await expect(page.getByTestId("bank-details")).toBeVisible();
  await expect(await save(page)).toContainText("Enter the shop’s bank details");
  await page.getByLabel("Account name").fill("Golden Dragon Ltd");
  await page.getByLabel("Sort code").fill("12-34");
  await page.getByLabel("Account number").fill("12345678");
  await expect(await save(page)).toHaveText("A sort code is 6 digits, such as 12-34-56.");
  await page.getByLabel("Sort code").fill("12-34-56");
  await expect(await save(page)).toContainText("Saved.");

  // Kept by the cloud after a reload.
  await page.reload();
  await expect(sw(page, "delivery")).toHaveAttribute("aria-checked", "true");
  await expect(pay(page, "delivery", "bankTransfer")).toBeChecked();
  await expect(pay(page, "collection", "bankTransfer")).not.toBeChecked();
  await expect(page.getByLabel("Sort code")).toHaveValue("12-34-56");
  // New order is always there: on the Orders page, and in focus mode beside the board.
  await page.getByRole("link", { name: /^Orders/ }).first().click();
  await expect(page.getByTestId("orders-layout-board")).toBeVisible();
  await expect(page.getByTestId("create-order")).toBeVisible();
  // Focus mode is opened from the corner of the screen; it offers the board and New order.
  await page.getByTestId("focus-button").first().click();
  await expect(page.getByTestId("focus-board")).toBeVisible();
  await expect(page.getByTestId("focus-till")).toBeVisible();
  await page.keyboard.press("Escape");
  // The old Till address leads to New order.
  await page.goto("/shop/till");
  await expect(page).toHaveURL(/\/shop\/orders\/new$/);
  await expect(page.getByTestId("menu-picker")).toBeVisible();
});

test("a way of ordering that is paid first leaves New order one button, which says why (DAN-221)", async ({ page }) => {
  await ownerShop(page, "payfirst");
  await openSettings(page, "ordering");
  await pay(page, "collection", "inPerson").uncheck();
  await expect(await save(page)).toContainText("Saved.");

  // Card only: there is no Pay later to choose, on the till screen or on a phone.
  await page.goto("/shop/orders/new");
  const dish = page.locator('[data-testid="menu-picker-dish"][data-number="81"]').filter({ visible: true });
  const placing = page.getByTestId("order-pay").filter({ visible: true });
  await dish.first().click();
  await expect(placing.getByRole("button")).toHaveText(["Take payment now"]);
  await expect(placing).toContainText("To offer Pay later, the owner switches on paying at the counter for it in Settings, Ordering.");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/shop/orders/new");
  await dish.first().click();
  await page.getByTestId("step-next").filter({ visible: true }).click();
  await expect(placing.getByRole("button")).toHaveText(["Take payment now"]);
  await expect(placing).toContainText("This kind of order is paid before it is placed.");

  // Settings has the tick the words name; ticked, both buttons are there.
  await page.goto("/shop/settings/ordering");
  await expect(page.getByTestId("ordering-way-collection").filter({ visible: true })).toContainText("At the counter");
  await pay(page, "collection", "inPerson").check();
  await expect(await save(page)).toContainText("Saved.");
  await page.goto("/shop/orders/new");
  await dish.first().click();
  await page.getByTestId("step-next").filter({ visible: true }).click();
  await expect(placing.getByRole("button")).toHaveText(["Take payment now", "Pay later"]);
});

test("the kind of shop changes the dashboard: New order follows it, and Settings asks before a change", async ({ page }) => {
  test.setTimeout(120_000);
  await ownerShop(page, "kind");
  const kindOfShop = page.getByTestId("shop-type").filter({ visible: true });
  const newOrderKinds = async (expected: string[]) => {
    // Saved, the page takes away the step it had put in front of itself (leave-guard.tsx). A page opened during that is given up again.
    await expect.poll(() => page.evaluate(() => Boolean((history.state as { danHeld?: boolean } | null)?.danHeld))).toBe(false);
    await page.goto("/shop/orders/new");
    const kind = page.getByTestId("order-kind").filter({ visible: true });
    await expect(kind.getByRole("button")).toHaveText(expected);
    return kind;
  };
  // New order takes the whole screen, with no menu: back to Settings by its address.
  const toOrdering = async () => {
    await page.goto("/shop/settings/ordering");
    await expect(page.locator('[data-testid="settings-page"][data-section="ordering"]').filter({ visible: true })).toBeVisible();
  };

  // A shop from before is counted by what it offers: collection, so a takeaway, and New order takes collection.
  await openSettings(page, "ordering");
  await expect(kindOfShop).toHaveAttribute("data-type", "takeaway");
  await expect(page.getByTestId("shop-type-takeaway").getByRole("radio")).toBeChecked();
  // A takeaway's menu has Loyalty.
  const loyaltyLink = page.getByTestId("side-menu").getByRole("link", { name: /^Loyalty/ });
  await expect(loyaltyLink).toHaveCount(1);
  await newOrderKinds(["Collection"]);

  // A stall: asked first, then saved, and New order still takes collection, as a takeaway's does.
  await toOrdering();
  await page.getByTestId("shop-type-stall").click();
  await expect(page.getByTestId("shop-type-change-body").filter({ visible: true })).toContainText("significantly change the dashboard");
  await page.getByTestId("shop-type-change-cancel").click();
  await expect(kindOfShop).toHaveAttribute("data-type", "takeaway");
  await page.getByTestId("shop-type-stall").click();
  await page.getByTestId("shop-type-change-confirm").click();
  await expect(page.getByTestId("shop-type-message").filter({ visible: true })).toHaveText("Kind of shop saved.");
  await page.reload();
  await expect(kindOfShop).toHaveAttribute("data-type", "stall");
  // A stall's menu has no Loyalty (RK, 20 Dec 2026, DAN-174).
  await expect(page.getByTestId("side-menu").getByRole("link", { name: /^Settings/ })).toBeVisible();
  await expect(loyaltyLink).toHaveCount(0);
  await expect(sw(page, "collection")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("switch-table")).toHaveCount(0);
  await expect(page.getByTestId("switch-delivery")).toHaveCount(0);
  await newOrderKinds(["Collection"]);

  // An e-commerce shop: saved after the warning, and New order still takes collection, as a stall's does.
  await toOrdering();
  await page.getByTestId("shop-type-retail").click();
  await page.getByTestId("shop-type-change-confirm").click();
  await expect(page.getByTestId("shop-type-message").filter({ visible: true })).toHaveText("Kind of shop saved.");
  await page.reload();
  await expect(kindOfShop).toHaveAttribute("data-type", "retail");
  // An e-commerce shop keeps Loyalty.
  await expect(loyaltyLink).toHaveCount(1);
  await expect(sw(page, "collection")).toHaveAttribute("aria-checked", "true");
  await newOrderKinds(["Collection"]);

  // A cafe: saved at once, and the switches stay as they were.
  await toOrdering();
  await page.getByTestId("shop-type-cafe").click();
  await page.getByTestId("shop-type-change-confirm").click();
  await expect(page.getByTestId("shop-type-message").filter({ visible: true })).toHaveText("Kind of shop saved.");
  await expect(page.getByTestId("switch-table")).toHaveCount(0);
  await expect(page.getByTestId("switch-delivery")).toHaveCount(0);
  await expect(sw(page, "collection")).toHaveAttribute("aria-checked", "true");
  await page.reload();
  await expect(kindOfShop).toHaveAttribute("data-type", "cafe");
  // A cafe has no table service to switch: the switch is not shown (the kinds' focused Settings, 19 Dec 2026).
  await expect(page.getByTestId("switch-table")).toHaveCount(0);
  // A cafe eats in at the counter: Eat in or Takeaway, with no table to type.
  const kind = await newOrderKinds(["Eat in", "Takeaway"]);
  await expect(kind).toHaveAttribute("data-kind", "eat_in");
  await expect(page.getByTestId("order-table")).toHaveCount(0);

  // A restaurant: still the kind only. Table service stays off until the owner switches it on, and only then is a table asked.
  await toOrdering();
  await page.getByTestId("shop-type-restaurant").click();
  await page.getByTestId("shop-type-change-confirm").click();
  await expect(page.getByTestId("shop-type-message").filter({ visible: true })).toHaveText("Kind of shop saved.");
  await expect(sw(page, "table")).toHaveAttribute("aria-checked", "false");
  await newOrderKinds(["Eat in", "Takeaway"]);
  await expect(page.getByTestId("order-table")).toHaveCount(0);
  await toOrdering();
  await sw(page, "table").click();
  await expect(await save(page)).toContainText("Saved.");
  await newOrderKinds(["Eat in", "Takeaway"]);
  await expect(page.getByTestId("order-table").filter({ visible: true })).toBeVisible();
});

/** Whether a new customer with one egg fried rice is asked to check the allergens. Asked, paying waits for the tick; not asked, nothing is in the way. */
async function customersAsked(browser: Browser, shop: CloudShop) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const customer = await context.newPage();
  await customer.goto(orderingSite(shop));
  await customer.getByRole("button", { name: "Add: 81 Egg fried rice", exact: true }).click();
  await customer.goto(`${orderingSite(shop)}/checkout`);
  const shown = customer.getByTestId("checkout-step");
  await expect(shown).toHaveAttribute("data-step", "order");
  await customer.getByTestId("checkout-next").click();
  await expect(shown).toHaveAttribute("data-step", "check");
  const asked = (await customer.getByTestId("allergen-check").count()) > 0;
  await customer.getByTestId("checkout-method").getByRole("button").first().click();
  if (asked) await expect(customer.getByTestId("confirm-problem")).toBeVisible();
  await expect(shown).toHaveAttribute("data-step", asked ? "check" : "pay");
  await context.close();
  return asked;
}

/** Settings, Shop, Constraints: the allergens, with a switch where the owner may choose, and a sentence where every order is asked (DAN-309). */
const allergenGroup = (page: Page) => page.locator('[data-testid="constraint-group"][data-group="allergens"]').filter({ visible: true });
const askAllergens = (page: Page) => allergenGroup(page).getByTestId("constraint-on");
const askedAlways = (page: Page) => allergenGroup(page).getByTestId("constraints-always");
const ALWAYS = "A shop that sells food or drink asks customers about allergens on every order. This cannot be switched off.";
const ALWAYS_GOODS = "Something customers can order here has its allergens filled in, so they are asked about allergens on every order. This cannot be switched off while that is so.";

test("an e-commerce shop of goods has no allergens to check; changing to a takeaway says every order is asked, and customers are (DAN-199, DAN-309)", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const shop = await makeCloudShop(page.request, "goods", { allergens: false });
  // The live channel opens and says nothing, so what this page shows is what it read itself.
  await page.routeWebSocket(/graphql\/ws/, (socket) => {
    socket.onMessage((message) => {
      if (String(message).includes("connection_init")) socket.send(JSON.stringify({ type: "connection_ack" }));
    });
  });
  await openAsOwner(page, shop);
  const backOn = page.getByTestId("shop-type-change-allergens").filter({ visible: true });

  // A takeaway asks, and has no switch for it. Changed to e-commerce, with nothing on sale that carries an allergen, it does not.
  await openSettings(page, "shop");
  await expect(askedAlways(page)).toHaveText(ALWAYS);
  await expect(askAllergens(page)).toHaveCount(0);
  await expect(allergenGroup(page).getByTestId("constraint-ask")).toHaveCount(0);
  expect(await customersAsked(browser, shop)).toBe(true);
  await openSettings(page, "ordering");
  await page.getByTestId("shop-type-retail").click();
  await expect(page.getByTestId("shop-type-change-body").filter({ visible: true })).toBeVisible();
  await expect(backOn).toHaveCount(0);
  await page.getByTestId("shop-type-change-confirm").click();
  await expect(page.getByTestId("shop-type-message").filter({ visible: true })).toHaveText("Kind of shop saved.");
  await openSettings(page, "shop");
  await expect(askAllergens(page)).toHaveAttribute("aria-checked", "false");
  expect(await customersAsked(browser, shop)).toBe(false);

  // Back to a takeaway: said before the change, then done.
  await openSettings(page, "ordering");
  await page.getByTestId("shop-type-takeaway").click();
  await expect(backOn).toHaveText("Customers will be asked about allergens on every order. A shop that sells food or drink cannot switch that off.");
  await page.getByTestId("shop-type-change-confirm").click();
  await expect(page.getByTestId("shop-type-message").filter({ visible: true })).toHaveText("Kind of shop saved.");
  await openSettings(page, "shop");
  await expect(askedAlways(page)).toHaveText(ALWAYS);
  await expect(askAllergens(page)).toHaveCount(0);
  expect(await customersAsked(browser, shop)).toBe(true);
});

test("an e-commerce shop's items are Available, not on a menu, on its Catalogue and in Activity, and promo codes take money off items, in English and Chinese (DAN-201)", async ({ page }) => {
  test.setTimeout(120_000);
  await ownerShop(page, "wording");
  const rice = page.getByRole("switch", { name: "81 Egg fried rice", exact: true }).filter({ visible: true });
  const rail = page.getByTestId("menu-rail").filter({ visible: true });
  const backOnSale = page.locator('[data-testid="activity-entry"][data-action="sold_out_off"]').filter({ visible: true }).getByTestId("activity-what");

  // A takeaway's items are on its menu.
  await page.getByRole("link", { name: /^Menu/ }).first().click();
  // The button says what it does (DAN-211, text 39).
  await expect(rice).toHaveText("Mark as sold out");
  await rice.click();
  await expect(rice).toHaveText("Back on the menu");
  await rice.click();
  await expect(rice).toHaveText("Mark as sold out");
  await openSettings(page, "activity");
  await expect(backOnSale).toContainText("Back on the menu");

  await changeShopType(page, "retail");
  await openSettings(page, "activity");
  await expect(backOnSale).toContainText("Available again");
  await page.getByRole("link", { name: /^Catalogue/ }).first().click();
  await expect(rice).toHaveText("Mark as sold out");
  await rice.click();
  await expect(rice).toHaveText("Available again");
  await expect(rail).toContainText("for money off their items: never off a delivery fee");

  // The same in Chinese.
  await page.getByRole("link", { name: /^Settings/ }).first().click();
  await page.getByTestId("settings-language").filter({ visible: true }).getByRole("button", { name: "繁體中文" }).click();
  await page.getByRole("link", { name: /^目錄/ }).first().click();
  await expect(rice).toHaveText("重新供應");
  await rice.click();
  await expect(rice).toHaveText("標記為售罄");
  await expect(rail).toContainText("可減免項目金額");
});

test("an item that brings an allergen into an e-commerce shop has every order asked, in Settings on another device too, and a save there keeps it so (DAN-199, DAN-309)", async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await ownerShop(page, "biscuits", { allergens: false });
  await changeShopType(page, "retail");
  await openSettings(page, "shop");
  await expect(askAllergens(page)).toHaveAttribute("aria-checked", "false");

  await setItemAllergens(page.request, shop, 81, ["gluten"]);
  await expect(askedAlways(page)).toHaveText(ALWAYS_GOODS, { timeout: 15_000 });
  await expect(askAllergens(page)).toHaveCount(0);

  // Something else on the page is saved, a group of the shop's own: the allergens stay asked, on every order.
  await page.getByTestId("constraint-add-group").filter({ visible: true }).click();
  const own = page.locator('[data-testid="constraint-group"][data-group="new"]').filter({ visible: true });
  await own.locator('input[name^="constraint-name-"]').first().fill("Terms");
  if ((await own.getByTestId("constraint-entry").count()) === 0) await own.getByTestId("constraint-add-entry").click();
  await own.locator('input[name="constraint-entry"]').fill("Made to order");
  await own.locator('input[name^="constraint-sentence-"]').first().fill("I have read the terms.");
  await page.getByTestId("constraints-save").filter({ visible: true }).click();
  await expect(page.getByTestId("constraints-status").filter({ visible: true })).toHaveText("Saved.");
  expect(await allergensAsked(page.request, shop.address)).toEqual({ on: true, ask: "every_order" });
});

test("a customer's delivery paid by bank transfer waits until the owner marks it paid; a table link falls back to collection", async ({ page, browser, request }) => {
  test.setTimeout(150_000);
  const shop = await makeCloudShop(request, "ordering");
  const who = `Grace ${String(Date.now()).slice(-6)}`;
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);
  // The shop takes collection, with table service off; delivery by its own driver is added, with its fee and minimum.
  await openSettings(page, "ordering");
  await expect(sw(page, "collection")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("switch-table")).toHaveCount(0);
  await turn(page, "delivery", true);
  await page.getByLabel("Delivery fee (£)").fill("2.50");
  await page.getByLabel("Minimum order for delivery (£)").fill("10");
  // Bank transfer is ticked for delivery, the way this customer orders: each way has its own payments (DAN-63).
  await pay(page, "delivery", "bankTransfer").check();
  await page.getByLabel("Account name").fill("Golden Dragon Ltd");
  await page.getByLabel("Reference prefix (optional)").fill("GD");
  await page.getByLabel("Sort code").fill("12-34-56");
  await page.getByLabel("Account number").fill("12345678");
  await expect(await save(page)).toContainText("Saved.");

  // The ordering site has the new settings at once: they are the cloud's.
  const customer = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await customer.goto(orderingSite(shop));
  const addFromMenu = customer.getByRole("button", { name: "Add: 81 Egg fried rice", exact: true });
  await addFromMenu.click();
  await addFromMenu.click();
  // How to get it is asked with the order, on the first of the checkout's three steps (DAN-218).
  await customer.goto(`${orderingSite(shop)}/checkout`);
  await customer.getByTestId("way-delivery").check();
  await expect(customer.getByTestId("way-delivery").locator("..")).toContainText("£2.50");
  // Two egg fried rice (£7.80) is under the £10 minimum: the next step waits.
  await expect(customer.getByTestId("below-minimum")).toBeVisible();
  await customer.getByTestId("checkout-next").click();
  await expect(customer.getByTestId("checkout-step")).toHaveAttribute("data-step", "order");
  // One more is added on the same page; delivery stays chosen.
  await customer.getByTestId("checkout-line").getByRole("button", { name: "Add: 81", exact: true }).click();
  await expect(customer.getByTestId("below-minimum")).toHaveCount(0);
  await expect(customer.getByTestId("checkout-fee")).toContainText("£2.50");
  await expect(customer.getByTestId("checkout-total")).toHaveText("£14.20");
  // How to pay, and the details, which a delivery needs (DAN-165). It does not go without its address.
  await checkoutToPay(customer, who, "bank_transfer");
  await customer.getByTestId("send-order").click();
  await expect(customer.getByText("Enter the delivery address.")).toBeInViewport();
  await customer.getByRole("textbox", { name: "Delivery address" }).fill("14 Whippendell Road");
  await customer.getByLabel("Postcode").fill("wd18 1aa");
  await customer.getByTestId("send-order").click();

  const box = customer.getByTestId("bank-transfer");
  await expect(box).toBeVisible({ timeout: 15_000 });
  await expect(customer.getByTestId("bank-sort-code")).toHaveText("12-34-56");
  await expect(customer.getByTestId("bank-amount")).toHaveText("£14.20");
  const reference = (await customer.getByTestId("bank-reference").textContent())!.trim();
  expect(reference).toMatch(/^GD-[A-Z2-9]{6}$/);
  await expect(box).toContainText("not confirmed until the shop sees the money arrive");
  await expect(customer.getByTestId("order-delivery")).toContainText("14 Whippendell Road, WD18 1AA");

  // The owner sees it waiting, not on the board; Paid sends it there.
  await page.getByRole("link", { name: /^Orders/ }).first().click();
  const waiting = page.getByTestId("awaiting-transfer").filter({ hasText: reference });
  await expect(waiting).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("article", { hasText: who })).toHaveCount(0);
  await waiting.getByRole("button", { name: "Paid" }).click();
  await expect(waiting).toHaveCount(0);
  const docket = page.locator("article", { hasText: who });
  await expect(docket).toBeVisible({ timeout: 20_000 });
  await expect(docket.getByTestId("docket-payment")).toHaveText("Paid");
  await expect(docket).toContainText("Delivery · Shop delivery");
  await expect(docket).toContainText("incl. delivery £2.50");
  await expect(customer.getByTestId("bank-transfer")).toHaveCount(0, { timeout: 20_000 });
  await expect(customer.getByTestId("order-payment")).toHaveText("Paid by bank transfer");

  // An old table card's link (`?table=5`, from before DAN-130) orders nothing at a table: it says to scan the new code, and offers collection.
  await customer.goto(`${orderingSite(shop)}?table=5`);
  await expect(customer.getByTestId("table-notice")).toHaveAttribute("data-notice", "old_link");
  await expect(customer.getByTestId("table-notice")).toContainText("Scan the new code on your table.");
  await customer.getByTestId("table-notice").getByRole("button", { name: "Order for collection" }).click();
  await expect(customer.getByTestId("table-notice")).toHaveCount(0);
  // Delivery is on too, so the header offers both.
  await expect(customer.getByTestId("ordering-for")).toHaveText("Collection or delivery");
  await expect(customer.getByRole("button", { name: "Add: 81 Egg fried rice", exact: true })).toBeVisible();
});
