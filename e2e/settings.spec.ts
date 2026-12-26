import { expect, test, type Page } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, counterOrder, customerSite, fakeSquare, fakeStripe, makeCloudShop, nothingHeld, openAsOwner, signInOwner } from "./cloud-shop";
import { openSettings } from "./settings";

/**
 * Settings (DAN-33): every setting in one place, a page per section. As the
 * owner (the only person who signs in) of a shop of the test's own in a local
 * Dan cloud (e2e/cloud-shop.ts): the eight sections (Activity its own since
 * DAN-94), each page, Integrations, Account (DAN-161), and the old pages
 * forwarding. A demo shop's visitor's Settings are in e2e/visitor.spec.ts.
 */
test.skip(!cloudShopOn, cloudShopSkip);

/** A new shop's owner, signed in; with one order taken at the counter, in Preparing, when asked. */
async function openShop(page: Page, label: string, { width = 1280, order = false }: { width?: number; order?: boolean } = {}) {
  test.setTimeout(120_000);
  await page.setViewportSize({ width, height: 900 });
  const shop = await makeCloudShop(page.request, label);
  if (order) await counterOrder(page.request, shop, { name: "Mr Lee" });
  await openAsOwner(page, shop);
  return shop;
}

/** A small logo, drawn in the browser: a red square with a white ring. */
async function aLogo(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 200;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#b83a2e";
    context.fillRect(0, 0, 200, 200);
    context.strokeStyle = "#ffffff";
    context.lineWidth = 16;
    context.beginPath();
    context.arc(100, 100, 60, 0, Math.PI * 2);
    context.stroke();
    return canvas.toDataURL("image/png");
  });
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

