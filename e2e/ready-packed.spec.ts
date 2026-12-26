import { expect, test, type Page } from "@playwright/test";
import { cloud, cloudShopOn, cloudShopSkip, customerSite, ownerShop } from "./cloud-shop";
import { unreadable } from "./words";

/**
 * Food and drink its maker packed (DAN-311): the owner says that an item
 * comes ready packed and types what its label says, which the law wants a
 * customer to be able to read before they order it. The Menu page counts the
 * ones whose label is still to fill in. On a shop of its own in a local Dan
 * cloud (e2e/cloud-shop.ts).
 */
test.skip(!cloudShopOn, cloudShopSkip);
test.describe.configure({ timeout: 120_000 });

const LABEL = "Egg fried rice, chilled\nIngredients: rice, egg, soya sauce.\n300 g\nKeep below 5°C.\nMade by Rice Kitchen Ltd, 1 Mill Lane, Leeds, LS1 1AA";

const row = (page: Page, name: string) => page.getByTestId("menu-row").filter({ hasText: name });

/** An item's editor, on the page that says what it carries. */
async function openCarries(page: Page, name: string) {
  await row(page, name).getByTestId("menu-row-open").click();
  await page.getByTestId("dish-section-carries").click();
  return page.getByTestId("dish-form");
}

/** What a customer is sent of an item's label. */
async function onTheSite(page: Page, address: string, number: number) {
  const answer = await page.request.post(`${cloud}/graphql?shop=${address}`, { headers: { origin: customerSite }, data: { query: "{ catalog { items { number readyPacked labelText } } }" } });
  const { data } = (await answer.json()) as { data: { catalog: { items: { number: number; readyPacked: boolean; labelText: string }[] } } };
  const { readyPacked, labelText } = data.catalog.items.find((item) => item.number === number)!;
  return { readyPacked, labelText };
}

test("an item that comes ready packed asks for its label, the Menu page counts it until it is typed, and customers get it", async ({ page }) => {
  const shop = await ownerShop(page, "packed");
  await page.goto("/shop/menu");
  // Boiled rice has no allergens filled in: that notice is there already.
  await expect(page.getByTestId("menu-allergens-blank")).toBeVisible();
  await expect(page.getByTestId("menu-labels-blank")).toHaveCount(0);

  let form = await openCarries(page, "Egg fried rice");
  const tick = form.getByRole("checkbox", { name: "This is food or drink that comes ready packed" });
  await expect(tick).not.toBeChecked();
  await expect(form.getByLabel("What the label says")).toHaveCount(0);
  await tick.check();
  await expect(form.getByLabel("What the label says")).toHaveValue("");
  await expect(form.locator("#dish-label-hint")).toContainText("the ingredients, the weight or volume, how to keep it, who makes it");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("menu-notice")).toHaveText("Saved.");

  // Counted, with a way to it. The other notice has its own.
  const labels = page.getByTestId("menu-labels-blank");
  await expect(labels).toContainText("1 ready-packed item has no label filled in");
  await labels.getByTestId("menu-labels-blank-show").click();
  await expect(page.getByTestId("menu-row")).toHaveCount(1);
  await expect(row(page, "Egg fried rice")).toBeVisible();
  await page.getByTestId("menu-allergens-blank-show").click();
  await expect(page.getByTestId("menu-row")).toHaveCount(1);
  await expect(row(page, "Boiled rice")).toBeVisible();
  await expect(labels.getByTestId("menu-labels-blank-show")).toHaveText("Show them");
  await labels.getByTestId("menu-labels-blank-show").click();

  form = await openCarries(page, "Egg fried rice");
  await form.getByLabel("What the label says").fill(LABEL);
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(labels).toHaveCount(0);
  // Nothing left to show alone: the whole menu again.
  await expect(page.getByTestId("menu-row")).toHaveCount(6);
  expect(await onTheSite(page, shop.address, 81)).toEqual({ readyPacked: true, labelText: LABEL });
  // The next one that comes without its label is counted, and the menu stays whole until the owner asks for it alone.
  form = await openCarries(page, "Prawn toast");
  await tick.check();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(labels).toBeVisible();
  await expect(page.getByTestId("menu-row")).toHaveCount(6);
  form = await openCarries(page, "Prawn toast");
  await form.getByLabel("What the label says").fill("Prawns, bread, sesame seeds.");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(labels).toHaveCount(0);

  // Not ready packed after all: customers get nothing, and the owner's words are kept.
  form = await openCarries(page, "Egg fried rice");
  await expect(form.getByLabel("What the label says")).toHaveValue(LABEL);
  await tick.uncheck();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(labels).toHaveCount(0);
  expect(await onTheSite(page, shop.address, 81)).toEqual({ readyPacked: false, labelText: "" });
  await openCarries(page, "Egg fried rice");
  await tick.check();
  await expect(page.getByLabel("What the label says")).toHaveValue(LABEL);
});

test("a new item can come with its label, and one that is too long is said at the field", async ({ page }) => {
  const shop = await ownerShop(page, "packednew");
  await page.goto("/shop/menu");
  await page.getByRole("button", { name: "Add item" }).first().click();
  const form = page.getByTestId("dish-form");
  await form.locator('[name="dish-number"]').fill("90");
  await form.locator('[name="dish-name"]').fill("Cola");
  await form.locator('[name="dish-price"]').fill("1.80");
  await page.getByTestId("dish-section-carries").click();
  await form.getByRole("checkbox", { name: "This is food or drink that comes ready packed" }).check();
  await form.getByLabel("What the label says").fill("a".repeat(2001));
  // Said on the page that can put it right, whichever is open.
  await page.getByTestId("dish-section-basics").click();
  await form.getByRole("button", { name: "Add to menu" }).click();
  await expect(form).toHaveAttribute("data-section", "carries");
  await expect(form.locator("#dish-label-error")).toHaveText("The words of the label are too long: up to 2,000 letters.");
  await expect(form.getByLabel("What the label says")).toBeFocused();
  await form.getByLabel("What the label says").fill("  Cola. Carbonated water, sugar. 330 ml.  ");
  await form.getByRole("button", { name: "Add to menu" }).click();
  await expect(form).toHaveCount(0);
  expect(await onTheSite(page, shop.address, 90)).toEqual({ readyPacked: true, labelText: "Cola. Carbonated water, sugar. 330 ml." });
});

test("on the smallest phone, in Chinese, the label can be read and typed, and leaving asks first", async ({ page }) => {
  await ownerShop(page, "packedphone");
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("dan.v1")!) as Record<string, unknown>;
    localStorage.setItem("dan.v1", JSON.stringify({ ...saved, locale: "zh-Hant" }));
  });
  await page.goto("/shop/menu");
  const form = await openCarries(page, "蛋炒飯");
  await form.getByRole("checkbox", { name: "這是預先包裝的食品或飲品" }).check();
  await expect(form.getByLabel("標籤資料")).toBeVisible();
  expect(await unreadable(page)).toEqual([]);
  await form.getByRole("button", { name: "取消" }).click();
  await expect(page.getByTestId("leave-question")).toBeVisible();
});
