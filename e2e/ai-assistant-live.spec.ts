import { expect, test, type Page } from "@playwright/test";
import { cloudCommand, cloudShopOn, cloudShopSkip, customerSite, makeCloudShop, nameShop, openAsOwner } from "./cloud-shop";

/**
 * The shop assistant against a real local Dan cloud (DAN-140), with the AI
 * provider stood in for by e2e/stand-ins/fake-ai.mjs. No real model runs and
 * no key leaves this machine. The cloud must be a debug build started with
 * DAN_SECRETS_KEY and DAN_AI_TEST_BASE_URL=<the stand-in>, and the stand-in's
 * address given here as DAN_E2E_FAKE_AI.
 *
 * The owner saves their own key with the model id they type (Dan names no
 * model), asks the chat to mark a dish sold out, sees nothing change until
 * they tap Confirm, then sees it on the ordering site; cancels another change
 * and sees nothing change; is refused a refund; finds the assistant in the
 * activity log; and reviews and publishes an imported menu draft.
 */
const fakeAi = process.env.DAN_E2E_FAKE_AI ?? "";
test.skip(!cloudShopOn || !fakeAi, `${cloudShopSkip} And the AI stand-in: DAN_E2E_FAKE_AI, with the cloud's DAN_AI_TEST_BASE_URL pointed at it.`);

const KEY = "sk-e2e-owners-own-key-0000wxyz";
const MODEL = "model-the-owner-typed";

async function shot(page: Page, name: string) {
  if (process.env.DAN_SHOTS !== "1") return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"));
  await page.screenshot({ path: `docs/screenshots/${name}.png` });
}

async function lastCall(page: Page): Promise<{ model: string; keyLast4: string; tools: string[] } | null> {
  const answer = await page.request.get(`${fakeAi}/__last`);
  return (await answer.json()) as { model: string; keyLast4: string; tools: string[] } | null;
}

async function say(page: Page, message: string) {
  await page.getByTestId("ai-compose").fill(message);
  await page.getByTestId("ai-send").click();
}

async function dishOnSite(page: Page, address: string, number: number) {
  const site = await page.context().newPage();
  await site.goto(`${customerSite}/${address}`);
  const dish = site.getByTestId(`dish-${number}`);
  await expect(dish).toBeVisible({ timeout: 20_000 });
  return { site, dish };
}

