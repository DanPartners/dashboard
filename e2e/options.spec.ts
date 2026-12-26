import { expect, test, type Locator, type Page } from "@playwright/test";
import { cloudGraphql, cloudShopOn, cloudShopSkip, makeCloudShop, nameShop, openAsOwner, signInOwner } from "./cloud-shop";
import { placeOrder } from "./create-order";

/**
 * Item options and add-ons, each test on a shop of its own in a local Dan
 * cloud (e2e/cloud-shop.ts): the owner gives an item its options and the
 * shop its add-ons on the Menu page; a new order takes them (the chooser, the
 * slip, the bill's add-ons); the order's page and the board show what was
 * chosen; and the owner changes the bill's add-ons afterwards, on the order's
 * page, where it is recorded. The last one checks the bill the dashboard
 * showed is the bill the cloud made, after signing in with the form.
 */
test.skip(!cloudShopOn, cloudShopSkip);

async function openShop(page: Page, label: string) {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1280, height: 1000 });
  const shop = await makeCloudShop(page.request, label);
  // The README's pictures show Golden Dragon.
  if (label === "options") await nameShop(page.request, shop, "Golden Dragon", "金龍");
  await openAsOwner(page, shop);
}

const nav = (page: Page, name: RegExp) => page.getByRole("link", { name }).first().click();

/**
 * The README's pictures of these screens, taken in the first test only. They go
 * to the run's output folder, or to docs/screenshots with DAN_SHOTS=1 (DAN-167).
 */
let shots = false;
const shot = async (page: Page, name: string) => {
  if (!shots) return;
  const path = process.env.DAN_SHOTS === "1" ? `docs/screenshots/${name}.png` : test.info().outputPath(`${name}.png`);
  await page.screenshot({ path });
};

/** Gives the egg fried rice (81) two sizes, the second dearer. `suffix` keeps names apart between runs on a real server. */
async function giveRiceSizes(page: Page) {
  await nav(page, /^Menu/);
  await expect(page.getByRole("heading", { name: "Menu", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Rice/ }).click();
  await page.getByRole("button", { name: /Egg fried rice/ }).first().click();
  const form = page.getByTestId("dish-form");
  await expect(form).toBeVisible();
  // The item's options are a section of its editor (DAN-77).
  await page.getByTestId("dish-section-options").click();
  // Start from no options, whatever an earlier run left.
  while ((await form.getByTestId("option-remove-group").count()) > 0) await form.getByTestId("option-remove-group").first().click();
  await form.getByTestId("option-add-group").click();
  const group = form.getByTestId("option-group");
  await group.locator('input[name="option-group-name"]').fill("Size");
  await group.locator('input[name="option-group-name-zh"]').fill("份量");
  await group.locator('input[name="option-choice-name"]').first().fill("Regular");
  await group.getByTestId("option-add-choice").click();
  await group.locator('input[name="option-choice-name"]').nth(1).fill("Large");
  await group.locator('input[name="option-choice-price"]').nth(1).fill("1.50");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("menu-notice")).toHaveText("Saved.");
  await expect(page.getByTestId("dish-options").filter({ hasText: "Size" })).toBeVisible();
}

async function addAddon(section: Locator, set: { name: string; kind?: "percent"; minus?: boolean; amount: string; required?: boolean; auto?: boolean; channels?: "online" | "local"; where?: "every" }) {
  await section.getByTestId("addons-add").click();
  const row = section.getByTestId("addon-row").last();
  await row.locator('input[name="addon-name"]').fill(set.name);
  if (set.where) await row.locator('select[name="addon-where"]').selectOption(set.where);
  if (set.kind) await row.locator('select[name="addon-kind"]').selectOption(set.kind);
  if (set.minus) await row.locator('select[name="addon-direction"]').selectOption("minus");
  await row.locator('input[name="addon-amount"]').fill(set.amount);
  if (set.auto) await row.locator('input[name="addon-auto"]').check();
  if (set.required) await row.locator('input[name="addon-required"]').check();
  if (set.channels) await row.locator('select[name="addon-channels"]').selectOption(set.channels);
}

/** Opens the egg fried rice (81) on its Extras: the extras of its own, saved at once, apart from the item's form (DAN-86). */
async function openRiceExtras(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: /^Rice/ }).click();
  await page.getByRole("button", { name: /Egg fried rice/ }).first().click();
  await page.getByTestId("dish-section-extras").click();
  const extras = page.getByTestId("item-extras");
  await expect(extras).toBeVisible();
  return extras;
}

