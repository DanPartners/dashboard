import { expect, test } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, type CloudShop } from "./cloud-shop";

/*
 * What a button with only an icon does, said beside it (DAN-302). It comes for
 * a pointer that rests and not for one that crosses, then at once for the
 * buttons next to it; at once for a keyboard; never for a finger.
 */
test.skip(!cloudShopOn, cloudShopSkip);

let shop: CloudShop;
test.beforeAll(async ({ request }) => {
  shop = await makeCloudShop(request, "tips");
});

test("a tip waits for a pointer that rests, its neighbour's does not, and a press puts it away", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAsOwner(page, shop);
  const tools = page.getByTestId("corner-tools");
  const tip = page.getByTestId("tip");
  const larger = tools.getByTestId("reading-larger");
  const smaller = tools.getByTestId("reading-smaller");
  // No tip of the browser's own beside it.
  await expect(larger).not.toHaveAttribute("title");

  // A pointer on its way across.
  await larger.hover();
  await page.waitForTimeout(150);
  await expect(tip).toBeHidden();
  await page.mouse.move(640, 500);
  await page.waitForTimeout(600);
  await expect(tip).toBeHidden();

  // One that rests.
  await larger.hover();
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText("Larger text");
  // Next door: at once.
  await smaller.hover();
  await expect(tip).toHaveText("Smaller text", { timeout: 120 });
  await expect(tip).toBeVisible();
  await page.mouse.move(640, 500);
  await expect(tip).toBeHidden();
  // A while later the first waits again.
  await page.waitForTimeout(500);
  await larger.hover();
  await page.waitForTimeout(150);
  await expect(tip).toBeHidden();
  await expect(tip).toBeVisible();
  // Pressed, it has said enough.
  await larger.click();
  await expect(tip).toBeHidden();
  await page.waitForTimeout(700);
  await expect(tip).toBeHidden();
});

test("a keyboard sees the tip at once, and Escape puts it away", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAsOwner(page, shop);
  const tip = page.getByTestId("tip");
  await page.getByTestId("corner-tools").getByTestId("reading-smaller").focus();
  await page.keyboard.press("Tab");
  await expect(tip).toHaveText("Larger text", { timeout: 200 });
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
});

test.describe("under a finger", () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  test("no tip comes", async ({ page }) => {
    await openAsOwner(page, shop);
    await page.getByTestId("corner-tools").getByTestId("reading-larger").tap();
    await page.waitForTimeout(700);
    await expect(page.getByTestId("tip")).toBeHidden();
    // The rail's icons, on a tablet, neither.
    await page.getByTestId("side-menu").getByTestId("rail-link").nth(1).tap();
    await page.waitForTimeout(700);
    await expect(page.getByTestId("tip")).toBeHidden();
  });
});