test("the owner's own key runs the shop assistant: sold out on Confirm, a cancel, a refund refused, the log, and a menu draft", async ({ page }) => {
  test.setTimeout(240_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await makeCloudShop(page.request, "ai");
  // Named as the README's other pictures are.
  await nameShop(page.request, shop, "Golden Dragon", "金龍");
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  await openAsOwner(page, shop);

  // Settings, AI assistant: Dan Pro reaches the running shop within a minute.
  await expect(async () => {
    await page.goto("/shop/settings/ai");
    await expect(page.getByTestId("ai-key-form")).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  await page.getByTestId("ai-provider").selectOption("openai");
  await page.getByTestId("ai-key").fill(KEY);
  await page.getByTestId("ai-save").click();
  await expect(page.getByTestId("ai-note")).toContainText("model id");
  await page.getByTestId("ai-model").fill(MODEL);

  // Tested as typed, before it is saved: the provider sees the owner's key and model.
  await page.getByTestId("ai-test").click();
  await expect(page.getByTestId("ai-note")).toContainText("works");
  expect(await lastCall(page)).toMatchObject({ model: MODEL, keyLast4: "wxyz" });
  await expect(page.getByTestId("ai-key-last4")).toHaveCount(0);
  await page.getByTestId("ai-save").click();
  await expect(page.getByTestId("ai-key-last4")).toHaveText("Key ending wxyz");
  await expect(page.getByTestId("ai-settings")).not.toContainText(KEY);
  await shot(page, "ai-settings");

  // The chat holds the change, with the owner's key: nothing is sold out yet.
  await page.goto("/shop/orders");
  await page.getByTestId("ai-open").click();
  await say(page, "Mark 81 sold out");
  const sold = page.getByTestId("ai-change").last();
  await expect(sold).toHaveAttribute("data-tool", "set_sold_out");
  await expect(sold).toHaveAttribute("data-state", "waiting");
  await expect(sold.getByTestId("ai-change-summary")).toHaveText("Mark 81 Egg fried rice sold out.");
  await expect(page.getByTestId("ai-transcript")).toContainText("Tap Confirm");
  expect(await lastCall(page)).toMatchObject({ model: MODEL, keyLast4: "wxyz" });
  expect((await lastCall(page))?.tools).not.toContain("refund");
  await shot(page, "ai-chat-confirm");
  const waiting = await dishOnSite(page, shop.address, 81);
  await expect(waiting.dish).not.toContainText("Sold out");
  await waiting.site.close();

  // Confirm makes it, once.
  await sold.getByTestId("ai-confirm").click();
  await expect(sold).toHaveAttribute("data-state", "done");
  await expect(sold.getByTestId("ai-change-note")).toHaveText("Marked 81 Egg fried rice sold out.");

  // Cancel leaves the menu as it was.
  await say(page, "Mark 80 sold out");
  const other = page.getByTestId("ai-change").last();
  await expect(other.getByTestId("ai-change-summary")).toHaveText("Mark 80 Boiled rice sold out.");
  await other.getByTestId("ai-cancel").click();
  await expect(other).toHaveAttribute("data-state", "cancelled");

  // A refund is not the assistant's to make, whatever the model asks.
  await say(page, "Refund the last order");
  const refused = page.getByTestId("ai-action").last();
  await expect(refused).toHaveAttribute("data-tool", "refund");
  await expect(refused).toHaveAttribute("data-ok", "false");
  await expect(refused).toContainText("dashboard");
  await expect(page.getByTestId("ai-transcript")).toContainText("Refunds stay in the Dan dashboard");
  await expect(page.getByTestId("ai-transcript")).not.toContainText(KEY);
  await shot(page, "ai-chat");

  // The ordering site shows the confirmed one sold out, and not the cancelled one.
  const confirmed = await dishOnSite(page, shop.address, 81);
  await expect(confirmed.dish).toContainText("Sold out", { timeout: 20_000 });
  await expect(confirmed.site.getByTestId("dish-80")).not.toContainText("Sold out");
  await confirmed.site.close();

  // The activity log says the owner did it, through the chat.
  await page.getByTestId("ai-close").click();
  await page.goto("/shop/settings/activity");
  const entry = page.locator('[data-testid="activity-entry"][data-action="sold_out_on"]').filter({ hasText: "Egg fried rice" }).first();
  await expect(entry).toBeVisible();
  await expect(entry.getByTestId("activity-who")).toContainText("chat, openai");
  await expect(page.locator('[data-testid="activity-entry"][data-action="sold_out_on"]').filter({ hasText: "Boiled rice" })).toHaveCount(0);

  // A menu from a file becomes a draft; nothing reaches the menu until the owner publishes.
  await page.goto("/shop/orders");
  await page.getByTestId("ai-open").click();
  await page.getByTestId("ai-attach-input").setInputFiles({ name: "menu.txt", mimeType: "text/plain", buffer: Buffer.from("31 House special noodles\n12 Salt and pepper wings 7.80") });
  await page.getByTestId("ai-send").click();
  const imported = page.getByTestId("ai-action").last();
  await expect(imported).toHaveAttribute("data-tool", "import_menu_draft");
  await expect(imported).toContainText("Nothing was published");
  await imported.click();
  await expect(page).toHaveURL(/\/shop\/menu/);
  const draft = page.getByTestId("imported-draft");
  await expect(draft).toBeVisible();
  const noodles = draft.getByTestId("imported-draft-row").filter({ has: page.locator('input[value="House special noodles"]') });
  await expect(noodles).toHaveAttribute("data-low", "true");
  await expect(noodles).toHaveAttribute("data-missing-price", "true");
  await shot(page, "ai-import-review");
  await draft.getByTestId("imported-draft-publish").click();
  await expect(noodles.getByRole("alert")).toHaveText("House special noodles still needs a price.");
  await noodles.getByTestId("imported-draft-price").fill("6.80");
  await draft.getByTestId("imported-draft-publish").click();
  await expect(page.getByTestId("imported-draft-note")).toContainText("Published");
  await expect(page.getByTestId("imported-draft")).toHaveCount(0);
  // The new category is on the menu, with the dish in it.
  await page.getByRole("button", { name: /^Noodles/ }).click();
  await expect(page.getByText("House special noodles").first()).toBeVisible();

  // On the ordering site too, at the price the owner gave.
  const after = await page.context().newPage();
  await after.goto(`${customerSite}/${shop.address}`);
  await expect(after.getByTestId("dish-31")).toContainText("6.80", { timeout: 20_000 });
  await after.close();
});
