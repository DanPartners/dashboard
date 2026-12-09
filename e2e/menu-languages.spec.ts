import { expect, test, type Browser, type Page } from "@playwright/test";
import { cloudCommand, cloudShopOn, cloudShopSkip, makeCloudShop, orderingSite, signInOwner } from "./cloud-shop";

/*
 * Menu languages (RK, 9 Dec 2026, DAN-137), across the dashboard, the shop's
 * local Dan cloud with the stand-in DeepL (e2e/stand-ins/fake-deepl.mjs) and
 * the ordering site. On Dan Basic the tool is locked. On Dan Pro the owner
 * switches Japanese on, has the names translated as drafts, changes one, and
 * publishes; a guest's phone then offers 日本語 and shows the Japanese names
 * with the English under them, the page's own words still in English.
 * Simplified Chinese is made from the Chinese names in the cloud. Settings,
 * Activity says what was done.
 *
 * The cloud runs with DAN_DEEPL_API_KEY=fake-e2e and
 * DAN_DEEPL_API_BASE=<the stand-in>; DAN_E2E_FAKE_DEEPL names the stand-in.
 * DAN_PICTURES=<folder> also saves pictures of each step there.
 */
const fakeDeepl = process.env.DAN_E2E_FAKE_DEEPL ?? "";
test.skip(!cloudShopOn || !fakeDeepl, `${cloudShopSkip} And the stand-in DeepL (DAN_E2E_FAKE_DEEPL).`);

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

const deeplCalls = async () => ((await (await fetch(`${fakeDeepl}/__last`)).json()) as { calls: number }).calls;
const language = (page: Page, code: string) => page.locator(`[data-testid="menu-language"][data-language="${code}"]`);
const name = (page: Page, key: string) => page.locator(`[data-testid="menu-name"][data-key="${key}"]`);

/** Menu, Languages, from the Menu page. */
async function openLanguages(page: Page) {
  await page.getByRole("link", { name: /^Menu/ }).first().click();
  await expect(page.getByRole("heading", { name: "Menu", exact: true })).toBeVisible();
  await page.getByTestId("menu-languages-open").filter({ visible: true }).first().click();
  await expect(page.getByTestId("menu-languages")).toBeVisible();
}

