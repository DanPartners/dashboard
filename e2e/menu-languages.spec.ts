import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { cloud, cloudCommand, cloudGraphql, cloudShopOn, cloudShopSkip, makeCloudShop, orderingSite, signInOwner } from "./cloud-shop";

/*
 * Menu languages (RK, 9 Dec 2026, DAN-137), across the dashboard, the shop's
 * local Dan cloud and the ordering site. On Dan Basic the tool is locked. On
 * Dan Pro, Dan translates the menu's Japanese names once, at menu setup (RK,
 * 10 Dec 2026): with Dan's own Claude Code, through Dan's admin MCP, reading
 * them with shop_menu_names and saving them with draft_shop_menu_names. They
 * arrive as drafts, From Dan, with Japanese switched on. The owner changes
 * one and publishes. An item the owner adds later on the Menu page is
 * theirs to type in each language: the page says so, and Open Languages goes
 * to the missing names. A guest's phone then offers 日本語 and shows the Japanese names
 * with the English under them, the page's own words still in English.
 * Simplified Chinese is filled from the Chinese names in the cloud.
 * Settings, Activity says what was done, and by whom.
 *
 * No AI and no translation service: the test writes the translations as
 * Dan's Claude Code would. Dan's AI key is made as on the admin app: Dan
 * signs in with the admin app's stand-in for Google (admin repo,
 * e2e/stand-ins/google.mjs), named by DAN_E2E_GOOGLE, on a cloud started
 * with DAN_GOOGLE_CLIENT_ID=dan-admin-e2e.apps.googleusercontent.com,
 * DAN_ADMIN_EMAILS=admin@slashie.app and
 * DAN_GOOGLE_CERTS_URL=<the stand-in>/certs. Never the real Google.
 * DAN_PICTURES=<folder> also saves pictures of each step there.
 */
const google = process.env.DAN_E2E_GOOGLE ?? "";
test.skip(!cloudShopOn || !google, `${cloudShopSkip} And the admin app's stand-in for Google (DAN_E2E_GOOGLE), for Dan's AI key.`);

const pictures = process.env.DAN_PICTURES ?? "";