/**
 * The shop's charges and discounts, from nothing: a required service charge,
 * a bag to tick and an online-only offer on the bill. Then an extra of the
 * rice's own: a sauce.
 */
async function setAddons(page: Page) {
  const extras = await openRiceExtras(page);
  while ((await extras.getByTestId("addon-row").count()) > 0) await extras.getByRole("button", { name: /^Remove:/ }).first().click();
  await addAddon(extras, { name: "Extra sauce", amount: "0.50" });
  await extras.getByTestId("addons-save").click();
  await expect(extras.getByTestId("addons-status")).toHaveText("Saved.");
  await page.getByTestId("dish-form").getByRole("button", { name: "Cancel" }).click();
  const section = page.getByTestId("addons-section").filter({ visible: true });
  await section.scrollIntoViewIfNeeded();
  // The card shows what is set; Edit turns it into its editor (DAN-177).
  await section.getByTestId("addons-edit").click();
  while ((await section.getByTestId("addon-row").count()) > 0) await section.getByRole("button", { name: /^Remove:/ }).first().click();
  await addAddon(section, { name: "Service charge", kind: "percent", amount: "10", required: true });
  await addAddon(section, { name: "Carrier bag", amount: "0.10" });
  // One that adds money and can be refused never starts ticked: the customer chooses it (DAN-288). A discount may.
  const bag = section.getByTestId("addon-row").last();
  await expect(bag.locator('input[name="addon-auto"]')).toBeDisabled();
  await expect(bag.locator('input[name="addon-auto"]')).not.toBeChecked();
  await expect(bag.getByTestId("addon-unticked")).toContainText("A paid extra starts unticked. Customers must choose it themselves.");
  await expect(section.getByTestId("addons-no-surcharge")).toContainText("You cannot charge customers extra because of the way that they pay");
  await addAddon(section, { name: "Web offer", kind: "percent", minus: true, amount: "5", auto: true, channels: "online" });
  // The amounts as an order will show them, before anything is saved.
  await expect(section.getByTestId("addon-amount-shown")).toHaveText(["+10%", "+£0.10", "−5%"]);
  // Required is ticked by default too.
  await expect(section.getByTestId("addon-row").first().locator('input[name="addon-auto"]')).toBeChecked();
  await section.getByTestId("addons-save").click();
  await expect(section.getByTestId("addons-status")).toHaveText("Saved.");
  // Saved, the card is back to showing them, each with how it is used.
  await expect(section.getByTestId("addon-line-amount")).toHaveText(["+10%", "+£0.10", "−5%"]);
  await expect(section.getByTestId("addon-line-notes")).toHaveText(["Required", "Ticked by default · Online orders only"]);
  await section.scrollIntoViewIfNeeded();
  await shot(page, "addons");
}

/**
 * Takes an order from the menu: two large rice with extra sauce (chosen in
 * the chooser), one duck (no options: straight on the slip), and a bag.
 * Returns the bill the slip showed.
 */
