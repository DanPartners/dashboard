import { expect, test, type Page } from "@playwright/test";
import { fillBusiness, joinToSetup } from "./cloud-join";
import { changeAnswers, cloud, cloudGraphql, cloudShopOn, cloudShopSkip, customerSite, demoOn, demoSkip, nothingHeld, openAsVisitor, ownerShop, SOLE_TRADER } from "./cloud-shop";
import { unreadable } from "./words";

/**
 * Who runs the shop (DAN-312): the business that sells, which the law asks to
 * be shown to customers. The guided setup asks it after the shop's own
 * details, and Settings, Shop has it from then on. No shop opens before its
 * owner has said; one that is open is asked on Orders. On new shops in a
 * local Dan cloud.
 */

const COMPANY = { legalName: "Golden Dragon Reading Limited", number: "01234567", office: "1 Station Road, Reading, RG1 1AA", address: "12 High Street, Reading, RG1 2AB", email: "hello@dragon.example" };

/** From the setup's first step to the one that asks who runs the shop. */
async function toBusiness(page: Page) {
  await page.getByTestId("setup-type-takeaway").getByRole("radio").check();
  await page.getByTestId("setup-continue").click();
  await expect(page.getByTestId("setup-step-details")).toBeVisible();
  await page.locator('[name="setup-phone"]').fill("01632 960123");
  await page.getByTestId("setup-continue").click();
  await expect(page.getByTestId("setup-step-business")).toBeVisible();
}

/** What a customer is shown of who sells, as the ordering site asks for it. */
async function seller(page: Page, address: string) {
  const answer = await page.request.post(`${cloud}/graphql?shop=${address}`, {
    headers: { origin: customerSite },
    data: { query: "{ shop { seller { legalName companyNumber registeredIn registeredOffice businessAddress email phone vatNumber } } }" },
  });
  return ((await answer.json()) as { data: { shop: { seller: Record<string, string | null> | null } } }).data.shop.seller;
}

