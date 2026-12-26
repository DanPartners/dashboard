import { expect, test, type Page } from "@playwright/test";
import { cloudCommand, cloudGraphql, cloudShopOn, cloudShopSkip, customerSite, makeCloudShop, nameShop, openAsOwner, type CloudShop } from "./cloud-shop";

/**
 * Menu, Import a menu (DAN-144), against a real local Dan cloud and the
 * ordering site. A CSV works on Dan Basic: it becomes a draft matched against
 * the menu (new, changed, the same), a dish not in it is ticked to hide, the
 * draft is published as a merge, the ordering site shows it, and Undo puts
 * the menu back. On Dan Pro, the owner's own AI reads a photo: the AI is
 * e2e/stand-ins/fake-ai.mjs, so no model runs and no key leaves this machine.
 */
test.skip(!cloudShopOn, cloudShopSkip);

const fakeAi = process.env.DAN_E2E_FAKE_AI ?? "";

async function shot(page: Page, name: string) {
  if (process.env.DAN_SHOTS !== "1") return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"));
  await page.screenshot({ path: `docs/screenshots/${name}.png` });
}

const row = (page: Page, number: number) => page.locator(`[data-testid="imported-draft-row"][data-number="${number}"]`);

/** The ordering site, opened fresh: what customers see. */
async function site(page: Page, shop: CloudShop) {
  const customer = await page.context().newPage();
  await customer.goto(`${customerSite}/${shop.address}`);
  await expect(customer.getByTestId("dish-80")).toBeVisible({ timeout: 20_000 });
  return customer;
}

const CSV = [
  "number,name_en,name_zh,price,category_en,category_zh,allergens,description_en,includes,sold_out",
  "81,Egg fried rice,蛋炒飯,4.20,Rice,飯,,,,",
  "80,Boiled rice,白飯,3.10,Rice,飯,,,,",
  "300,Salt and pepper squid,椒鹽魷魚,7.50,Chef's specials,廚師推介,molluscs,,,",
  "302,Squid set,魷魚套餐,9.90,Chef's specials,廚師推介,,,81x1;300x1,",
].join("\n");

