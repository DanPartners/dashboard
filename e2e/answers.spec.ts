import { expect, test, type Locator, type Page } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, type CloudShop } from "./cloud-shop";
import { addDish, openTill } from "./create-order";
import { openSettings } from "./settings";

/*
 * How the dashboard answers a press, a pointer, a keyboard and a wrong field
 * (DAN-302). A button at its own work takes no second press, keeps its width
 * and the focus, and says so to a screen reader. One that cannot be pressed
 * now says why, to an eye, a finger and a screen reader. What is wrong with a
 * form stands at the field it is about, in the page's words, and the field is
 * marked. One ring shows a keyboard where it is; a tap leaves no hover.
 * DAN_PICTURES=<folder> also saves pictures of each there.
 */
test.skip(!cloudShopOn, cloudShopSkip);

const pictures = process.env.DAN_PICTURES ?? "";
async function picture(page: Page, name: string) {
  if (!pictures) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${pictures}/${name}.png` });
}

let shop: CloudShop;
test.beforeAll(async ({ request }) => {
  shop = await makeCloudShop(request, "answers");
});

/** Holds back every call to the cloud that carries `mark`, until `go`. `sent` counts them. */
async function hold(page: Page, mark: string) {
  const held = { sent: 0, go: () => undefined as void };
  const gate = new Promise<void>((resolve) => (held.go = resolve));
  await page.route("**/graphql", async (route) => {
    if (!(route.request().postData() ?? "").includes(mark)) return route.fallback();
    held.sent += 1;
    await gate;
    await route.fallback();
  });
  return held;
}

/** The words tied to a field, as a screen reader reads them after its name. */
const described = (field: Locator) => field.evaluate((element) => (element.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" "));
const marked = async (field: Locator, words: string) => {
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toBeFocused();
  await expect.poll(() => described(field)).toContain(words);
};
const width = async (target: Locator) => Math.round((await target.boundingBox())!.width);

test("sign in says what is missing at its field, and a second press is not sent", async ({ page }) => {
  await page.goto("/");
  const form = page.getByTestId("sign-in");
  const button = form.getByRole("button", { name: "Sign in", exact: true });
  await expect(button).toBeEnabled();
  await button.click();
  const email = page.getByLabel("Email", { exact: true });
  await marked(email, "Fill this in.");
  await picture(page, "answers-sign-in-empty");
  // Typed in, it is no longer marked.
  await email.fill("mei");
  await expect(email).not.toHaveAttribute("aria-invalid");
  await page.getByLabel("Password").fill("wrong");
  await button.click();
  await marked(email, "Type an email address like name@example.com.");

  await email.fill(shop.email);
  await page.getByLabel("Password").fill("not the password");
  const held = await hold(page, "signIn");
  const before = await width(button);
  await button.click();
  await expect(button).toHaveAttribute("aria-busy", "true");
  await page.waitForTimeout(300);
  await picture(page, "answers-sign-in-at-work");
  expect(await width(button), "the button keeps its width").toBe(before);
  await expect(button, "the focus stays on the button").toBeFocused();
  await expect(page.locator('[aria-live="polite"]').filter({ hasText: "Signing in…" })).toHaveCount(1);
  // A second press, by hand and by Enter in a field.
  await button.click({ force: true });
  await page.getByLabel("Password").press("Enter");
  await page.waitForTimeout(200);
  expect(held.sent).toBe(1);
  held.go();
  await expect(page.getByTestId("sign-in-error")).toContainText("email or password is not right");
  await expect(button).not.toHaveAttribute("aria-busy");
});

test("New order says why it cannot be sent yet, then takes one press", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAsOwner(page, shop);
  await openTill(page);
  const pay = page.getByTestId("pay-paid").filter({ visible: true });
  const tip = page.getByTestId("tip");
  await expect(pay).toHaveAttribute("aria-disabled", "true");
  await expect(pay).toHaveAttribute("aria-description", "Add an item before sending.");
  await expect(tip).toBeHidden();
  await pay.click({ force: true });
  await expect(tip).toHaveText("Add an item before sending.");
  await expect(tip).toBeVisible();
  await picture(page, "answers-new-order-why");
  // Inside the screen, wherever its button stands.
  const box = (await tip.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(1280);
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();

  await addDish(page, 81);
  await expect(pay).not.toHaveAttribute("aria-disabled");
  await expect(pay).not.toHaveAttribute("aria-description");
  const held = await hold(page, "createOrder");
  const before = await width(pay);
  await pay.click();
  await expect(pay).toHaveAttribute("aria-busy", "true");
  await expect(page.getByTestId("pay-later").filter({ visible: true }), "the button beside it is not the one at work").not.toHaveAttribute("aria-busy");
  await page.waitForTimeout(300);
  await picture(page, "answers-new-order-at-work");
  expect(await width(pay)).toBe(before);
  await pay.click({ force: true });
  await pay.press("Enter");
  await page.waitForTimeout(200);
  expect(held.sent).toBe(1);
  held.go();
  await expect(page.getByTestId("order-sent").filter({ visible: true })).toBeVisible();
});

test("a wrong price and a missing name are said at their own fields, and nothing is sent", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openAsOwner(page, shop);
  await page.getByRole("link", { name: /^Menu/ }).first().click();
  await page.getByRole("button", { name: /^81 / }).filter({ visible: true }).first().click();
  const form = page.getByTestId("dish-form");
  const sent = await hold(page, "mutation");
  await form.locator('[name="dish-price"]').fill("eight");
  // From another section of the item: it is brought back to the field.
  await page.getByTestId("dish-section-options").click();
  await form.locator("[type=submit]").click();
  await marked(form.locator('[name="dish-price"]'), "Write the price like 7.50, from £0 to £1,000.");
  await picture(page, "answers-item-price");
  // What is typed next is kept, from its first letter, and the field is no longer marked.
  await page.keyboard.press("End");
  await page.keyboard.type("y");
  await expect(form.locator('[name="dish-price"]')).toHaveValue("eighty");
  await expect(form.locator('[name="dish-price"]')).not.toHaveAttribute("aria-invalid");
  await page.keyboard.press("Escape");
  // What was typed is not saved: the page asks before it lets it go.
  await page.getByTestId("leave-go").click();
  await expect(form).toHaveCount(0);

  await openSettings(page, "shop");
  const details = page.getByTestId("shop-details").filter({ visible: true });
  const name = details.locator('[name="shop-details-name"]');
  await name.fill("   ");
  // The form's own button: the bar of changes not saved has another.
  await details.locator("[type=submit]").first().click();
  await marked(name, "Fill this in.");
  expect(sent.sent).toBe(0);
  sent.go();
});

test("a switch being saved keeps the focus and takes no second press", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openAsOwner(page, shop);
  await openSettings(page, "ordering");
  const wait = page.getByTestId("switch-show-wait").filter({ visible: true });
  const was = await wait.getAttribute("aria-checked");
  const held = await hold(page, "mutation");
  await wait.focus();
  await page.keyboard.press("Space");
  await expect(wait).toHaveAttribute("aria-busy", "true");
  await page.keyboard.press("Space");
  await expect(wait).toBeFocused();
  expect(held.sent).toBe(1);
  held.go();
  await expect(wait).toHaveAttribute("aria-checked", was === "true" ? "false" : "true");
  await expect(wait).not.toHaveAttribute("aria-busy");
  await expect(wait).toBeFocused();
});

test("a keyboard sees one ring, in the accent, on a choice and on a field", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openAsOwner(page, shop);
  await openSettings(page, "ordering");
  const accent = await page.evaluate(() => {
    const probe = document.createElement("i");
    probe.style.color = "var(--color-accent-ink)";
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  const ring = (target: Locator) => target.evaluate((element) => ((style) => ({ line: style.outlineStyle, width: style.outlineWidth, colour: style.outlineColor }))(getComputedStyle(element)));
  // Round the card, and not round its small box as well.
  const chosen = page.locator('[name="shop-type"]:checked').filter({ visible: true });
  await chosen.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(chosen).toBeFocused();
  const card = page.locator('label[data-testid^="shop-type-"]').filter({ visible: true }).filter({ has: page.locator(":checked") });
  expect(await ring(card)).toEqual({ line: "solid", width: "2px", colour: accent });
  expect((await ring(chosen)).line).toBe("none");
  await picture(page, "answers-ring-choice");
  await openSettings(page, "shop");
  const name = page.locator('[name="shop-details-name"]').filter({ visible: true });
  await name.focus();
  expect(await ring(name)).toEqual({ line: "solid", width: "2px", colour: accent });
});

test("a reading size at its end says so, and keeps the focus", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAsOwner(page, shop);
  const larger = page.getByTestId("corner-tools").getByTestId("reading-larger");
  await larger.focus();
  for (let n = 0; n < 4; n++) await page.keyboard.press("Enter");
  await expect(larger).toBeFocused();
  await expect(larger).toHaveAttribute("aria-description", "The words are at their largest.");
  await expect(page.getByTestId("tip")).toHaveText("The words are at their largest.");
  await picture(page, "answers-size-end");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("a tap leaves no hover behind, and a tap on a button that cannot be pressed says why", async ({ page }) => {
    await openAsOwner(page, shop);
    await page.getByTestId("create-order-fab").filter({ visible: true }).tap();
    const next = page.getByTestId("step-next").filter({ visible: true });
    // The page has come in: until then its foot is not where it will be.
    await expect(next).toBeVisible();
    await page.waitForTimeout(400);
    await next.tap({ force: true });
    await expect(page.getByTestId("tip")).toHaveText("Add an item before sending.");
    await expect(page.getByTestId("tip")).toBeVisible();
    await picture(page, "answers-phone-why");
    // No rule of the page's own style sheets answers a hover where nothing can hover.
    const bare = await page.evaluate(() => {
      const found: string[] = [];
      const walk = (rules: CSSRuleList, guarded: boolean) => {
        for (const rule of rules) {
          const safe = guarded || (rule instanceof CSSMediaRule && /hover:\s*hover/.test(rule.conditionText));
          if (rule instanceof CSSStyleRule && rule.selectorText.includes(":hover") && !safe && rule.style.length > 0) found.push(rule.selectorText);
          if ("cssRules" in rule) walk((rule as CSSGroupingRule).cssRules, safe);
        }
      };
      for (const sheet of document.styleSheets) walk(sheet.cssRules, false);
      return found;
    });
    expect(bare).toEqual([]);
  });
});
