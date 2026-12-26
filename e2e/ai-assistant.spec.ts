import { expect, test, type Page } from "@playwright/test";
import { answerShop, type FixturePlan } from "./ai-fixture";

/**
 * The assistant's screens, without a Dan cloud. The shop's other answers are
 * stood in for here, and the assistant answers in the browser
 * (`sessionStorage` `dan.ai.mock`, which a production build ignores).
 * Pictures go to the run's output folder, or to docs/screenshots with
 * DAN_SHOTS=1. The same screens against a real Dan cloud are in
 * ai-assistant-live.spec.ts.
 */

const saved = {
  version: 1,
  session: {
    mode: "remote",
    home: "cloud",
    serverUrl: "http://localhost:3000",
    token: "visual-token",
    cloudUrl: "http://localhost:3000",
    cloudToken: "visual-token",
    addressName: "golden-dragon",
    shopAddress: "http://localhost:3001/golden-dragon",
    shop: {
      id: "golden-dragon",
      name: "Golden Dragon",
      nameZh: "金龍",
      address: "48 High Street, Watford WD17 2BS",
      city: "Watford",
      phone: "01923 220418",
    },
    staff: { id: "mei", name: "Mei", role: "owner" },
  },
  locale: "en",
  focus: null,
  orderingAddress: null,
  soundMuted: true,
  ordersLayout: "board",
  printOnAccept: false,
};

let plan: FixturePlan = "PRO";

test.beforeEach(async ({ page }) => {
  await page.route("**/graphql", async (route) => {
    const body = route.request().postDataJSON() as { query?: string; variables?: Record<string, unknown> };
    const query = body.query ?? "";
    const data = answerShop(query, body.variables, plan);
    if (data) {
      await route.fulfill({ json: { data } });
      return;
    }
    console.log("UNMATCHED", query.slice(0, 220));
    await route.fulfill({ status: 400, json: { errors: [{ message: "Cannot query field" }] } });
  });
  await page.routeWebSocket(/graphql\/ws/, (socket) => {
    socket.onMessage((message) => {
      const text = typeof message === "string" ? message : Buffer.from(message).toString("utf8");
      try {
        const parsed = JSON.parse(text) as { type?: string };
        if (parsed.type === "connection_init") socket.send(JSON.stringify({ type: "connection_ack" }));
      } catch {
        // Not a protocol message.
      }
    });
  });
});

async function openShop(page: Page, options: { plan: FixturePlan; preset: "saved" | "empty"; chat?: boolean }) {
  plan = options.plan;
  await page.addInitScript(
    (value) => {
      localStorage.setItem("dan.v1", JSON.stringify(value.saved));
      sessionStorage.setItem("dan.ai.mock", "1");
      sessionStorage.setItem("dan.ai.preset", value.preset);
    },
    { saved, preset: options.preset },
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/shop/orders");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 45_000 });
  // The button shows only on Dan Pro with the shop's own key saved (DAN-164).
  if (options.chat ?? true) await expect(page.getByTestId("ai-open")).toBeVisible();
}

async function shot(page: Page, name: string, fullPage = false) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"));
  const path = process.env.DAN_SHOTS === "1" ? `docs/screenshots/${name}.png` : test.info().outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage });
}