test("the owner translates, changes and publishes Japanese names; a guest's phone reads the menu in Japanese, and Basic is locked", async ({ page, browser }) => {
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
  await expect(page.getByTestId("menu-languages-usage")).toHaveText("Translated this month: 0 of 100,000 characters.");
  await expect(page.getByTestId("menu-languages-not-set-up")).toHaveCount(0);

  // Japanese on: guests cannot choose it until a name is published.
  await language(page, "ja").getByTestId("menu-language-switch").click();
  await expect(language(page, "ja")).toHaveAttribute("data-on", "true");
  await expect(language(page, "ja").getByTestId("menu-language-state")).toHaveText("Shows once a name is published");

  // The names: three sections and six items, all missing.
  await language(page, "ja").getByTestId("menu-language-open").click();
  await expect(page.getByTestId("menu-name")).toHaveCount(9);
  await expect(page.getByTestId("menu-language-filter-missing")).toContainText("9");
  await expect(name(page, "en|Egg fried rice")).toContainText("Item 81");
  await picture(page, "2-japanese-missing");

  // Translate missing names: drafts, from the stand-in DeepL.
  const before = await deeplCalls();
  await page.getByTestId("menu-language-translate").click();
  await expect(page.getByTestId("menu-languages-note")).toHaveText("9 translated as drafts. Check them, then publish.");
  expect(await deeplCalls()).toBe(before + 1);
  await expect(name(page, "en|Egg fried rice").getByTestId("menu-name-input")).toHaveValue("卵チャーハン");
  await expect(name(page, "en|Egg fried rice").getByTestId("menu-name-status")).toHaveText("Draft");
  await expect(page.getByTestId("menu-language-publish")).toHaveText("Publish 9");

  // The owner changes one: it is marked as theirs.
  const boiled = name(page, "en|Boiled rice");
  await boiled.getByTestId("menu-name-input").fill("ライス");
  await boiled.getByTestId("menu-name-input").press("Enter");
  await expect(page.getByTestId("menu-languages-note")).toHaveText("Saved as a draft. Publish to show it to guests.");
  await expect(boiled).toContainText("Edited by you");

  // Translating again leaves it: nothing is missing, and the owner's name is kept.
  await page.getByTestId("menu-language-translate").click();
  await expect(page.getByTestId("menu-languages-note")).toHaveText("Every name already has a translation.");
  await expect(boiled.getByTestId("menu-name-input")).toHaveValue("ライス");
  await picture(page, "3-japanese-drafts");

  // Publish: guests can choose Japanese.
  await page.getByTestId("menu-language-publish").click();
  await expect(page.getByTestId("menu-languages-note")).toHaveText("Published. Guests see these names now.");
  await expect(name(page, "en|Egg fried rice").getByTestId("menu-name-status")).toHaveText("Published");
  await page.getByTestId("menu-language-back").click();
  await expect(language(page, "ja").getByTestId("menu-language-state")).toHaveText("Guests can choose it");
  await expect(language(page, "ja").getByTestId("menu-language-progress")).toHaveText("9 of 9 published");
  await expect(page.getByTestId("menu-languages-usage")).toContainText(/Translated this month: [1-9][0-9]* of 100,000 characters\./);
  await picture(page, "4-languages-pro");

  // Simplified Chinese: made from the Chinese names in the cloud, no DeepL.
  await language(page, "zh_hans").getByTestId("menu-language-switch").click();
  await expect(language(page, "zh_hans")).toHaveAttribute("data-on", "true");
  await language(page, "zh_hans").getByTestId("menu-language-open").click();
  const calls = await deeplCalls();
  await page.getByTestId("menu-language-translate").click();
  await expect(page.getByTestId("menu-languages-note")).toHaveText("9 translated as drafts. Check them, then publish.");
  expect(await deeplCalls()).toBe(calls);
  await expect(name(page, "zh|蛋炒飯").getByTestId("menu-name-input")).toHaveValue("蛋炒饭");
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
  await picture(guest, "5-guest-japanese");

  // The item's sheet too.
  await rice.getByRole("button", { name: "81 卵チャーハン", exact: true }).click();
  await expect(guest.getByRole("heading", { name: "卵チャーハン" })).toBeVisible();
  await picture(guest, "6-guest-japanese-item");
  await guest.keyboard.press("Escape");

  // Simplified Chinese: the page's words in Traditional Chinese, the names in Simplified.
  await picker.selectOption("zh_hans");
  await expect(guest.getByTestId("dish-81")).toContainText("蛋炒饭");
  await expect(guest.locator("html")).toHaveAttribute("lang", "zh-Hant");
  await picture(guest, "7-guest-simplified");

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
  await expect(log).toContainText("Japanese: 9");
  await expect(log).toContainText("Japanese Boiled rice: ライス");
  await expect(log).toContainText("Simplified Chinese, Japanese");
  await picture(page, "8-activity");

  // Back on Dan Basic: locked again, the names kept; the guest sees English and Traditional Chinese only.
  cloudCommand(["shop", "plan", shop.address, "basic"]);
  await expect(async () => {
    await page.reload();
    await openLanguages(page);
    await expect(page.getByTestId("menu-languages")).toHaveAttribute("data-state", "locked", { timeout: 3000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  await expect(language(page, "ja").getByTestId("menu-language-progress")).toHaveText("9 of 9 published");
  expect(await offeredOnLoad(guest, () => guest.reload())).toEqual([]);
  await expect(guest.getByTestId("dish-81")).toContainText("Egg fried rice");
  await expect(guest.getByTestId("language-picker")).toHaveCount(0);
});