test("the owner finds every setting under Settings, a page per section", async ({ page }) => {
  // A short label: the shop's ordering address is then as long as a real one's (order.dan.partners/golden-dragon).
  const shop = await openShop(page, "set");
  // One Settings link in place of Ordering & payments, Order board, Payments and Tools; no Theme button beside the menu.
  const nav = page.getByRole("navigation", { name: "Dan" }).first();
  for (const gone of [/^Ordering & payments/, /^Order board/, /^Payments/, /^Tools/]) await expect(nav.getByRole("link", { name: gone })).toHaveCount(0);
  await expect(page.getByTestId("theme-button")).toHaveCount(0);
  await nav.getByRole("link", { name: /^Settings/ }).click();
  const index = page.getByTestId("settings-index").filter({ visible: true });
  await expect(index.getByTestId("settings-section")).toHaveText([
    /^Shop 店舖Name, address, colour, logo and allergens/,
    /^Domain 網址/,
    /^Ordering 點餐/,
    /^QR codes 二維碼/,
    // No Table bookings: this shop has no table service (DAN-162).
    /^Printers 打印機/,
    /^Kitchen screens 廚房螢幕/,
    /^Activity 活動記錄Everything done in the shop/,
    /^Integrations 整合服務/,
    /^AI assistant AI 助手/,
    /^Account 帳戶Your account, your password, your Dan Plan, and signing out/,
  ]);
  // The language is the first row of Settings, and nowhere in the menu (RK, 17 Dec 2026, DAN-161).
  await expect(nav.getByTestId("language-toggle")).toHaveCount(0);
  const language = page.getByTestId("settings-language").filter({ visible: true });
  // The selector is only as wide as its two choices, at the right of its row (RK, 20 Dec 2026, DAN-174: its track ran on past them).
  const track = (await language.getByTestId("language-toggle").boundingBox())!;
  const choices = await Promise.all((await language.getByRole("button").all()).map(async (choice) => (await choice.boundingBox())!));
  expect(choices).toHaveLength(2);
  expect(track.width - choices[0].width - choices[1].width).toBeLessThanOrEqual(6);
  const row = (await language.boundingBox())!;
  // The row is in the first card of Settings: its edge is the card's own 20px (DAN-191).
  expect(row.x + row.width - (track.x + track.width)).toBeLessThanOrEqual(20);
  await language.getByRole("button", { name: "繁體中文" }).click();
  await expect(page.getByRole("heading", { name: /^設定/ }).filter({ visible: true })).toBeVisible();
  await language.getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("heading", { name: /^Settings/ }).filter({ visible: true })).toBeVisible();
  // No Order columns: every shop has the same board (DAN-118). The menu says where you are, inside a section too.
  await openSettings(page, "ordering");
  await expect(nav.getByRole("link", { name: /^Settings/ })).toHaveAttribute("aria-current", "page");
  // No views, sounds or stations (DAN-93).
  await expect(page.getByTestId("views-section")).toHaveCount(0);
  await expect(page.getByTestId("sounds-section")).toHaveCount(0);
  await expect(page.getByTestId("stations-section")).toHaveCount(0);
  await page.getByTestId("settings-back").filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/shop\/settings$/);

  // Shop: the details. No theme: the dashboard is always in Dan's look (DAN-92).
  await openSettings(page, "shop");
  await expect(page.getByTestId("shop-details")).toBeVisible();
  await expect(page.getByTestId("theme-button")).toHaveCount(0);
  // No Words editor: every shop says Menu, Item and Items (DAN-93). What customers are asked to confirm is in Constraints.
  await expect(page.getByTestId("words-section")).toHaveCount(0);
  await expect(page.getByTestId("constraints-section").filter({ visible: true })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dan");
  // The shop's colour and logo, for its ordering site only (DAN-92).
  const brand = page.getByTestId("brand-section").filter({ visible: true });
  await expect(brand.getByTestId("brand-colour-hex")).toHaveText("#b83a2e");
  await brand.getByTestId("brand-colour").fill("#1f6f4a");
  await brand.getByTestId("brand-colour-save").click();
  await expect(brand.getByTestId("brand-colour-status")).toHaveText("Saved. Your ordering site shows it now.");
  // The dashboard itself stays in Dan's look.
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dan");
  await nothingHeld(page);
  await page.reload();
  await expect(page.getByTestId("brand-section").filter({ visible: true }).getByTestId("brand-colour-hex")).toHaveText("#1f6f4a");
  // The logo is kept by the Dan cloud, and shown back from there.
  await expect(page.getByTestId("brand-section").filter({ visible: true })).toContainText("No logo yet.");
  await page.getByTestId("brand-logo-file").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: await aLogo(page) });
  await expect(page.getByTestId("brand-logo-status").filter({ visible: true })).toHaveText("Saved.", { timeout: 15_000 });
  await expect(page.getByTestId("brand-logo").filter({ visible: true })).toBeVisible();
  await page.getByTestId("brand-section").filter({ visible: true }).getByTestId("brand-colour-reset").click();
  await expect(page.getByTestId("brand-section").filter({ visible: true }).getByTestId("brand-colour-hex")).toHaveText("#b83a2e");

  await nothingHeld(page);
  // QR codes: no printers any more (DAN-93).
  await openSettings(page, "tables");
  await expect(page.getByRole("heading", { name: "QR codes", exact: true })).toBeVisible();
  await expect(page.getByTestId("printers")).toHaveCount(0);

  // Ordering: the kind of shop, a shop from before counted by what it offers (DAN-143), the ways that kind uses, and no Uber (parked, DAN-89).
  await openSettings(page, "ordering");
  await expect(page.getByTestId("shop-type").filter({ visible: true })).toHaveAttribute("data-type", "takeaway");
  await expect(page.getByTestId("switch-collection").filter({ visible: true })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("switch-table")).toHaveCount(0);
  await expect(page.getByTestId("switch-delivery").filter({ visible: true })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByTestId("connect-uberDirect")).toHaveCount(0);

  // Integrations: Stripe, connected through the stand-in (e2e/cloud-shop.ts).
  await openSettings(page, "integrations");
  const rows = page.getByTestId("integration").filter({ visible: true });
  // Stripe, and Square on a cloud that has it (DAN-98). Uber Direct is parked (DAN-89).
  await expect(rows).toHaveCount(fakeSquare ? 2 : 1);
  await expect(rows.nth(0)).toHaveAttribute("data-integration", "stripe");
  await expect(rows.nth(0)).toHaveAttribute("data-state", "connected", { timeout: 15_000 });

  // Account (DAN-161): the password, Dan Plan (Dan charges nothing else) and Sign out, which the menu no longer has.
  await openSettings(page, "account");
  const account = page.getByTestId("account").filter({ visible: true });
  // The four sections' own titles: Dan Plan's deal and terms headings arrive later from the cloud.
  await expect(account.locator("h2")).toHaveText([/^Your account 你的帳戶/, /^Password 密碼/, /^Dan Plan Dan 計劃/, /^Sign out 登出/]);
  // Your account, first (RK, 20 Dec 2026, DAN-176): the email from the cloud, who is signed in, the shop and its ordering address.
  const info = account.getByTestId("account-info");
  await expect(info.getByTestId("account-email")).toHaveText(shop.email.toLowerCase());
  await expect(info.locator("dt")).toHaveText(["Email", "Signed in as", "Shop", "Ordering site"]);
  await expect(info.getByTestId("account-who")).toHaveText(`${shop.ownerName}Owner`);
  await expect(info.getByTestId("account-shop")).toContainText(shop.name);
  await expect(info.getByTestId("account-site")).toHaveText(`${customerSite.replace(/^https?:\/\//, "")}/${shop.address}`);
  await expect(info.getByTestId("account-site")).toHaveAttribute("href", `${customerSite}/${shop.address}`);
  await expect(account.getByTestId("deal")).toBeVisible();
  await expect(account.getByTestId("nothing-else")).toHaveText("Dan charges nothing else today.");
  await expect(account.getByTestId("sign-out")).toHaveText("Sign out");
  // The page is four cards, one under another and apart (RK, 21 Dec 2026, DAN-185: it was one long run of words).
  const cards = account.locator(":scope > section");
  await expect(cards).toHaveCount(4);
  const edges = await cards.evaluateAll((sections) =>
    sections.map((section) => ({ top: section.getBoundingClientRect().top, bottom: section.getBoundingClientRect().bottom, fill: getComputedStyle(section).backgroundColor, shadow: getComputedStyle(section).boxShadow })),
  );
  // Each lifted off the page by its own fill and a soft shadow, with no line round it (DAN-191).
  const canvas = await page.locator("body").evaluate((element) => getComputedStyle(element).backgroundColor);
  for (const [at, card] of edges.entries()) {
    expect(card.fill).not.toBe(canvas);
    expect(card.fill).not.toBe("rgba(0, 0, 0, 0)");
    expect(card.shadow).not.toBe("none");
    if (at > 0) expect(card.top - edges[at - 1].bottom).toBeGreaterThanOrEqual(12);
  }
  // Each fact is beside its name where the card has the room, and under it with less, as on a tablet held upright with the
  // words enlarged (DAN-190: the address in three pieces beside an empty column). Measured with a real shop's address:
  // a made-up one is as long, and wider or narrower by the letters it happened to get.
  const beside = () =>
    info.evaluate((card) => {
      const name = card.querySelector("dt:last-of-type")!.getBoundingClientRect();
      const site = card.querySelector('[data-testid="account-site"]')!;
      site.firstChild!.textContent = "order.dan.partners/golden-dragon";
      const words = document.createRange();
      words.selectNodeContents(site.firstChild!);
      return { beside: site.getBoundingClientRect().left > name.right - 1, lines: words.getClientRects().length };
    });
  const roomy = page.viewportSize()!;
  expect(await beside()).toEqual({ beside: true, lines: 1 });
  await page.setViewportSize({ width: 768, height: 1024 });
  const larger = page.getByTestId("corner-tools").getByTestId("reading-larger");
  await larger.click();
  await larger.click();
  // Measured once the page has settled: the words grow over a moment.
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"));
  expect(await beside()).toEqual({ beside: false, lines: 1 });
  const smaller = page.getByTestId("corner-tools").getByTestId("reading-smaller");
  await smaller.click();
  await smaller.click();
  await page.setViewportSize(roomy);

  // The password's three fields stay shut until they are asked for, and Cancel shuts them again.
  const password = account.getByTestId("account-password");
  await expect(password.getByTestId("account-password-form")).toHaveCount(0);
  await expect(password.locator("input")).toHaveCount(0);
  await password.getByTestId("account-password-open").click();
  await expect(password.getByTestId("account-password-open")).toHaveCount(0);
  await expect(password.getByTestId("account-password-form").locator("input")).toHaveCount(3);
  await expect(password.getByLabel("Current password")).toBeFocused();
  await password.getByLabel("Current password").fill("typed, then left");
  await password.getByRole("button", { name: "Cancel" }).click();
  await expect(password.getByTestId("account-password-form")).toHaveCount(0);
  await password.getByTestId("account-password-open").click();
  await expect(password.getByLabel("Current password")).toHaveValue("");
  await password.getByRole("button", { name: "Cancel" }).click();
  // Dan Plan says the plan first, then the deal on card payments and Dan's terms.
  const plan = account.getByTestId("account-plan");
  const topOf = async (id: string) => (await plan.getByTestId(id).boundingBox())!.y;
  await expect(plan.getByTestId("plan-name")).toHaveText("Dan Basic");
  await expect(plan.getByTestId("dan-terms")).toBeVisible();
  expect(await topOf("plan-name")).toBeLessThan(await topOf("deal"));
  expect(await topOf("deal")).toBeLessThan(await topOf("dan-terms"));
  expect(await topOf("dan-terms")).toBeLessThan(await topOf("nothing-else"));
  // Inside the card its parts have smaller headings than the card's own.
  await expect(plan.locator("h3")).toHaveText(["Dan's deal with your shop", "Dan's terms for shops"]);
  await expect(nav.getByTestId("sign-out")).toHaveCount(0);
  // The old address forwards here.
  await page.goto("/shop/settings/subscription");
  await expect(page).toHaveURL(/\/shop\/settings\/account$/);
});