async function picture(page: Page, name: string) {
  if (!pictures) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${pictures}/${name}.png` });
}

/** A guest's phone: a browser of its own. */
async function phone(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: pictures ? 2 : 1 });
  return context.newPage();
}

/** The languages the shop offers, as the ordering site asks for them while `load` opens the page. */
async function offeredOnLoad(guest: Page, load: () => Promise<unknown>): Promise<string[]> {
  const asked = guest.waitForResponse((response) => (response.request().postData() ?? "").includes("menuLanguages"));
  await load();
  return ((await (await asked).json()) as { data: { menuLanguages: string[] } }).data.menuLanguages;
}

/** What Dan's Claude Code writes for the test menu's names. */
const JAPANESE: Record<string, string> = {
  Appetisers: "前菜",
  Beef: "牛肉",
  Rice: "ご飯",
  "Crispy aromatic duck (quarter)": "香ばしいダック（4分の1）",
  "Mini vegetable spring rolls": "ミニ野菜春巻き",
  "Prawn toast": "エビトースト",
  "Crispy chilli beef": "カリカリチリビーフ",
  "Boiled rice": "白ご飯",
  "Egg fried rice": "卵チャーハン",
};

/** Dan's AI key, made as Dan makes one on the admin app's AI keys page. */
async function dansKey(request: APIRequestContext): Promise<string> {
  const { idToken } = (await (await fetch(`${google}/token?email=admin@slashie.app&verified=true`)).json()) as { idToken: string };
  const session = await cloudGraphql<{ signInAdmin: { token: string } }>(request, "mutation($t: String!) { signInAdmin(googleIdToken: $t) { token } }", { t: idToken });
  const made = await cloudGraphql<{ makeAiKey: { key: string } }>(request, 'mutation { makeAiKey(name: "Claude Code") { key } }', {}, session.signInAdmin.token);
  return made.makeAiKey.key;
}

/** One of Dan's admin tools, called as Dan's Claude Code does: the key, no Origin. */
async function adminTool<T>(request: APIRequestContext, key: string, name: string, args: Record<string, unknown>): Promise<T> {
  const answer = await request.post(`${cloud}/mcp`, {
    headers: { "x-dan-admin-key": key, "content-type": "application/json", accept: "application/json, text/event-stream" },
    data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
  });
  const body = (await answer.json()) as { result: { isError: boolean; structuredContent: T; content: { text: string }[] } };
  expect(body.result.isError, body.result.content[0]?.text).toBe(false);
  return body.result.structuredContent;
}

const language = (page: Page, code: string) => page.locator(`[data-testid="menu-language"][data-language="${code}"]`);
const name = (page: Page, key: string) => page.locator(`[data-testid="menu-name"][data-key="${key}"]`);

/** Menu, Languages, from the Menu page. */
async function openLanguages(page: Page) {
  await page.getByRole("link", { name: /^Menu/ }).first().click();
  await expect(page.getByRole("heading", { name: "Menu", exact: true })).toBeVisible();
  await page.getByTestId("menu-languages-open").filter({ visible: true }).first().click();
  await expect(page.getByTestId("menu-languages")).toBeVisible();
}

test("Dan translates the Japanese names as drafts, the owner changes one and publishes; a guest's phone reads the menu in Japanese, and Basic is locked", async ({ page, browser }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const shop = await makeCloudShop(page.request, "langs");
  const site = orderingSite(shop);
  await signInOwner(page, shop);

  // On Dan Basic: the button has a lock, and the tool says why, with nothing to switch.
  await openLanguages(page);
  await expect(page.getByTestId("menu-languages")).toHaveAttribute("data-state", "locked");
  await expect(page.getByTestId("menu-languages-locked")).toHaveText("Menu languages are part of Dan Pro. Names you already have are kept.");
  await expect(language(page, "ja").getByTestId("menu-language-switch")).toBeDisabled();
  await picture(page, "1-languages-basic-locked");
  await page.keyboard.press("Escape");

  // A guest sees English and Traditional Chinese only.
  const guest = await phone(browser);
  const offered = await offeredOnLoad(guest, () => guest.goto(site));
  expect(offered).toEqual([]);
  await expect(guest.getByRole("button", { name: "Add: 81 Egg fried rice", exact: true })).toBeVisible();
  await expect(guest.getByTestId("language-picker")).toHaveCount(0);

  // Dan moves the shop to Dan Pro: a running cloud applies it within a minute.
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  await expect(async () => {
    await page.reload();
    await openLanguages(page);
    await expect(page.getByTestId("menu-languages")).toHaveAttribute("data-state", "open", { timeout: 3000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  // Who translates: Dan, once, when the shop sends its menu; after that the owner types new names. Nothing to set up.
  await expect(page.getByTestId("menu-languages-from-dan")).toHaveText(
    "Dan translates your menu's names once, when you send Dan your menu. They arrive here as drafts for you to check, change and publish. After that, type the names of anything you add or change on the menu here, in each language.",
  );
  await expect(language(page, "ja")).toHaveAttribute("data-on", "false");
  await page.keyboard.press("Escape");

  // Dan's Claude Code reads the shop's Japanese names, each once, and saves its translations as drafts.
  const key = await dansKey(page.request);
  const listed = await adminTool<{ names: { key: string; text: string; status: string }[] }>(page.request, key, "shop_menu_names", { shop: shop.address, language: "ja" });
  expect(listed.names).toHaveLength(9);
  expect(listed.names.every((entry) => entry.status === "missing")).toBe(true);
  const saved = await adminTool<{ saved: number; drafts: number; missing: number }>(page.request, key, "draft_shop_menu_names", {
    shop: shop.address,
    language: "ja",
    names: listed.names.map((entry) => ({ key: entry.key, name: JAPANESE[entry.text] })),
  });
  expect(saved).toMatchObject({ saved: 9, drafts: 9, missing: 0 });

  // Japanese is on now, waiting for the owner: guests cannot choose it until a name is published.
  await openLanguages(page);
  await expect(language(page, "ja")).toHaveAttribute("data-on", "true");
  await expect(language(page, "ja").getByTestId("menu-language-state")).toHaveText("Shows once a name is published");
  await expect(language(page, "ja").getByTestId("menu-language-progress")).toHaveText("0 of 9 published · 9 to publish");
  expect(await offeredOnLoad(guest, () => guest.reload())).toEqual([]);
  await picture(page, "2-languages-from-dan");

  // The names: Dan's drafts, each marked From Dan.
  await language(page, "ja").getByTestId("menu-language-open").click();
  await expect(page.getByTestId("menu-name")).toHaveCount(9);
  await expect(page.getByTestId("menu-language-from-dan")).toHaveText("Translations from Dan to check: 9. Change any you like, then publish.");
  await expect(page.getByTestId("menu-language-fill")).toHaveCount(0);
  await expect(page.getByTestId("menu-language-missing")).toHaveCount(0);
  const egg = name(page, "en|Egg fried rice");
  await expect(egg).toContainText("Item 81");
  await expect(egg.getByTestId("menu-name-input")).toHaveValue("卵チャーハン");
  await expect(egg.getByTestId("menu-name-status")).toHaveText("Draft");
  await expect(egg.getByTestId("menu-name-by-dan")).toHaveText("From Dan");
  await expect(page.getByTestId("menu-language-publish")).toHaveText("Publish 9");
  await picture(page, "3-japanese-from-dan");

  // The owner changes one: it is marked as theirs, and Dan's count goes down.
  const boiled = name(page, "en|Boiled rice");
  await boiled.getByTestId("menu-name-input").fill("ライス");
  await boiled.getByTestId("menu-name-input").press("Enter");
  await expect(page.getByTestId("menu-languages-note")).toHaveText("Saved as a draft. Publish to show it to guests.");
  await expect(boiled).toContainText("Edited by you");
  await expect(boiled.getByTestId("menu-name-by-dan")).toHaveCount(0);
  await expect(page.getByTestId("menu-language-from-dan")).toHaveText("Translations from Dan to check: 8. Change any you like, then publish.");

  // Publish: guests can choose Japanese.
  await page.getByTestId("menu-language-publish").click();
  await expect(page.getByTestId("menu-languages-note")).toHaveText("Published. Guests see these names now.");
  await expect(name(page, "en|Egg fried rice").getByTestId("menu-name-status")).toHaveText("Published");
  await expect(page.getByTestId("menu-language-from-dan")).toHaveCount(0);
  await page.getByTestId("menu-language-back").click();
  await expect(language(page, "ja").getByTestId("menu-language-state")).toHaveText("Guests can choose it");
  await expect(language(page, "ja").getByTestId("menu-language-progress")).toHaveText("9 of 9 published");
  await picture(page, "4-languages-pro");

  // Later the owner adds an item. Dan translated once, at setup: its Japanese is the owner's to type, and the Menu page says so.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Rice/ }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Add item" }).click();
  const dish = page.getByTestId("dish-form");
  await dish.locator('input[name="dish-number"]').fill("82");
  await dish.locator('input[name="dish-name"]').fill("Singapore noodles");
  await dish.locator('input[name="dish-name-zh"]').fill("星洲炒米");
  await dish.locator('input[name="dish-price"]').fill("6.50");
  await dish.getByRole("button", { name: "Add to menu" }).click();
  await expect(page.getByTestId("menu-notice")).toHaveText("Added.");
  await expect(page.getByTestId("menu-languages-missing")).toContainText("Not in Japanese yet. Type the new names in Languages, then publish.");
  await expect(page.getByTestId("menu-languages-missing-open")).toHaveText("Open Languages");
  await picture(page, "4a-menu-new-item-note");

  // Open Languages goes straight to Japanese, showing only what is missing.
  await page.getByTestId("menu-languages-missing-open").click();
  await expect(page.getByTestId("menu-languages")).toBeVisible();
  await expect(page.getByTestId("menu-language-filter-missing")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("menu-name")).toHaveCount(1);
  await expect(page.getByTestId("menu-language-missing")).toHaveText(
    "Names with no Japanese yet: 1, such as ones added or changed on the menu. Type them here, then publish.",
  );
  const noodles = name(page, "en|Singapore noodles");
  await expect(noodles.getByTestId("menu-name-status")).toHaveText("Missing");
  await picture(page, "4b-japanese-new-item");
  await noodles.getByTestId("menu-name-input").fill("シンガポールビーフン");
  await noodles.getByTestId("menu-name-input").press("Enter");
  await expect(page.getByTestId("menu-languages-note")).toHaveText("Saved as a draft. Publish to show it to guests.");
  await expect(page.getByTestId("menu-language-missing")).toHaveCount(0);
  // Nothing missing now: all ten names, the new one the owner's.
  await page.getByTestId("menu-language-filter-all").click();
  await expect(page.getByTestId("menu-name")).toHaveCount(10);
  await expect(noodles).toContainText("Edited by you");
  await page.getByTestId("menu-language-publish").click();
  await expect(page.getByTestId("menu-languages-note")).toHaveText("Published. Guests see these names now.");
  await page.getByTestId("menu-language-back").click();
  await expect(language(page, "ja").getByTestId("menu-language-progress")).toHaveText("10 of 10 published");

  // Simplified Chinese: filled from the Chinese names in the cloud.
  await language(page, "zh_hans").getByTestId("menu-language-switch").click();
  await expect(language(page, "zh_hans")).toHaveAttribute("data-on", "true");
  await language(page, "zh_hans").getByTestId("menu-language-open").click();
  await page.getByTestId("menu-language-fill").click();
  await expect(page.getByTestId("menu-languages-note")).toHaveText("10 filled as drafts. Check them, then publish.");
  await expect(name(page, "zh|蛋炒飯").getByTestId("menu-name-input")).toHaveValue("蛋炒饭");
  await picture(page, "5-simplified-filled");
  // Again: nothing left to fill.
  await page.getByTestId("menu-language-fill").click();
  await expect(page.getByTestId("menu-languages-note")).toHaveText("Every Chinese name already has Simplified Chinese.");
  await expect(name(page, "zh|蛋炒飯")).toContainText("From the Chinese name");
  await page.getByTestId("menu-language-publish").click();
  await expect(page.getByTestId("menu-languages-note")).toHaveText("Published. Guests see these names now.");

  // The guest's phone offers both, each in its own words.
  await guest.reload();
  const picker = guest.getByTestId("language-picker");
  await expect(picker).toBeVisible();
  await expect(picker.locator("option")).toHaveText(["English", "繁體中文", "简体中文", "日本語"]);
  await picker.selectOption("ja");
  // The names in Japanese, the English under them; the page's own words stay in English.
  const rice = guest.getByTestId("dish-81");
  await expect(rice).toContainText("卵チャーハン");
  await expect(rice).toContainText("Egg fried rice");
  await expect(guest.getByTestId("dish-80")).toContainText("ライス");
  await expect(guest.getByRole("heading", { name: /ご飯/ })).toBeVisible();
  await expect(guest.getByRole("button", { name: "Add: 81 卵チャーハン", exact: true })).toBeVisible();
  await expect(guest.locator("html")).toHaveAttribute("lang", "en");
  await expect(rice.locator('[lang="ja"]').first()).toHaveText("卵チャーハン");
  await picture(guest, "6-guest-japanese");

  // The item's sheet too.
  await rice.getByRole("button", { name: "81 卵チャーハン", exact: true }).click();
  await expect(guest.getByRole("heading", { name: "卵チャーハン" })).toBeVisible();
  await picture(guest, "7-guest-japanese-item");
  await guest.keyboard.press("Escape");

  // Simplified Chinese: the page's words in Traditional Chinese, the names in Simplified.
  await picker.selectOption("zh_hans");
  await expect(guest.getByTestId("dish-81")).toContainText("蛋炒饭");
  await expect(guest.locator("html")).toHaveAttribute("lang", "zh-Hant");
  await picture(guest, "8-guest-simplified");

  // The choice is kept for the shop: the next visit opens in it.
  await guest.reload();
  await expect(guest.getByTestId("language-picker")).toHaveValue("zh_hans");
  await expect(guest.getByTestId("dish-81")).toContainText("蛋炒饭");

  // Back in English: the shop's own names.
  await guest.getByTestId("language-picker").selectOption("en");
  await expect(guest.getByTestId("dish-81")).toContainText("Egg fried rice");
  await expect(guest.getByTestId("dish-81")).not.toContainText("卵チャーハン");

  // Settings, Activity says what was done, the languages named.
  await page.keyboard.press("Escape");
  await page.goto("/shop/settings/activity");
  const log = page.getByTestId("activity").filter({ visible: true });
  // Dan's save and switching Japanese on, by Dan; the owner's change and the rest, by the owner.
  const entry = (action: string) => log.locator(`[data-testid="activity-entry"][data-action="${action}"]`);
  await expect(entry("menu_names_translated").filter({ hasText: "Japanese: 9" }).getByTestId("activity-who")).toHaveText("Dan");
  await expect(entry("menu_languages").filter({ hasNotText: "Simplified" }).getByTestId("activity-who")).toHaveText("Dan");
  await expect(log).toContainText("Japanese Boiled rice: ライス");
  await expect(entry("menu_languages").filter({ hasText: "Simplified Chinese, Japanese" })).toHaveCount(1);
  // The owner's Simplified Chinese fill has its own line, never taken for a translation.
  const filled = entry("menu_names_filled");
  await expect(filled).toHaveCount(1);
  await expect(filled).toContainText("Filled Simplified Chinese names");
  await expect(filled).toContainText("10");
  await expect(filled.getByTestId("activity-who")).toHaveText(shop.ownerName);
  await expect(entry("menu_names_translated")).toHaveCount(1);
  await picture(page, "9-activity");

  // Back on Dan Basic: locked again, the names kept; the guest sees English and Traditional Chinese only.
  cloudCommand(["shop", "plan", shop.address, "basic"]);
  await expect(async () => {
    await page.reload();
    await openLanguages(page);
    await expect(page.getByTestId("menu-languages")).toHaveAttribute("data-state", "locked", { timeout: 3000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  await expect(language(page, "ja").getByTestId("menu-language-progress")).toHaveText("10 of 10 published");
  expect(await offeredOnLoad(guest, () => guest.reload())).toEqual([]);
  await expect(guest.getByTestId("dish-81")).toContainText("Egg fried rice");
  await expect(guest.getByTestId("language-picker")).toHaveCount(0);
});