async function takeOrder(page: Page): Promise<string> {
  await nav(page, /^Orders/);
  await page.getByTestId("create-order").filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Create order" })).toBeVisible();
  // New order is one till screen: the menu's tiles on the left, the order on the right (DAN-82).
  const picker = page.getByTestId("menu-picker").filter({ visible: true });
  const order = page.getByTestId("till-order").filter({ visible: true });
  const slip = order.getByTestId("order-slip");
  await picker.getByTestId("menu-picker-search").fill("81");
  await picker.locator('[data-testid="menu-picker-dish"][data-number="81"]').click();
  // A dish with options is chosen before it goes on the slip.
  const chooser = page.getByTestId("dish-chooser");
  await expect(chooser).toBeVisible();
  await expect(chooser.locator('[data-choice="regular"]')).toBeChecked();
  await expect(chooser.getByTestId("chooser-confirm")).toContainText("£3.90");
  await chooser.locator('[data-choice="large"]').check();
  await chooser.locator('[data-addon="extra-sauce"]').check();
  await chooser.getByRole("button", { name: "+", exact: true }).click();
  await expect(chooser.getByTestId("chooser-qty")).toHaveText("2");
  // 2 x (3.90 + 1.50) + 2 x 0.50.
  await expect(chooser.getByTestId("chooser-confirm")).toContainText("£11.80");
  await shot(page, "options");
  await chooser.getByTestId("chooser-confirm").click();
  await expect(chooser).toBeHidden();
  const rice = slip.locator('[data-testid="slip-line"][data-number="81"]');
  await expect(rice.getByTestId("line-details")).toHaveText("Large · + Extra sauce");
  await expect(rice.getByTestId("slip-line-total")).toHaveText("£11.80");

  // A dish without options goes straight on, and can be dressed afterwards.
  await picker.getByTestId("menu-picker-search").fill("1");
  await picker.locator('[data-testid="menu-picker-dish"][data-number="1"]').click();
  await expect(chooser).toBeHidden();
  const duck = slip.locator('[data-testid="slip-line"][data-number="1"]');
  await expect(duck.getByTestId("slip-line-total")).toHaveText("£11.80");
  await expect(duck.getByTestId("line-details")).toHaveCount(0);

  // The bill's add-ons: the required one is on and cannot be taken off; the online-only one is not offered here.
  const addons = slip.getByTestId("slip-addons");
  await expect(addons.getByTestId("slip-addon")).toHaveCount(2);
  await expect(addons.locator('[data-addon="service-charge"]')).toBeChecked();
  await expect(addons.locator('[data-addon="service-charge"]')).toBeDisabled();
  await expect(addons.locator('[data-addon="carrier-bag"]')).not.toBeChecked();
  // "+10% · Always applied" stays together, beneath the name where there is no room beside it (DAN-190).
  const lines = await addons.getByText("Always applied").evaluate((element) => {
    const words = document.createRange();
    words.selectNodeContents(element);
    return new Set([...words.getClientRects()].map((part) => Math.round(part.bottom))).size;
  });
  expect(lines).toBe(1);
  // The total stays put beneath the lines, in the order's panel (DAN-82).
  await expect(order.getByTestId("slip-total")).toHaveText("£25.96");
  await addons.locator('[data-addon="carrier-bag"]').check();
  await expect(addons.getByTestId("slip-addon-amount")).toHaveText(["£2.36", "£0.10"]);
  await expect(order.getByTestId("slip-total")).toHaveText("£26.06");
  await picker.getByTestId("menu-picker-search").fill("");
  await shot(page, "addons-slip");
  // Saying how it is paid sends it: there is no Send or Place order button (DAN-75).
  await placeOrder(page);
  return "£26.06";
}

test("options and add-ons: set up by the owner, chosen at the counter, shown on the order, changed afterwards and recorded", async ({ page }) => {
  await openShop(page, "options");
  shots = true;
  await giveRiceSizes(page);
  await setAddons(page);
  const bill = await takeOrder(page);
  shots = false;

  // View ticket opens the order's own page (DAN-93): what was chosen under the item, and the bill's add-ons above the total.
  const sent = page.getByTestId("order-sent").filter({ visible: true });
  const href = (await sent.getByRole("link", { name: "View ticket" }).getAttribute("href"))!;
  const id = href.split("/").pop()!;
  expect(href).toBe(`/shop/orders/${id}`);
  await sent.getByRole("link", { name: "View ticket" }).click();
  const own = page.getByTestId("order-screen").locator(`[data-order-id="${id}"]`);
  await expect(own.getByTestId("line-details")).toHaveText("Large · + Extra sauce");
  await expect(own.getByTestId("docket-addon")).toHaveText(["Service charge 10%£2.36", "Carrier bag£0.10"]);
  await expect(own.getByTestId("docket-total")).toContainText(bill);
  // It is the order's page already: its number is no link to it.
  await expect(own.locator("a[data-testid='docket-number']")).toHaveCount(0);

  // The board's docket says how the item is taken; the bill's add-ons are the order page's.
  await nav(page, /^Orders/);
  const docket = page.locator(`[data-order-id="${id}"]`).filter({ visible: true }).first();
  await expect(docket.getByTestId("line-details")).toHaveText("Large · + Extra sauce");
  await expect(docket.getByTestId("docket-addon")).toHaveCount(0);
  // The way to the order's page from the board: a tap on the ticket, whose number is the link (DAN-172).
  await expect(docket.getByTestId("docket-number")).toHaveAttribute("href", `/shop/orders/${id}`);

  // Afterwards only the owner changes the bill's add-ons: the required charge comes off, and it is recorded.
  await page.goto(`/shop/orders/${id}`);
  // What is on the order, and the record of changes, are each a section of the order's page (DAN-77).
  const screen = page.getByTestId("order-screen").filter({ visible: true });
  await screen.getByTestId("order-open-items").click();
  const editor = screen.getByTestId("order-editor");
  await expect(editor.locator('[data-testid="edit-line"][data-number="81"]').getByTestId("line-details")).toHaveText("Large · + Extra sauce");
  const onBill = editor.getByTestId("edit-addons");
  await expect(onBill.locator('[data-addon="service-charge"]')).toBeChecked();
  await expect(onBill.locator('[data-addon="carrier-bag"]')).toBeChecked();
  await onBill.locator('[data-addon="service-charge"]').uncheck();
  await expect(editor.getByTestId("edit-total")).toContainText("£23.70");
  // Another rice, the regular one: chosen by the owner, priced from the menu.
  await editor.getByTestId("edit-add-search").fill("81");
  await editor.locator('[data-testid="edit-add-dish"][data-number="81"]').click();
  const chooser = page.getByTestId("dish-chooser");
  await expect(chooser).toBeVisible();
  await chooser.getByTestId("chooser-confirm").click();
  await expect(editor.getByTestId("edit-line")).toHaveCount(3);
  await expect(editor.getByTestId("edit-line").last().getByTestId("line-details")).toHaveText("Regular");
  await expect(editor.getByTestId("edit-total")).toContainText("£27.60");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor.getByTestId("edit-status")).toContainText("Saved.");
  await screen.getByTestId("order-back").click();
  await screen.getByTestId("order-open-record").click();
  const record = screen.getByTestId("order-record").getByTestId("record-entry").first();
  await expect(record).toContainText("Charges and discounts on the bill: Service charge, Carrier bag → Carrier bag");
  await expect(record.getByTestId("record-detail")).toHaveText("(Regular)");
  await expect(record).toContainText("£26.06 → £27.60");
});

