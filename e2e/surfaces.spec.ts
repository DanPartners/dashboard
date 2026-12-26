import { expect, test, type Locator, type Page } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, tableService, type CloudShop } from "./cloud-shop";
import { openSettings } from "./settings";

/*
 * Where a dialog, a menu and a sheet open from, and what they close back to
 * (DAN-302): the button pressed for them, which gets the focus back. They go
 * quicker than they come, and one shut while it opens turns round where it is.
 */
test.skip(!cloudShopOn, cloudShopSkip);

let shop: CloudShop;
test.beforeAll(async ({ request }) => {
  shop = await makeCloudShop(request, "surfaces");
});

type Frame = { at: number; opacity: number; scale: number; top: number; left: number; right: number; origin: string };
/** Presses `button` and writes down `selector` in every frame for `ms`, from the first one it is on the page. */
async function frames(page: Page, press: () => Promise<void>, selector: string, ms = 420): Promise<Frame[]> {
  await page.evaluate(
    ({ selector, ms }) => {
      const kept: Frame[] = [];
      (window as unknown as { kept: Frame[] }).kept = kept;
      let began = 0;
      const look = (now: number) => {
        const node = document.querySelector<HTMLElement>(selector);
        if (node) {
          began ||= now;
          const style = getComputedStyle(node);
          const box = node.getBoundingClientRect();
          kept.push({ at: now - began, opacity: Number(style.opacity), scale: box.width / node.offsetWidth, top: box.top, left: box.left, right: box.right, origin: style.transformOrigin });
        }
        if (!began || now - began < ms) requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    },
    { selector, ms },
  );
  await press();
  await page.waitForTimeout(ms + 120);
  return page.evaluate(() => (window as unknown as { kept: Frame[] }).kept);
}
const middle = async (target: Locator) => {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
/** The point a frame grows from, on the screen: it stands still while the rest grows. */
const from = (frame: Frame) => frame.origin.split(" ").map(parseFloat);

test("a dialog opens from the button pressed for it, closes back to it, quicker, and gives it the focus", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAsOwner(page, shop);
  await openSettings(page, "printers");
  const add = page.getByTestId("printer-add").filter({ visible: true });
  const at = await middle(add);
  const opening = await frames(page, () => add.click(), "dialog.sheet[open]");
  const last = opening.at(-1)!;
  expect(opening[0].scale, "it starts small, in its first frame").toBeLessThan(0.97);
  expect(last.scale).toBe(1);
  expect(last.opacity).toBe(1);
  const [x, y] = from(last);
  expect(Math.abs(last.left + x - at.x), "it grows from its button").toBeLessThan(2);
  expect(Math.abs(last.top + y - at.y)).toBeLessThan(2);
  const openedIn = opening.find((frame) => frame.scale > 0.999)!.at;
  // The focus is in it.
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest("dialog[open]")))).toBe(true);

  const closing = await frames(page, () => page.keyboard.press("Escape"), ".leaving");
  expect(closing.length, "it is seen to close").toBeGreaterThan(2);
  expect(closing.at(-1)!.opacity).toBeLessThan(0.5);
  expect(closing.at(-1)!.at, "quicker out than in").toBeLessThan(openedIn);
  expect(from(closing[0]).map(Math.round)).toEqual([x, y].map(Math.round));
  await expect(page.locator(".leaving, .leaving-shade")).toHaveCount(0);
  await expect(add).toBeFocused();
});

test("one shut while it opens turns round where it is, and less motion has none", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAsOwner(page, shop);
  await openSettings(page, "printers");
  const add = page.getByTestId("printer-add").filter({ visible: true });
  // Shut in the frame after it opens, by its own Cancel.
  const closing = await frames(
    page,
    async () => {
      await add.evaluate((button: HTMLElement) => {
        button.click();
        setTimeout(() => document.querySelector("dialog.sheet[open]")?.dispatchEvent(new MouseEvent("click", { bubbles: true })), 50);
      });
    },
    ".leaving",
  );
  expect(closing[0].opacity, "it does not jump to whole before it goes").toBeLessThan(0.95);

  await page.emulateMedia({ reducedMotion: "reduce" });
  const still = await frames(page, () => add.click(), "dialog.sheet[open]", 150);
  expect(still.every((frame) => frame.scale === 1 && frame.opacity === 1)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator(".leaving")).toHaveCount(0);
  await expect(add).toBeFocused();
});

test("a table's menu grows from its table, takes the focus, and gives it back", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openAsOwner(page, shop);
  await tableService(page.request, shop);
  await page.goto("/shop/floor");
  await page.getByTestId("floor-start").click();
  await page.getByTestId("floor-tables-input").filter({ visible: true }).fill("1-4");
  await page.getByTestId("floor-tables-add").filter({ visible: true }).click();
  await page.getByTestId("floor-save").filter({ visible: true }).click();
  const table = page.locator('[data-testid="floor-table"][data-table="2"]').filter({ visible: true });
  const at = await middle(table);
  const opening = await frames(page, () => table.click(), '[data-testid="floor-menu"]');
  expect(opening[0].scale).toBeLessThan(0.98);
  const last = opening.at(-1)!;
  const [x, y] = from(last);
  expect(Math.abs(last.left + x - at.x)).toBeLessThan(2);
  expect(Math.abs(last.top + y - at.y)).toBeLessThan(2);
  const menu = page.getByTestId("floor-menu");
  await expect(menu).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(table).toBeFocused();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("a dialog is a sheet from the foot of the screen, and the menu gives its button the focus", async ({ page }) => {
    await openAsOwner(page, shop);
    const button = page.getByTestId("phone-menu-button");
    await button.tap();
    await expect(page.getByTestId("phone-menu")).toHaveAttribute("data-open", "true");
    // Beside the menu, which is 320 px wide and may be as high as the screen.
    await page.getByTestId("phone-menu-shade").tap({ position: { x: 370, y: 60 } });
    await expect(page.getByTestId("phone-menu")).toHaveAttribute("data-open", "false");
    await expect(button).toBeFocused();

    await page.goto("/shop/settings/printers");
    const add = page.getByTestId("printer-add").filter({ visible: true });
    await expect(add).toBeVisible();
    const opening = await frames(page, () => add.tap(), "dialog.sheet[open]");
    expect(opening[0].top, "it comes from the foot").toBeGreaterThan(opening.at(-1)!.top + 100);
    expect(opening.every((frame) => frame.opacity === 1 && Math.abs(frame.scale - 1) < 0.001), "solid, and its own size").toBe(true);
    const closing = await frames(page, () => page.keyboard.press("Escape"), ".leaving");
    expect(closing.at(-1)!.top).toBeGreaterThan(closing[0].top + 100);
    await expect(add).toBeFocused();
  });
});