test("Activity is a page of its own: what was done, by the owner or by online customers (DAN-94)", async ({ page }) => {
  await openShop(page, "activity", { order: true });
  // The owner moves an order on: that is in the log.
  const ticket = page.locator("section[data-column='preparing'] article").first();
  const number = (await ticket.getByTestId("docket-number").textContent())!.replace(/\D/g, "");
  await ticket.getByRole("button", { name: "Ready", exact: true }).click();

  await openSettings(page, "activity");
  await expect(page).toHaveURL(/\/shop\/settings\/activity$/);
  const activity = page.getByTestId("activity").filter({ visible: true });
  // Who: everyone, the owner, or online customers. There are no staff to choose.
  await expect(activity.getByTestId("activity-by").locator("option")).toHaveText(["Everyone", "Owner", "Online customer"]);
  const moved = activity.locator('[data-testid="activity-entry"][data-action="order_moved"]').first();
  await expect(moved).toContainText(`#${number}`);
  await expect(moved.getByTestId("activity-who")).toHaveText("Mei Chan");
  await activity.getByTestId("activity-by").selectOption({ label: "Owner" });
  await expect(activity.locator('[data-testid="activity-entry"][data-action="order_moved"]').first()).toContainText(`#${number}`);
  await activity.getByTestId("activity-by").selectOption({ label: "Online customer" });
  await expect(activity.getByTestId("activity-empty")).toHaveText("Nothing yet.");

  // The old addresses of Settings, Staff and its activity log come here.
  for (const from of ["/shop/settings/staff", "/shop/settings/staff/activity"]) {
    await page.goto(from);
    await expect(page).toHaveURL(/\/shop\/settings\/activity$/);
    await expect(page.getByTestId("activity").filter({ visible: true })).toBeVisible();
  }
});