test("new order asks how a dish with options is taken, and the slip lets it be changed", async ({ page }) => {
  await openShop(page, "chooser");
  await giveRiceSizes(page);
  await setAddons(page);
  await nav(page, /^Orders/);
  await page.getByTestId("create-order").filter({ visible: true }).click();
  // 81 from the menu (there is no keypad, DAN-91): the chooser opens, and two are taken there.
  const picker = page.getByTestId("menu-picker").filter({ visible: true });
  const dish81 = picker.locator('[data-testid="menu-picker-dish"][data-number="81"]');
  await dish81.click();
  const chooser = page.getByTestId("dish-chooser");
  await expect(chooser).toBeVisible();
  await expect(chooser.getByTestId("chooser-qty")).toHaveText("1");
  await chooser.getByRole("button", { name: "+" }).click();
  await expect(chooser.getByTestId("chooser-qty")).toHaveText("2");
  await chooser.getByTestId("chooser-confirm").click();
  // The till screen: the order is on the right, its lines in the slip (DAN-82).
  const order = page.getByTestId("till-order").filter({ visible: true });
  const line = order.getByTestId("order-slip").getByTestId("slip-line");
  await expect(line).toHaveCount(1);
  await expect(line.getByTestId("slip-qty")).toHaveText("2");
  await expect(line.getByTestId("line-details")).toHaveText("Regular");
  await expect(line.getByTestId("slip-line-total")).toHaveText("£7.80");

  // Changed on the slip: large, with the sauce. Still one line.
  await line.getByTestId("slip-change").click();
  await expect(chooser.locator('[data-choice="regular"]')).toBeChecked();
  await chooser.locator('[data-choice="large"]').check();
  await chooser.locator('[data-addon="extra-sauce"]').check();
  await expect(chooser.getByTestId("chooser-confirm")).toContainText("Update");
  await chooser.getByTestId("chooser-confirm").click();
  await expect(line).toHaveCount(1);
  await expect(line.getByTestId("line-details")).toHaveText("Large · + Extra sauce");
  await expect(line.getByTestId("slip-line-total")).toHaveText("£11.80");
  // The same dish the plain way is another line.
  await dish81.click();
  await chooser.getByTestId("chooser-confirm").click();
  await expect(line).toHaveCount(2);
  // 11.80 + 3.90, and 10% service. The total is beneath the lines, in the order's panel (DAN-82).
  await expect(order.getByTestId("slip-total")).toHaveText("£17.27");
});

