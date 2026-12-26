import { expect, test, type Page } from "@playwright/test";
import { VERCEL, cloudCommand, cloudGraphql, cloudShopOn, cloudShopSkip, dns, makeCloudShop, ownerShop, signInOwner, tableService } from "./cloud-shop";
import { openSettings } from "./settings";

/**
 * Dan's plans (RK, 2 Dec 2026, DAN-109). A Pro feature not built yet shows
 * where it will live: locked on Dan Basic, "Coming soon" either way. The two
 * that belong to Sales are not shown: that page has only what is built (DAN-224).
 * The shop's own address is built (DAN-121): locked in Settings, Domain on
 * Basic, switched on there on Pro. So are promo codes (DAN-67), on the Menu
 * page, and table bookings (DAN-157), on the Bookings page. Dan moves a shop to Dan Pro, and the
 * locks go. Bookings and Loyalty carry a Pro tag in the menu on every plan, and Bookings is there
 * only with table service on (RK, 17 Dec 2026, DAN-162). On shops of their own in a local Dan
 * cloud (e2e/cloud-shop.ts).
 */
test.skip(!cloudShopOn, cloudShopSkip);

const card = (page: Page, feature: string) => page.locator(`[data-testid="pro-feature"][data-feature="${feature}"]`).filter({ visible: true });

/** Each Pro feature on its page, in the state given. */
async function everyFeature(page: Page, state: "locked" | "soon") {
  const menu = page.getByRole("navigation", { name: "Dan" }).first();
  // The menu: Bookings and Loyalty, each tagged Pro on every plan, with a lock only while the plan does not include them (DAN-162).
  for (const name of ["Bookings", "Loyalty"]) {
    const item = menu.getByRole("link", { name: new RegExp(`^${name}`) });
    await expect(item).toBeVisible();
    await expect(item.getByTestId("nav-pro")).toHaveText("ProDan Pro");
    await expect(item.locator("[data-locked]")).toHaveCount(state === "locked" ? 1 : 0);
  }
  await expect(menu.getByTestId("nav-pro")).toHaveCount(2);
  await menu.getByRole("link", { name: /^Bookings/ }).click();
  // Table bookings are built (DAN-157): locked on Basic, saying so without "Coming soon"; the Bookings page itself on Pro.
  if (state === "locked") {
    await expect(card(page, "BOOKINGS")).toHaveAttribute("data-state", "locked");
    await expect(card(page, "BOOKINGS")).toContainText("Table bookings, beside your orders.");
    await expect(card(page, "BOOKINGS").getByTestId("pro-coming-soon")).toHaveText("Dan Pro");
    await card(page, "BOOKINGS").getByRole("button").click();
    await expect(card(page, "BOOKINGS").getByTestId("pro-note")).toHaveText("Part of Dan Pro. Email hello@dan.partners to move your shop to Pro.");
  } else {
    await expect(page.getByTestId("bookings-page").filter({ visible: true })).toBeVisible();
    await expect(card(page, "BOOKINGS")).toHaveCount(0);
  }
  await menu.getByRole("link", { name: /^Loyalty/ }).click();
  await expect(card(page, "LOYALTY")).toHaveAttribute("data-state", state);
  // Under its title, on every plan (DAN-162).
  await expect(page.getByTestId("pro-page-lede").filter({ visible: true })).toHaveText("Part of Dan Pro. Coming soon.");
  // Sales shows what is built, and nothing of what is not (DAN-224).
  await menu.getByRole("link", { name: /^Sales/ }).click();
  await expect(page.getByTestId("sales-figures").filter({ visible: true })).toBeVisible();
  await expect(card(page, "SALES_ANALYTICS")).toHaveCount(0);
  await expect(card(page, "REPORTS")).toHaveCount(0);
  await menu.getByRole("link", { name: /^Menu/ }).click();
  // Promo codes are built (DAN-67): their own section on the Menu page, locked on Basic, open on Pro.
  const promo = page.getByTestId("promo-codes");
  await expect(promo).toHaveAttribute("data-state", state === "locked" ? "locked" : "open");
  await expect(promo.getByTestId("promo-codes-locked")).toHaveCount(state === "locked" ? 1 : 0);
  // Open, the card has Edit, which brings out Add a code (DAN-177).
  await expect(promo.getByTestId("promo-edit")).toHaveCount(state === "locked" ? 0 : 1);
  await expect(promo.getByTestId("promo-add")).toHaveCount(0);
  await openSettings(page, "shop");
  await expect(card(page, "ORDERING_PAGE_CONTENT")).toHaveAttribute("data-state", state);
  await openSettings(page, "ordering");
  await expect(card(page, "SCHEDULED_ORDERS")).toHaveAttribute("data-state", state);
  await openSettings(page, "account");
  await expect(card(page, "FEE_DISCOUNT")).toHaveAttribute("data-state", state);
  // Every one says Coming soon, whatever the plan.
  await expect(card(page, "FEE_DISCOUNT").getByTestId("pro-coming-soon")).toHaveText("Coming soon");
}