test("chat with a key, and an imported draft to review", async ({ page }) => {
  test.setTimeout(120_000);
  await openShop(page, { plan: "PRO", preset: "saved" });
  await page.getByTestId("ai-open").click();
  await expect(page.getByTestId("ai-suggest-sold-out")).toBeVisible();
  await page.getByTestId("ai-suggest-sold-out").click();
  // The change waits for the owner: nothing is done until Confirm.
  const change = page.getByTestId("ai-change");
  await expect(change).toHaveAttribute("data-state", "waiting");
  await expect(change.getByTestId("ai-change-summary")).toHaveText("Mark 12 Salt and pepper chicken wings sold out.");
  await expect(change).toContainText("Nothing changes until you press Confirm");
  await expect(page.getByTestId("ai-transcript")).toContainText("Tap Confirm");
  await shot(page, "ai-chat-with-key-desktop");
  await change.getByTestId("ai-confirm").click();
  await expect(change).toHaveAttribute("data-state", "done");
  await expect(change.getByTestId("ai-change-note")).toHaveText("Marked 12 Salt and pepper chicken wings sold out.");
  await expect(change.getByTestId("ai-confirm")).toHaveCount(0);

  await page.getByTestId("ai-close").click();
  await page.getByTestId("ai-open").click();
  await page.getByTestId("ai-attach-input").setInputFiles({ name: "menu.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 menu") });
  await page.getByTestId("ai-send").click();
  const imported = page.getByTestId("ai-action").last();
  await expect(imported).toHaveAttribute("data-tool", "import_menu_draft");
  await expect(imported).toContainText("Nothing was published");
  await imported.click();
  await expect(page).toHaveURL(/\/shop\/menu/);
  await expect(page.getByTestId("imported-draft")).toBeVisible();
  const noodles = page.getByTestId("imported-draft-row").filter({ has: page.locator('input[value="House special noodles"]') });
  const wings = page.getByTestId("imported-draft-row").filter({ has: page.locator('input[value="Salt and pepper chicken wings"]') });
  // The unsure line is marked, and a price that was not printed stays blank.
  await expect(noodles).toHaveAttribute("data-missing-price", "true");
  await expect(noodles).toHaveAttribute("data-low", "true");
  await expect(noodles).toContainText("Check this");
  await expect(wings).toHaveAttribute("data-missing-price", "false");
  await expect(wings).toHaveAttribute("data-low", "false");
  await shot(page, "ai-import-review-desktop");
  await page.getByTestId("imported-draft-publish").click();
  await expect(noodles.getByRole("alert")).toHaveText("House special noodles still needs a price.");
  await expect(page.getByTestId("imported-draft-row")).toHaveCount(2);
  await noodles.getByTestId("imported-draft-price").fill("6.50");
  await expect(noodles).toHaveAttribute("data-missing-price", "false");
  await page.getByTestId("imported-draft-publish").click();
  await expect(page.getByTestId("imported-draft-note")).toContainText("Published");
  await expect(page.getByTestId("imported-draft")).toHaveCount(0);

  // Another import, discarded this time: nothing reaches the menu. Discard asks first, and Keep it changes nothing.
  await page.getByTestId("ai-open").click();
  await page.getByTestId("ai-attach-input").setInputFiles({ name: "menu.txt", mimeType: "text/plain", buffer: Buffer.from("12 Wings 7.80") });
  await page.getByTestId("ai-send").click();
  await expect(page.getByTestId("ai-action").last()).toContainText("Nothing was published");
  await page.getByTestId("ai-close").click();
  await expect(page.getByTestId("imported-draft")).toBeVisible();
  await page.getByTestId("imported-draft-discard").click();
  await expect(page.getByTestId("imported-draft-discard-sure")).toContainText("Discard this draft? Your menu stays as it is.");
  await expect(page.getByTestId("imported-draft-publish")).toHaveCount(0);
  await page.getByTestId("imported-draft-discard-keep").click();
  await expect(page.getByTestId("imported-draft-publish")).toBeVisible();
  await expect(page.getByTestId("imported-draft-row")).toHaveCount(2);
  await page.getByTestId("imported-draft-discard").click();
  await page.getByTestId("imported-draft-discard-yes").click();
  await expect(page.getByTestId("imported-draft-note")).toContainText("discarded");
  await expect(page.getByTestId("imported-draft")).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/shop/orders");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await page.getByTestId("ai-open").click();
  await page.getByTestId("ai-suggest-sold-out").click();
  const held = page.getByTestId("ai-change");
  await expect(held).toHaveAttribute("data-state", "waiting");
  await shot(page, "ai-chat-with-key-mobile");
  // Cancel: nothing changes, and the card says so.
  await held.getByTestId("ai-cancel").click();
  await expect(held).toHaveAttribute("data-state", "cancelled");
  await expect(held.getByTestId("ai-change-note")).toHaveText("Cancelled. Nothing changed.");
  await expect(held.getByTestId("ai-confirm")).toHaveCount(0);
});