test("an extra is set on an item or on a category, and is offered there and nowhere else", async ({ page }) => {
  await openShop(page, "extras");
  await nav(page, /^Menu/);
  await expect(page.getByRole("heading", { name: "Menu", exact: true })).toBeVisible();

  // The rice's own extra.
  const own = await openRiceExtras(page);
  await expect(own.getByTestId("addons-none")).toHaveText("No extras yet.");
  await addAddon(own, { name: "Fried egg", amount: "0.80" });
  await own.getByTestId("addons-save").click();
  await expect(own.getByTestId("addons-status")).toHaveText("Saved.");
  await page.getByTestId("dish-form").getByRole("button", { name: "Cancel" }).click();

  // The first category's extras: a dip for its own items, and a box for every category.
  await page.getByRole("button", { name: "Edit categories" }).click();
  const starters = page.getByTestId("category-row").first();
  await starters.getByTestId("category-extras-toggle").click();
  const onCategory = starters.getByTestId("category-extras");
  await addAddon(onCategory, { name: "Sweet chilli dip", amount: "0.50" });
  await addAddon(onCategory, { name: "Takeaway box", amount: "0.10", where: "every" });
  await onCategory.getByTestId("addons-save").click();
  await expect(onCategory.getByTestId("addons-status")).toHaveText("Saved.");
  await expect(starters.getByTestId("category-extras-toggle")).toHaveText("Extras (2)");
  // The box shows on every other category too, where it can be changed.
  await expect(page.getByTestId("category-row").nth(1).getByTestId("category-extras-toggle")).toHaveText("Extras (1)");
  await page.getByRole("button", { name: "Done" }).click();

  // The rice says what it gets from its category, apart from its own.
  const again = await openRiceExtras(page);
  await expect(again.getByTestId("addon-row")).toHaveCount(1);
  await expect(again.getByTestId("extra-inherited")).toHaveText(["Takeaway box+£0.10"]);
  await page.getByTestId("dish-form").getByRole("button", { name: "Cancel" }).click();
  // None of them is a charge on the bill.
  const bill = page.getByTestId("addons-section").filter({ visible: true });
  await expect(bill.getByTestId("addon-line")).toHaveCount(0);
  await expect(bill.getByTestId("addons-none")).toHaveText("No charges or discounts yet.");

  // At the till: the duck (a starter) has the dip and the box; the rice has its egg and the box.
  await nav(page, /^Orders/);
  await page.getByTestId("create-order").filter({ visible: true }).click();
  const picker = page.getByTestId("menu-picker").filter({ visible: true });
  const chooser = page.getByTestId("dish-chooser");
  const offered = () => chooser.locator("[data-addon]").evaluateAll((boxes) => boxes.map((box) => box.getAttribute("data-addon")));
  await picker.locator('[data-testid="menu-picker-dish"][data-number="1"]').click();
  await expect(chooser).toBeVisible();
  expect(await offered()).toEqual(["sweet-chilli-dip", "takeaway-box"]);
  await chooser.getByRole("button", { name: "Cancel" }).click();
  await picker.getByTestId("menu-picker-search").fill("81");
  await picker.locator('[data-testid="menu-picker-dish"][data-number="81"]').click();
  await expect(chooser).toBeVisible();
  expect(await offered()).toEqual(["fried-egg", "takeaway-box"]);
  await chooser.locator('[data-addon="fried-egg"]').check();
  await chooser.getByTestId("chooser-confirm").click();
  const order = page.getByTestId("till-order").filter({ visible: true });
  // 3.90 and 0.80.
  await expect(order.getByTestId("slip-total")).toHaveText("£4.70");
  await expect(order.getByTestId("line-details")).toHaveText("+ Fried egg");
});