test("on Dan Basic, every Pro feature is locked where it will live, and its own address is locked in Settings, Domain", async ({ page, request }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  // A new shop is on Dan Basic, with table service off: no Bookings in the menu or in Settings (DAN-162).
  const shop = await ownerShop(page, "basic");
  const menu = page.getByRole("navigation", { name: "Dan" }).first();
  await expect(menu.getByRole("link", { name: /^Loyalty/ })).toBeVisible();
  await expect(menu.getByRole("link", { name: /^Bookings/ })).toHaveCount(0);
  await menu.getByRole("link", { name: /^Settings/ }).click();
  await expect(page.getByTestId("settings-index").filter({ visible: true })).toBeVisible();
  await expect(page.locator('[data-testid="settings-section"][data-section="bookings"]')).toHaveCount(0);
  // Opened from an old link, the Bookings page says to switch table service on, as Floor plan does.
  await page.goto("/shop/bookings");
  await expect(page.getByTestId("bookings-need-tables").filter({ visible: true })).toContainText("Table bookings are for table service, which this kind of shop does not use.");
  await expect(card(page, "BOOKINGS")).toHaveCount(0);
  // With table service on, Bookings is back, in the menu and in Settings.
  await tableService(request, shop);
  await page.reload();
  await openSettings(page, "bookings");
  await everyFeature(page, "locked");
  await expect(page.getByTestId("plan-name").filter({ visible: true })).toHaveText("Dan Basic");
  // A tap says why it is locked.
  await card(page, "FEE_DISCOUNT").getByRole("button").click();
  await expect(card(page, "FEE_DISCOUNT").getByTestId("pro-note")).toHaveText("Part of Dan Pro. Coming soon.");
  // The shop's own address is part of Dan Pro (DAN-121): only the address that always works, and nothing to save.
  await openSettings(page, "domain");
  const domain = page.getByTestId("domain-settings").filter({ visible: true });
  await expect(domain).toHaveAttribute("data-unlocked", "false");
  await expect(domain.getByTestId("domain-path")).toContainText("/");
  await expect(domain.getByTestId("domain-pro")).toHaveAttribute("data-state", "locked");
  await expect(domain.getByTestId("domain-pro-note")).toHaveText("Part of Dan Pro. Email hello@dan.partners to move your shop to Pro.");
  await expect(domain.getByTestId("domain-pro-kept")).toHaveCount(0);
  await expect(domain.getByTestId("domain-subdomain")).toHaveCount(0);
  await expect(domain.getByTestId("domain-save")).toHaveCount(0);
});

test("Dan moves a shop to Dan Pro: its features unlock, its own address can be switched on, and back to Basic locks them again", async ({ page, request }) => {
  test.skip(!process.env.DAN_E2E_DNS, "A shop's own address also needs DAN_E2E_DNS (README).");
  test.setTimeout(240_000);
  const shop = await makeCloudShop(request, "plans", { acceptDeal: false });
  // Table service on, so Bookings is in the menu (DAN-162).
  await tableService(request, shop);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);
  await openSettings(page, "account");
  await expect(page.getByTestId("plan-name").filter({ visible: true })).toHaveText("Dan Basic");

  // Dan's command: a running cloud applies it within a minute.
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("plan-name").filter({ visible: true })).toHaveText("Dan Pro", { timeout: 3000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  await everyFeature(page, "soon");
  await card(page, "FEE_DISCOUNT").getByRole("button").click();
  await expect(card(page, "FEE_DISCOUNT").getByTestId("pro-note")).toHaveText("Included in your plan. Coming soon.");

  // On Pro, the owner switches on the shop's own address and makes it the main one (DAN-121). The cloud looks it up and opens it first (DAN-258): it leads to the ordering site.
  await dns(request, `${shop.address}.dan.partners`, "CNAME", `${VERCEL}.`);
  await openSettings(page, "domain");
  const domain = page.getByTestId("domain-settings").filter({ visible: true });
  await expect(domain).toHaveAttribute("data-unlocked", "true");
  // The switch is hidden until such addresses open for every shop (DAN-258). A shop that has the address on, as one from before, sees it.
  await expect(domain.getByTestId("domain-subdomain")).toHaveCount(0);
  await cloudGraphql(request, `mutation { setAddresses(subdomain: true, main: "order") { subdomain } }`, {}, shop.token);
  await page.reload();
  await expect(domain.getByTestId("domain-subdomain")).toBeVisible();
  await domain.getByTestId("domain-main-subdomain").check();
  await domain.getByTestId("domain-save").click();
  await expect(domain.getByTestId("domain-saved")).toContainText(`${shop.address}.`);

  await openSettings(page, "account");
  cloudCommand(["shop", "plan", shop.address, "basic"]);
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("plan-name").filter({ visible: true })).toHaveText("Dan Basic", { timeout: 3000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  // Back on Basic, it is locked again; what the owner set is kept for Pro.
  await openSettings(page, "domain");
  await expect(domain).toHaveAttribute("data-unlocked", "false");
  await expect(domain.getByTestId("domain-pro-kept")).toHaveText("Your own address settings are kept. They come back when your shop is on Dan Pro.");
  await expect(domain.getByTestId("domain-save")).toHaveCount(0);
});
