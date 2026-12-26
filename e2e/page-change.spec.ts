import { expect, test, type Page } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, type CloudShop } from "./cloud-shop";

/*
 * A page change (DAN-113, checked in DAN-302): the body crossfades and the
 * frame around it holds still; a page that is slow to come does not freeze the
 * one that is open; Back finds the place that was left.
 */
test.skip(!cloudShopOn, cloudShopSkip);

let shop: CloudShop;
test.beforeAll(async ({ request }) => {
  shop = await makeCloudShop(request, "page-change");
});

const ready = (page: Page, path: string) => expect(page).toHaveURL(new RegExp(`${path}$`));

/** In every frame until `ms` have gone: where the parts of the frame are, and which pictures of the page change are moving. */
async function watch(page: Page, parts: string[], ms: number) {
  await page.evaluate(
    ({ parts, ms }) => {
      const seen = { boxes: parts.map(() => [] as string[]), moving: new Set<string>(), frames: 0 };
      (window as unknown as { seen: unknown }).seen = seen;
      const until = performance.now() + ms;
      const look = () => {
        seen.frames += 1;
        parts.forEach((part, index) => {
          const box = [...document.querySelectorAll<HTMLElement>(part)].map((node) => node.getBoundingClientRect()).find((rect) => rect.width > 0);
          const said = box ? [box.x, box.y, box.width, box.height].map(Math.round).join(" ") : "gone";
          if (seen.boxes[index].at(-1) !== said) seen.boxes[index].push(said);
        });
        for (const animation of document.getAnimations()) {
          const effect = animation.effect as KeyframeEffect | null;
          if (effect?.pseudoElement?.startsWith("::view-transition")) seen.moving.add(effect.pseudoElement);
        }
        if (performance.now() < until) requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    },
    { parts, ms },
  );
  return async () => {
    await page.waitForTimeout(ms + 100);
    return page.evaluate(() => {
      const seen = (window as unknown as { seen: { boxes: string[][]; moving: Set<string>; frames: number } }).seen;
      return { boxes: seen.boxes, moving: [...seen.moving], frames: seen.frames };
    });
  };
}

test("the side menu and the corner hold still while the page crossfades, and no two parts share a name", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const said: string[] = [];
  page.on("console", (message) => said.push(message.text()));
  await openAsOwner(page, shop);
  const menu = page.getByTestId("side-menu");
  await expect(menu).toBeVisible();
  for (const [name, path] of [["Menu", "/shop/menu"], ["Settings", "/shop/settings"], ["Orders", "/shop/orders"]]) {
    // Long enough for a machine that is busy: a page's first change can take a second there.
    const result = await watch(page, ['[data-testid="side-menu"]', '[data-testid="corner-tools"]'], 2_000);
    await menu.getByRole("link", { name: new RegExp(`^${name}`) }).click();
    await ready(page, path);
    const { boxes, moving, frames } = await result();
    expect(frames).toBeGreaterThan(5);
    expect(boxes[0], `the side menu, to ${name}`).toHaveLength(1);
    expect(boxes[1], `the corner, to ${name}`).toHaveLength(1);
    // The page's body changes, and the picture of the whole window neither fades nor moves.
    expect(moving.some((part) => part.startsWith("::view-transition-new"))).toBe(true);
    expect(moving.filter((part) => /(old|new)\(root\)/.test(part))).toEqual([]);
  }
  expect(said.filter((line) => /view-transition-name|ViewTransition/i.test(line))).toEqual([]);
});

test("on a phone the menu's button and the corner hold still too", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await openAsOwner(page, shop);
  const button = page.getByTestId("phone-menu-button");
  await button.tap();
  // The button has come back from its own press.
  await page.waitForTimeout(400);
  const result = await watch(page, ['[data-testid="phone-menu-button"]', '[data-testid="corner-tools"]'], 900);
  await page.getByTestId("phone-menu-link").filter({ hasText: "Menu" }).tap();
  await ready(page, "/shop/menu");
  const { boxes } = await result();
  expect(boxes.map((places) => places.length)).toEqual([1, 1]);
  await context.close();
});

test("a page that is slow to come leaves the open one working, and Back finds the place that was left", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await openAsOwner(page, shop);
  const menu = page.getByTestId("side-menu");
  await menu.getByRole("link", { name: /^Menu/ }).click();
  await ready(page, "/shop/menu");
  // Two seconds for whatever Settings still has to fetch.
  await page.route(/\/shop\/settings/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue();
  });
  // Once the page is long enough.
  await expect.poll(() => page.evaluate(() => (window.scrollTo(0, 300), window.scrollY))).toBe(300);
  await menu.getByRole("link", { name: /^Settings/ }).click();
  // The page that is open, or the one that came at once, takes a press in the meantime: the reading size.
  const larger = page.getByTestId("corner-tools").getByTestId("reading-larger");
  const before = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
  await larger.click({ timeout: 1000 });
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize), { timeout: 1000 }).not.toBe(before);
  await ready(page, "/shop/settings");
  await page.getByTestId("corner-tools").getByTestId("reading-smaller").click();
  await page.goBack();
  await ready(page, "/shop/menu");
  await expect.poll(() => page.evaluate(() => Math.abs(window.scrollY - 300))).toBeLessThan(5);
});