test("a CSV on Dan Basic: a draft matched to the menu, a dish hidden, published, then undone", async ({ page }) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await makeCloudShop(page.request, "import");
  await nameShop(page.request, shop, "Golden Dragon", "金龍");
  await openAsOwner(page, shop);
  await page.goto("/shop/menu");

  // Reading with AI is Dan Pro: locked on Basic, with Dan's sentence. A CSV is for every plan.
  await page.getByTestId("menu-import-open").click();
  const dialog = page.getByTestId("menu-import");
  await expect(dialog.getByTestId("menu-import-source-csv")).toHaveAttribute("aria-pressed", "true");
  await dialog.getByTestId("menu-import-source-file").click();
  await expect(dialog.getByTestId("menu-import-pro")).toHaveText("Part of Dan Pro. Email hello@dan.partners to move your shop to Pro.");
  await expect(dialog.getByTestId("menu-import-go")).toBeDisabled();
  await dialog.getByTestId("menu-import-source-csv").click();
  await dialog.getByTestId("menu-import-csv").setInputFiles({ name: "golden-dragon.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await shot(page, "menu-import-csv");
  await dialog.getByTestId("menu-import-go").click();

  // The draft, matched against the menu. Nothing has changed yet.
  const draft = page.getByTestId("imported-draft");
  await expect(draft).toBeVisible();
  await expect(page.getByTestId("imported-draft-note")).toContainText("Draft ready");
  await expect(draft.getByTestId("imported-draft-summary")).toHaveText("2 new · 1 changed · 1 the same");
  await expect(row(page, 81)).toHaveAttribute("data-state", "changed");
  await expect(row(page, 81).getByTestId("imported-draft-changes")).toHaveText("Price: £3.90 → £4.20");
  await expect(row(page, 300)).toHaveAttribute("data-state", "new");
  await expect(row(page, 300).getByTestId("imported-draft-allergens")).toHaveText("Allergens printed: Molluscs");
  await expect(row(page, 302).getByTestId("imported-draft-set")).toHaveText("Has 1 × 81, 1 × 300");
  await expect(row(page, 80)).toHaveAttribute("data-state", "same");
  await expect(row(page, 80)).toBeHidden();

  // Dishes not in the file stay unless ticked: hide one.
  await draft.getByTestId("imported-draft-left").locator("summary").click();
  const beef = draft.locator('[data-testid="imported-draft-left-row"][data-number="42"]');
  await beef.getByTestId("imported-draft-hide").check();
  await expect(draft.getByTestId("imported-draft-summary")).toHaveText("2 new · 1 changed · 1 the same · 1 to hide");
  await draft.evaluate((element) => element.scrollIntoView({ block: "start" }));
  await shot(page, "menu-import-review");
  const before = await site(page, shop);
  await expect(before.getByTestId("dish-81")).toContainText("3.90");
  await expect(before.getByTestId("dish-300")).toHaveCount(0);
  await before.close();

  // Publish merges it in.
  await draft.getByTestId("imported-draft-publish").click();
  await expect(page.getByTestId("imported-draft-note")).toContainText("Published");
  await expect(page.getByTestId("imported-draft")).toHaveCount(0);
  const undo = page.getByTestId("import-undo");
  await expect(undo).toBeVisible();
  await page.getByRole("button", { name: /^Chef's specials/ }).click();
  await expect(page.getByText("Salt and pepper squid").first()).toBeVisible();
  const after = await site(page, shop);
  await expect(after.getByTestId("dish-81")).toContainText("4.20", { timeout: 20_000 });
  await expect(after.getByTestId("dish-300")).toContainText("7.50");
  await expect(after.getByTestId("dish-302")).toBeVisible();
  await expect(after.getByTestId("dish-42")).toHaveCount(0);
  await after.close();

  // Undo puts the menu back as it was.
  await undo.getByTestId("import-undo-open").click();
  await shot(page, "menu-import-undo");
  await undo.getByTestId("import-undo-yes").click();
  await expect(page.getByTestId("imported-draft-note")).toHaveText("Import undone. The menu is as it was.");
  await expect(page.getByTestId("import-undo")).toHaveCount(0);
  const undone = await site(page, shop);
  await expect(undone.getByTestId("dish-81")).toContainText("3.90", { timeout: 20_000 });
  await expect(undone.getByTestId("dish-300")).toHaveCount(0);
  await expect(undone.getByTestId("dish-42")).toBeVisible();
  await undone.close();

  // The log says who did each step, and how.
  await page.goto("/shop/settings/activity");
  await expect(page.locator('[data-testid="activity-entry"][data-action="menu_import_undone"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="activity-entry"][data-action="menu_import_draft"]').first().getByTestId("activity-who")).toContainText("csv");
});

/** A 1 by 1 PNG: the stand-in AI answers any attached file the same way. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

test("Dan Pro: the owner's own AI reads a photo into a draft with sizes, extras, a set and allergens", async ({ page }) => {
  test.skip(!fakeAi, "Needs the AI stand-in: DAN_E2E_FAKE_AI, with the cloud's DAN_AI_TEST_BASE_URL pointed at it.");
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await makeCloudShop(page.request, "aimport");
  await nameShop(page.request, shop, "Golden Dragon", "金龍");
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  // Dan Pro reaches the running shop within a minute; then the owner saves their own key.
  await expect(async () => {
    await cloudGraphql(
      page.request,
      'mutation { setAiKey(provider: openai, apiKey: "sk-e2e-owners-own-key-0000wxyz", model: "model-the-owner-typed") { configured } }',
      {},
      shop.token,
    );
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  await openAsOwner(page, shop);
  await page.goto("/shop/menu");

  await page.getByTestId("menu-import-open").click();
  const dialog = page.getByTestId("menu-import");
  await dialog.getByTestId("menu-import-source-file").click();
  await expect(dialog.getByTestId("menu-import-pro")).toHaveCount(0);
  await dialog.getByTestId("menu-import-file").setInputFiles({ name: "specials-board.png", mimeType: "image/png", buffer: PNG });
  await dialog.getByTestId("menu-import-go").click();

  const draft = page.getByTestId("imported-draft");
  await expect(draft).toBeVisible({ timeout: 30_000 });
  await expect(draft.getByTestId("imported-draft-summary")).toHaveText("3 new · 1 changed · 0 the same");
  const squid = row(page, 300);
  await expect(squid).toHaveAttribute("data-missing-price", "true");
  await expect(squid).toHaveAttribute("data-low", "true");
  await expect(squid).toContainText("Check allergens");
  const curry = row(page, 301);
  await expect(curry.getByTestId("imported-draft-size-price")).toHaveCount(2);
  await expect(curry.getByTestId("imported-draft-extras")).toContainText("Fried egg");
  await expect(curry.getByTestId("imported-draft-extra-price")).toHaveValue("1.00");
  await expect(row(page, 302).getByTestId("imported-draft-set")).toHaveText("Has 1 × 81, 1 × 300");
  await shot(page, "menu-import-ai-review");

  // Dan never guesses a price: publishing waits for the owner's.
  await draft.getByTestId("imported-draft-publish").click();
  await expect(squid.getByTestId("imported-draft-wrong")).toContainText("still needs a price.");
  await squid.getByTestId("imported-draft-price").fill("7.50");
  await draft.getByTestId("imported-draft-publish").click();
  await expect(page.getByTestId("imported-draft-note")).toContainText("Published");

  const customer = await site(page, shop);
  await expect(customer.getByTestId("dish-300")).toContainText("7.50", { timeout: 20_000 });
  await expect(customer.getByTestId("dish-301")).toContainText("4.50");
  await expect(customer.getByTestId("dish-81")).toContainText("4.20");
  await customer.close();
});