test.describe("a shop of its own", () => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.describe.configure({ timeout: 120_000 });

  test("the setup asks a company for what the law wants shown, and what is wrong is said at its field", async ({ page }) => {
    const address = await joinToSetup(page, "whocompany");
    await toBusiness(page);
    const step = page.getByTestId("setup-step-business");
    await expect(step.getByRole("heading", { name: "Who runs this shop?" })).toBeVisible();
    await expect(step).toContainText("The law says customers must see who sells to them.");

    // Nothing to fill in before a kind is chosen, and Continue says what it waits for.
    await expect(step.getByLabel("Legal name of the business")).toHaveCount(0);
    await expect(page.getByTestId("setup-continue")).toHaveAttribute("data-why", "Choose who runs this shop first.");
    await step.getByRole("radio", { name: /^A sole trader/ }).check();
    await expect(step.getByLabel("Legal name of the business")).toBeVisible();
    await expect(step.locator("#setup-business-legal-name-hint")).toHaveText("Your own full name.");
    await expect(step.getByLabel("Company number")).toHaveCount(0);
    await step.getByRole("radio", { name: /^A limited company/ }).check();
    await expect(step.locator("#setup-business-legal-name-hint")).toHaveText("As it is registered at Companies House, with Limited or Ltd.");

    // Empty: every field that must be filled in says so, and nothing is sent.
    await page.getByTestId("setup-continue").click();
    await expect(step.locator("#setup-business-legal-name")).toBeFocused();
    for (const field of ["legal-name", "number", "registered-in", "office", "address", "email"]) await expect(step.locator(`#setup-business-${field}-error`)).toHaveText("Fill this in.");
    await expect(step.locator("#setup-business-vat-error")).toHaveCount(0);
    // Another kind is asked for other things: what was said of the last one goes, and a number is only for who has one.
    await step.getByRole("radio", { name: /^Something else/ }).check();
    await expect(step.getByText("Fill this in.")).toHaveCount(0);
    await expect(step.locator("#setup-business-number-hint")).toHaveText("Only if it is registered at Companies House, such as OC123456.");
    await expect(step.getByLabel("Registered in")).toHaveCount(0);
    await step.getByLabel("Company number").fill("OC123456");
    await expect(step.getByLabel("Registered in")).toBeVisible();
    await expect(step.getByLabel("Company number")).toBeFocused();
    await step.getByRole("radio", { name: /^A limited company/ }).check();

    await step.getByLabel("Legal name of the business").fill(COMPANY.legalName);
    await step.getByLabel("Company number").fill("SC1234");
    await step.getByLabel("Registered in").selectOption({ label: "England and Wales" });
    await step.getByLabel("Registered office").fill(COMPANY.office);
    await step.getByLabel("Business address").fill(COMPANY.address);
    await step.getByLabel("Email customers can write to").fill(COMPANY.email);
    // The tick, asked for by its own words and not in the browser's.
    await page.getByTestId("setup-continue").click();
    const tick = step.getByRole("checkbox", { name: "I am allowed to agree to Dan’s terms for this business." });
    await expect(tick).toBeFocused();
    await expect(tick).toHaveAccessibleDescription("Tick this to say that you are allowed to agree for this business.");
    await tick.check();
    // The cloud's own check, said at the field it is about, with everything typed still there.
    await page.getByTestId("setup-continue").click();
    await expect(step.locator("#setup-business-number")).toBeFocused();
    await expect(step.locator("#setup-business-number-error")).toHaveText("Type the company number as Companies House has it: 8 letters and figures, such as 01234567 or SC123456.");
    await expect(step.getByLabel("Legal name of the business")).toHaveValue(COMPANY.legalName);
    await step.getByLabel("Company number").fill("1234567");
    await page.getByTestId("setup-continue").click();
    await expect(page.getByTestId("setup-step-ordering")).toBeVisible();

    // Back: what is kept, with the number as Companies House writes it, and no second tick for the same business.
    await page.getByTestId("setup-back").click();
    await expect(step.getByLabel("Company number")).toHaveValue(COMPANY.number);
    await expect(step.getByRole("radio", { name: /^A limited company/ })).toBeChecked();
    await expect(tick).toHaveCount(0);
    await page.getByTestId("setup-continue").click();
    await expect(page.getByTestId("setup-step-ordering")).toBeVisible();
    expect(await seller(page, address)).toEqual({
      legalName: COMPANY.legalName,
      companyNumber: COMPANY.number,
      registeredIn: "england_and_wales",
      registeredOffice: COMPANY.office,
      businessAddress: COMPANY.address,
      email: COMPANY.email,
      phone: "01632 960123",
      vatNumber: null,
    });
  });

  test("a shop does not open before its owner has said: Orders says so, Settings takes it, and then it opens", async ({ page }) => {
    const shop = await ownerShop(page, "whosole", { business: null });
    const list = page.getByTestId("first-day");
    await expect(list.getByRole("heading", { name: "1 thing to do before you open" })).toBeVisible();
    await expect(list.getByTestId("next-business")).toContainText("Say who runs your shop");
    await expect(list.getByTestId("next-business")).toContainText("The law says customers must see who sells to them.");
    await expect(page.getByTestId("open-switch-menu")).toHaveAttribute("data-open", "not_yet");
    await expect(page.getByTestId("closed-shop-overlay")).toHaveCount(0);
    expect(await seller(page, shop.address)).toBeNull();

    await list.getByTestId("next-business-go").click();
    await expect(page).toHaveURL(/\/shop\/settings\/shop#business$/);
    const card = page.getByTestId("business-section").filter({ visible: true });
    await expect(card.getByRole("heading", { name: "Who runs this shop?" })).toBeInViewport();
    await expect(card.getByRole("radio", { name: /^A limited company/ })).toBeFocused();
    await fillBusiness(page, "business");
    // Never by itself the address the owner signs in with.
    await expect(card.getByLabel("Email customers can write to")).toHaveValue(SOLE_TRADER.email);
    await expect(page.getByTestId("unsaved-bar")).toBeVisible();
    await card.getByRole("button", { name: "Save business details" }).click();
    await expect(card.getByTestId("business-status")).toHaveText("Saved.");
    await expect(page.getByTestId("unsaved-bar")).toHaveCount(0);
    expect(await seller(page, shop.address)).toMatchObject({ legalName: SOLE_TRADER.legalName, companyNumber: null, businessAddress: SOLE_TRADER.businessAddress, email: SOLE_TRADER.email });

    // A new address needs no second tick, another name does.
    await expect(card.getByRole("checkbox")).toHaveCount(0);
    await card.getByLabel("Business address").fill("14 High Street, Reading, RG1 2AB");
    await expect(card.getByRole("checkbox")).toHaveCount(0);
    await card.getByLabel("Legal name of the business").fill("Mei Lin Chan");
    await expect(card.getByRole("checkbox")).toBeVisible();
    await card.getByRole("checkbox").check();
    await card.getByRole("button", { name: "Save business details" }).click();
    await expect(card.getByTestId("business-status")).toHaveText("Saved.");
    await nothingHeld(page);

    // Activity says what was changed, by its name.
    await page.goto("/shop/settings/activity");
    const said = page.getByText("Changed the details of who runs the shop").filter({ visible: true });
    await expect(said).toHaveCount(2);
    await expect(page.getByText("Business address, Legal name").filter({ visible: true })).toBeVisible();
    // And why Dan had left the new shop closed.
    await expect(page.getByText("· no business details").filter({ visible: true })).toBeVisible();

    await page.goto("/shop/orders");
    await expect(page.getByTestId("create-order")).toBeVisible();
    await expect(list).toHaveCount(0);
    await page.getByTestId("closed-shop-overlay").getByRole("button", { name: "Open the shop" }).click();
    await expect(page.getByTestId("open-switch-menu")).toHaveAttribute("data-open", "true");
    await expect(page.getByTestId("first-day-left")).toHaveCount(0);
  });

  test("a shop that is open stays open and is asked on Orders", async ({ page }) => {
    // One from before the question: the cloud says that it is open, and that its owner has not said.
    await ownerShop(page, "whobefore");
    await changeAnswers(page, (text) => text.replace('"businessNeeded":false', '"businessNeeded":true'));
    await page.reload();
    await expect(page.getByTestId("open-switch-menu")).toHaveAttribute("data-open", "true");
    const left = page.getByTestId("first-day-left");
    await expect(left).toContainText("Customers can order now. One thing left: say who runs your shop. The law says customers must see who sells to them.");
    await expect(left.getByTestId("next-business-go")).toHaveAttribute("href", "/shop/settings/shop#business");
    // Asked for until it is there, as the phone number is: it cannot be hidden.
    await expect(left.getByTestId("first-day-left-hide")).toHaveCount(0);
  });

  test("a page that does not know yet that the cloud waits for it says why the shop did not open", async ({ page }) => {
    await ownerShop(page, "whorefused", { business: null });
    await changeAnswers(page, (text) => text.replace('"businessNeeded":true', '"businessNeeded":false'));
    await page.goto("/shop/menu");
    await page.getByTestId("closed-band-open").click();
    await expect(page.getByTestId("closed-band-problem")).toHaveText("Say who runs the shop in Settings before you open. The law says customers must see who sells to them.");
  });

  test("skipped in the setup, it stands in what is left at the end, and its button goes to the form", async ({ page }) => {
    await joinToSetup(page, "whoskip");
    await toBusiness(page);
    await page.getByTestId("setup-skip").click();
    await page.getByTestId("setup-continue").click();
    await page.getByTestId("setup-skip").click();
    await page.getByTestId("setup-continue").click();
    const end = page.getByTestId("setup-done");
    // Once, among what customers wait for, and the first of it.
    await expect(end.getByRole("heading", { name: "Nearly there: 3 things left" })).toBeVisible();
    await expect(end.getByTestId("setup-left").getByTestId("next-business")).toContainText("Say who runs your shop");
    await expect(end.getByTestId("next-business")).toHaveCount(1);
    await expect(end.getByTestId("setup-later")).toHaveCount(0);
    await end.getByTestId("next-business-go").click();
    await expect(page).toHaveURL(/\/shop\/settings\/shop#business$/);
    await expect(page.locator("#business-kind-company")).toBeFocused();
  });

  test("on the smallest phone, in Chinese, all of the form can be read and pressed", async ({ page }) => {
    await ownerShop(page, "whophone", { business: null });
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("dan.v1")!) as Record<string, unknown>;
      localStorage.setItem("dan.v1", JSON.stringify({ ...saved, locale: "zh-Hant" }));
    });
    await page.goto("/shop/settings/shop#business");
    const card = page.getByTestId("business-section").filter({ visible: true });
    await expect(card.getByRole("heading", { name: "這間店舖由誰經營？" })).toBeVisible();
    for (const kind of ["有限公司", "個人經營者", "合夥", "其他"]) {
      await card.getByRole("radio", { name: new RegExp(`^${kind}`) }).check();
      await expect(card.getByLabel("業務的法定名稱")).toBeVisible();
      expect(await unreadable(page), kind).toEqual([]);
    }
    // Something else may be registered, and need not be.
    await expect(card.getByLabel("公司編號")).not.toHaveAttribute("required");
  });

  test("a load that is lost is said in its place, and the form comes with the next answer", async ({ page }) => {
    await ownerShop(page, "wholost");
    let lose = true;
    await page.route("**/graphql", (route) => (lose && (route.request().postData() ?? "").includes("query Business") ? route.abort() : route.fallback()));
    await page.goto("/shop/settings/shop");
    const card = page.getByTestId("business-section").filter({ visible: true });
    await expect(card.getByTestId("business-load-failed")).toBeVisible();
    // Not a form of a shop that has said nothing: what is typed there would take the place of what is kept.
    await expect(card.getByRole("radio")).toHaveCount(0);
    lose = false;
    await expect(card.getByLabel("Legal name of the business")).toHaveValue(SOLE_TRADER.legalName, { timeout: 15_000 });
    await expect(card.getByTestId("business-load-failed")).toHaveCount(0);
  });
});

test("a demo's visitor can look at the form, and change nothing", async ({ page }) => {
  test.skip(!demoOn, demoSkip);
  const token = await openAsVisitor(page);
  await page.goto("/shop/settings/shop");
  const card = page.getByTestId("business-section").filter({ visible: true });
  await expect(card.getByRole("radio").first()).toBeDisabled();
  await expect(card.getByRole("button", { name: "Save business details" })).toBeDisabled();
  expect(await cloudGraphql(page.request, "{ business { legalName } waysReady { businessNeeded } }", {}, token)).toEqual({ business: null, waysReady: { businessNeeded: false } });
});