test("the owner fills in what an extra brings, or says that it has none of the 14, and the menu names what is left blank (DAN-310)", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1280, height: 1000 });
  const shop = await makeCloudShop(page.request, "brings");
  const kept = () => cloudGraphql<{ addons: unknown[] }>(page.request, "{ addons { id allergens noAllergens } }", {}, shop.token);
  await openAsOwner(page, shop);
  await nav(page, /^Menu/);
  const extras = await openRiceExtras(page);
  await addAddon(extras, { name: "Extra cheese", amount: "0.80" });
  await addAddon(extras, { name: "Lemon", amount: "0.20" });
  await addAddon(extras, { name: "No egg", minus: true, amount: "0.30" });
  // Money off brings nothing to the item, so it has nothing to fill in.
  const brings = extras.getByTestId("extra-brings");
  await expect(brings.locator("summary")).toHaveText(["What this extra adds · allergens not filled in", "What this extra adds · allergens not filled in"]);
  await extras.getByTestId("addons-save").click();
  await expect(extras.getByTestId("addons-status")).toHaveText("Saved.");
  // Nothing turns into "none" by itself.
  expect((await kept()).addons).toEqual([
    { id: "extra-cheese", allergens: [], noAllergens: false },
    { id: "lemon", allergens: [], noAllergens: false },
    { id: "no-egg", allergens: [], noAllergens: false },
  ]);
  await page.getByTestId("dish-form").getByRole("button", { name: "Cancel" }).click();
  const blank = page.getByTestId("menu-extras-blank");
  await expect(blank).toHaveText(
    "2 extras or choices have no allergens filled in: Extra cheese, Lemon. Customers read that they are not given. To fill them in, open the item or the category, then Extras or Options.",
  );

  await openRiceExtras(page);
  await brings.first().locator("summary").click();
  await brings.first().locator('[data-ref="allergens/milk"]').check();
  await expect(brings.first().locator("summary")).toHaveText("What this extra adds: Milk");
  await extras.getByTestId("addons-save").click();
  await expect(extras.getByTestId("addons-status")).toHaveText("Saved.");
  await page.getByTestId("dish-form").getByRole("button", { name: "Cancel" }).click();
  await expect(blank).toContainText("1 extra or choice has no allergens filled in: Lemon. ");

  await openRiceExtras(page);
  await brings.nth(1).locator("summary").click();
  await brings.nth(1).getByTestId("extra-constraints-none").check();
  await expect(brings.nth(1).locator("summary")).toHaveText("What this extra adds · None of the 14");
  await extras.getByTestId("addons-save").click();
  await expect(extras.getByTestId("addons-status")).toHaveText("Saved.");
  expect((await kept()).addons).toEqual([
    { id: "extra-cheese", allergens: ["milk"], noAllergens: false },
    { id: "lemon", allergens: [], noAllergens: true },
    { id: "no-egg", allergens: [], noAllergens: false },
  ]);
  await page.getByTestId("dish-form").getByRole("button", { name: "Cancel" }).click();
  await expect(blank).toHaveCount(0);

  // Another change to an extra leaves what it brings as it was, on a page opened anew.
  await page.reload();
  await openRiceExtras(page);
  await expect(brings.locator("summary")).toHaveText(["What this extra adds: Milk", "What this extra adds · None of the 14"]);
  await extras.locator('input[name="addon-amount"]').first().fill("0.90");
  await extras.getByTestId("addons-save").click();
  await expect(extras.getByTestId("addons-status")).toHaveText("Saved.");
  expect((await kept()).addons[0]).toEqual({ id: "extra-cheese", allergens: ["milk"], noAllergens: false });
  await page.getByTestId("dish-form").getByRole("button", { name: "Cancel" }).click();

  // A choice left blank is named with its item: "Large" alone says nothing.
  await expect(blank).toHaveCount(0);
  await giveRiceSizes(page);
  await expect(blank).toContainText("2 extras or choices have no allergens filled in: Regular (Egg fried rice), Large (Egg fried rice). ");
});

test("in a shop that sells only goods, an extra with nothing filled in is not named (DAN-310)", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1280, height: 1000 });
  const shop = await makeCloudShop(page.request, "giftbox", { allergens: false });
  await cloudGraphql(page.request, "mutation { setShopType(type: retail) }", {}, shop.token);
  await openAsOwner(page, shop);
  await nav(page, /^(Menu|Catalogue)/);
  const extras = await openRiceExtras(page);
  await addAddon(extras, { name: "Gift box", amount: "3.00" });
  await expect(extras.getByTestId("extra-brings").locator("summary")).toHaveText("What this extra adds");
  await extras.getByTestId("addons-save").click();
  await expect(extras.getByTestId("addons-status")).toHaveText("Saved.");
  await page.getByTestId("dish-form").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByTestId("menu-extras-blank")).toHaveCount(0);
});

test("signed in with the form: the bill New order showed is the bill the cloud made", async ({ page, request }) => {
  // Every save goes to the cloud.
  test.setTimeout(120_000);
  const shop = await makeCloudShop(request, "options");
  await page.setViewportSize({ width: 1280, height: 1000 });
  await signInOwner(page, shop);
  await giveRiceSizes(page);
  await setAddons(page);

  const bill = await takeOrder(page);
  const sent = page.getByTestId("order-sent").filter({ visible: true });
  await sent.getByRole("link", { name: "View ticket" }).click();
  const own = page.getByTestId("order-screen");
  // These figures are the cloud's own: the order as it came back.
  await expect(own.getByTestId("docket-addon")).toHaveText(["Service charge 10%£2.36", "Carrier bag£0.10"]);
  await expect(own.getByTestId("line-details").first()).toHaveText("Large · + Extra sauce");
  await expect(own.getByTestId("docket-total")).toContainText(bill);
});