test("no chat button without the shop's own key: saving one shows it, removing it hides it (DAN-164)", async ({ page }) => {
  test.setTimeout(90_000);
  await openShop(page, { plan: "PRO", preset: "empty", chat: false });
  await page.goto("/shop/settings/ai");
  await expect(page.getByTestId("ai-key-form")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("ai-open")).toHaveCount(0);
  await page.getByTestId("ai-provider").selectOption("openai");
  await page.getByTestId("ai-key").fill("sk-test-key-0000wxyz");
  await page.getByTestId("ai-model").fill("model-from-your-provider");
  await page.getByTestId("ai-save").click();
  await expect(page.getByTestId("ai-key-last4")).toHaveText("Key ending wxyz");
  // Saved: the button is there at once, with no reload, and the chat is ready.
  await expect(page.getByTestId("ai-open")).toBeVisible();
  await page.getByTestId("ai-open").click();
  await expect(page.getByTestId("ai-transcript")).toBeVisible();
  await expect(page.getByTestId("ai-nokey")).toHaveCount(0);
  await page.getByTestId("ai-close").click();
  // Removed: the button goes at once.
  await page.getByTestId("ai-remove").click();
  await expect(page.getByTestId("ai-key-last4")).toHaveCount(0);
  await expect(page.getByTestId("ai-open")).toHaveCount(0);
  // And stays away on another page.
  await page.goto("/shop/orders");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("ai-open")).toHaveCount(0);
});

test("no chat button on Dan Basic, even with a key saved (DAN-164)", async ({ page }) => {
  test.setTimeout(90_000);
  await openShop(page, { plan: "BASIC", preset: "saved", chat: false });
  // The plan is known once Settings, AI assistant offers Pro.
  await page.goto("/shop/settings/ai");
  await expect(page.getByTestId("ai-pro")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("ai-open")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("ai-open")).toHaveCount(0);
});

test("settings: the model is the owner's to type, and Google warns about its free tier", async ({ page }) => {
  test.setTimeout(90_000);
  // No key yet, so no chat button (DAN-164).
  await openShop(page, { plan: "PRO", preset: "empty", chat: false });
  await page.goto("/shop/settings/ai");
  await expect(page.getByTestId("ai-key-form")).toBeVisible();
  // Dan names no model: the field starts empty, and saving without one is refused.
  await expect(page.getByTestId("ai-model")).toHaveValue("");
  await page.getByTestId("ai-provider").selectOption("openai");
  await expect(page.getByTestId("ai-google-warning")).toHaveCount(0);
  await page.getByTestId("ai-key").fill("test-key-for-the-stand-in-0000wxyz");
  await page.getByTestId("ai-save").click();
  await expect(page.getByTestId("ai-note")).toContainText("model");
  await expect(page.getByTestId("ai-key-last4")).toHaveCount(0);
  await page.getByTestId("ai-provider").selectOption("google");
  await expect(page.getByTestId("ai-google-warning")).toContainText("Google may use what you send to improve its products");
  await expect(page.getByTestId("ai-google-warning")).toContainText("billing turned on");
  await page.setViewportSize({ width: 1280, height: 1200 });
  await shot(page, "ai-settings-google-desktop");
  await page.getByTestId("ai-model").fill("model-from-your-provider");
  await page.getByTestId("ai-save").click();
  await expect(page.getByTestId("ai-key-last4")).toHaveText("Key ending wxyz");
  await expect(page.getByTestId("ai-model")).toHaveValue("model-from-your-provider");
});

test("settings shows the saved key and the MCP address", async ({ page }) => {
  test.setTimeout(90_000);
  await openShop(page, { plan: "PRO", preset: "saved" });
  await page.goto("/shop/settings/ai");
  await expect(page.getByTestId("ai-key-last4")).toHaveText("Key ending 9f3a");
  await expect(page.getByTestId("ai-mcp-url")).toHaveText("http://localhost:3000/mcp/shop");
  await expect(page.getByTestId("ai-mcp-connection")).toContainText("Claude");
  await expect(page.getByTestId("ai-settings")).toContainText("billed by your AI provider");
  await expect(page.getByTestId("ai-settings")).not.toContainText("per month");
  await page.getByTestId("ai-mcp-revoke").click();
  await expect(page.getByTestId("ai-mcp-none")).toBeVisible();
  await page.goto("/shop/settings/ai");
  await expect(page.getByTestId("ai-key-last4")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 1400 });
  await shot(page, "ai-settings-desktop");
  await page.setViewportSize({ width: 390, height: 1600 });
  await shot(page, "ai-settings-mobile");
});