test("the old pages forward to their place in Settings, the address's details with them", async ({ page }) => {
  await openShop(page, "forwards");
  for (const [from, to] of [
    ["/shop/ordering", "/shop/settings/ordering"],
    ["/shop/tools", "/shop/settings/tables"],
    ["/shop/settings/integrations/uber", "/shop/settings/integrations"],
    ["/shop/payments?from=stripe", "/shop/settings/integrations/stripe?from=stripe"],
  ]) {
    await page.goto(from);
    await expect(page).toHaveURL(new RegExp(`${to.replace("?", "\\?")}$`));
    await expect(page.getByTestId("settings-page").filter({ visible: true })).toBeVisible();
  }
  // The board's old page and Order columns go to the Orders board itself: one board for every shop (DAN-118).
  for (const from of ["/shop/board", "/shop/settings/flow"]) {
    await page.goto(from);
    await expect(page).toHaveURL(/\/shop\/orders$/);
  }
});

test("the Ticket page opens its order's own page; the pass and the views go to the Orders board (DAN-93)", async ({ page }) => {
  await openShop(page, "ticket", { order: true });
  const id = (await page.locator("article[data-order-id]").first().getAttribute("data-order-id"))!;
  // The query string goes with the forward.
  await page.goto(`/shop/ticket?order=${id}`);
  await expect(page).toHaveURL(new RegExp(`/shop/orders/${id}\\?order=${id}$`));
  await expect(page.getByTestId("order-screen")).toHaveAttribute("data-order", id);
  for (const from of ["/shop/ticket", "/shop/pass", "/shop/view/packing"]) {
    await page.goto(from);
    await expect(page).toHaveURL(/\/shop\/orders$/);
    await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  }
  // The kitchen's address is the kitchen screen by station again (DAN-133): with no stations, it says where to set them up.
  await page.goto("/shop/kitchen");
  await expect(page).toHaveURL(/\/shop\/kitchen$/);
  await expect(page.getByTestId("kitchen-no-stations")).toContainText("No kitchen stations yet.");
});

test("on a phone, Settings is in the menu behind the round button", async ({ page }) => {
  await openShop(page, "phonesettings", { width: 390 });
  await page.getByTestId("phone-menu-button").click();
  await page.getByTestId("phone-menu").getByRole("link", { name: /^Settings/ }).click();
  await expect(page.getByTestId("settings-section").filter({ visible: true })).toHaveCount(10);
});

test("Integrations says when Stripe holds the shop's payouts, and points the owner to Stripe", async ({ page, request }) => {
  // Its Stripe account connected through the stand-in and Dan's deal accepted (e2e/cloud-shop.ts); signed in with the form.
  const shop = await makeCloudShop(request, "payouts");
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);

  try {
    await openSettings(page, "integrations");
    const stripe = page.locator('[data-integration="stripe"]').filter({ visible: true });
    await expect(stripe).toHaveAttribute("data-state", "connected", { timeout: 15_000 });
    await stripe.click();
    await expect(page.getByTestId("stripe-cards")).toHaveText("On");
    await expect(page.getByTestId("stripe-payouts")).toHaveText("On");
    await expect(page.getByTestId("stripe-integration")).toContainText("Dan never holds the money.");

    // Stripe holds the payouts: the owner is told, on the list and on the page. Card payments carry on.
    await fetch(`${fakeStripe}/__payouts/hold?account=${shop.account}`, { method: "POST" });
    await page.reload();
    await expect(page.getByTestId("stripe-payouts")).toHaveText(/^On hold: Stripe needs something from you/, { timeout: 15_000 });
    await expect(page.getByTestId("stripe-cards")).toHaveText("On");
    await expect(page.getByTestId("stripe-dashboard")).toHaveAttribute("target", "_blank");
    await page.goto("/shop/settings/integrations");
    await expect(page.locator('[data-integration="stripe"]').filter({ visible: true })).toHaveAttribute("data-state", "attention", { timeout: 15_000 });
  } finally {
    await fetch(`${fakeStripe}/__payouts/ok?account=${shop.account}`, { method: "POST" });
  }
});
