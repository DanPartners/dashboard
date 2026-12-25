import { expect, test, type Page } from "@playwright/test";
import { unreadable } from "./words";

/*
 * The side menu on a tablet or desktop collapses to a rail of icons and opens
 * in full again, and the device keeps it as it was left. Needs no Dan cloud:
 * the owner's sign-in is put in storage, and the cloud it points at never
 * answers, so the frame shows with "The Dan cloud stopped answering" in it.
 */
const CLOUD = "http://cloud.test";

async function signIn(page: Page, locale: "en" | "zh-Hant" = "en") {
  await page.route(`${CLOUD}/**`, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ errors: [{ message: "Not here", extensions: { code: "unreachable" } }] }) }),
  );
  await page.goto("/");
  await page.evaluate(
    ({ cloud, locale }) => {
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem(
        "dan.v1",
        JSON.stringify({
          version: 1,
          locale,
          session: {
            mode: "remote",
            home: "cloud",
            serverUrl: cloud,
            token: "token",
            shop: { id: "shop", name: "Golden Dragon", nameZh: "金龍", address: "", city: "", phone: "" },
            staff: { id: "owner", name: "Owner", role: "owner" },
          },
        }),
      );
    },
    { cloud: CLOUD, locale },
  );
  await page.goto("/shop/menu");
  await expect(page.getByTestId("side-menu")).toBeVisible({ timeout: 30_000 });
}

const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("dan.v1") ?? "{}").menu as "open" | "folded" | null | undefined);

test("collapses to a rail of icons, keeps it across a reload, and opens in full again", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page);
  const menu = page.getByTestId("side-menu");
  const toggle = menu.getByTestId("menu-toggle");

  // Open in full at first, with the toggle an icon at its top (RK, 20 Dec 2026, DAN-172), named for what it does.
  await expect(menu).toHaveAttribute("data-collapsed", "false");
  await expect(toggle).toHaveAccessibleName("Collapse the menu");
  await expect(toggle).toHaveText("");
  const atTop = (await toggle.boundingBox())!;
  expect(atTop.y + atTop.height).toBeLessThan(90);
  expect(atTop.width).toBeLessThanOrEqual(48);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(toggle).toHaveAttribute("aria-controls", "side-menu");
  const wide = (await menu.boundingBox())!.width;
  expect(wide).toBeGreaterThan(200);

  await toggle.click();
  await expect(menu).toHaveAttribute("data-collapsed", "true");
  await expect.poll(async () => (await menu.boundingBox())!.width).toBeLessThan(80);
  await expect(toggle).toHaveAccessibleName("Expand the menu");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(await saved(page)).toBe("folded");
  // Still at the top, above the pages.
  expect((await toggle.boundingBox())!.y).toBeLessThan((await menu.getByTestId("rail-link").first().boundingBox())!.y);
  // The page takes the room the menu gave up.
  await expect.poll(async () => (await page.locator("#main").boundingBox())!.x).toBeLessThan(80);

  // Every page is still one press away, named for a screen reader, the one open marked.
  const rail = menu.getByRole("navigation", { name: "Dan" });
  await expect(rail.getByRole("link", { name: /^Menu/ })).toHaveAttribute("aria-current", "page");
  await rail.getByRole("link", { name: /^Orders/ }).hover();
  // Its name comes beside it, clear of the rail (the dashboard's one tip, DAN-302).
  const tip = page.getByTestId("tip");
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("Orders");
  await expect.poll(() => tip.evaluate((element) => getComputedStyle(element).opacity)).toBe("1");
  expect((await tip.boundingBox())!.x).toBeGreaterThan(60);
  await rail.getByRole("link", { name: /^Settings/ }).click();
  await expect(page).toHaveURL(/\/shop\/settings$/);

  // A reload finds it as it was left.
  await page.reload();
  await expect(page.getByTestId("side-menu")).toHaveAttribute("data-collapsed", "true", { timeout: 30_000 });

  // The keyboard reaches the toggle, and its name shows beside it on the focus.
  const again = page.getByTestId("side-menu").getByTestId("menu-toggle");
  await again.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("side-menu")).toHaveAttribute("data-collapsed", "false");
  await expect(page.getByTestId("side-menu").getByTestId("menu-toggle")).toBeFocused();
  expect(await saved(page)).toBe("open");
  await page.reload();
  await expect(page.getByTestId("side-menu")).toHaveAttribute("data-collapsed", "false", { timeout: 30_000 });
});

test("starts folded on a tablet until someone opens it, and open on a computer of the same width (DAN-225)", async ({ browser }) => {
  test.setTimeout(120_000);
  const at = { viewport: { width: 1024, height: 768 } };
  const tablet = await (await browser.newContext({ ...at, hasTouch: true })).newPage();
  await signIn(tablet);
  const menu = tablet.getByTestId("side-menu");
  await expect(menu).toHaveAttribute("data-collapsed", "true");
  await expect(menu.getByTestId("menu-toggle")).toHaveAccessibleName("Expand the menu");
  // Nothing is chosen for the device until someone taps it. Then it stays, over a reload and the tablet turned upright.
  expect(await saved(tablet)).toBeFalsy();
  await menu.getByTestId("menu-toggle").tap();
  await expect(menu).toHaveAttribute("data-collapsed", "false");
  expect(await saved(tablet)).toBe("open");
  await tablet.reload();
  await expect(menu).toHaveAttribute("data-collapsed", "false", { timeout: 30_000 });
  await tablet.setViewportSize({ width: 768, height: 1024 });
  await expect(menu).toHaveAttribute("data-collapsed", "false");
  await tablet.context().close();

  const computer = await (await browser.newContext(at)).newPage();
  await signIn(computer);
  await expect(computer.getByTestId("side-menu")).toHaveAttribute("data-collapsed", "false");
  await computer.context().close();
});

test("says it in written Chinese", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, "zh-Hant");
  const toggle = page.getByTestId("side-menu").getByTestId("menu-toggle");
  await expect(toggle).toHaveAccessibleName("收合側邊選單");
  await toggle.click();
  await expect(toggle).toHaveAccessibleName("展開側邊選單");
});

test("slides at once when the device asks for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page);
  const frame = page.locator("[data-menu]");
  // Nothing slides: the column changes width at once, and the menu's contents do not fade in.
  expect(await frame.evaluate((element) => getComputedStyle(element).transitionProperty)).toBe("none");
  expect(await page.getByTestId("side-menu").locator(".menu-arrive").evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
});

test("leaves a phone's menu as it was, even with the side menu collapsed", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page);
  await page.getByTestId("side-menu").getByTestId("menu-toggle").click();
  await expect(page.getByTestId("side-menu")).toHaveAttribute("data-collapsed", "true");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("side-menu")).toBeHidden();
  await expect(page.locator("#main")).toHaveJSProperty("offsetLeft", 0);
  const button = page.getByTestId("phone-menu-button");
  await button.click();
  const phone = page.getByTestId("phone-menu");
  await expect(phone).toHaveAttribute("data-open", "true");
  await expect(phone.getByTestId("phone-menu-link")).not.toHaveCount(0);
  await expect(phone.getByRole("link", { name: /^Orders/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(phone).toHaveAttribute("data-open", "false");
});

/*
 * The frame's corner and seal (RK, 21 Dec 2026, DAN-184): the menu's button is
 * on the red block open or collapsed, and the full-screen button is as flat
 * as the clock beside it. The reading size next to the clock is in
 * e2e/reading-size.spec.ts.
 */
test("with no answer from the cloud, a phone says so beside the corner's Disconnected, not under it (DAN-191)", async ({ page }) => {
  test.setTimeout(120_000);
  for (const locale of ["en", "zh-Hant"] as const) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, locale);
    for (const width of [320, 390, 768]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.getByTestId("no-shop-yet")).toBeVisible();
      await expect.poll(() => unreadable(page), { message: `${width} wide, ${locale}` }).toEqual([]);
    }
  }
});

test("the menu's button is on the red block, open or collapsed", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page);
  const menu = page.getByTestId("side-menu");
  const seal = menu.getByTestId("menu-seal");
  const red = await seal.evaluate((element) => getComputedStyle(element).backgroundColor);
  await expect(seal.getByTestId("menu-toggle")).toBeVisible();

  await seal.getByTestId("menu-toggle").click();
  await expect(menu).toHaveAttribute("data-collapsed", "true");
  const railSeal = menu.getByTestId("menu-seal");
  const toggle = railSeal.getByTestId("menu-toggle");
  await expect(toggle).toBeVisible();
  expect(await railSeal.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(red);
  // White on the red, as the mark above it, and still a full tap.
  expect(await toggle.evaluate((element) => getComputedStyle(element).color)).toBe(await railSeal.evaluate((element) => getComputedStyle(element).color));
  const box = (await toggle.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  const block = (await railSeal.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(block.y);
  expect(box.y + box.height).toBeLessThanOrEqual(block.y + block.height + 0.5);
  // The pages start under the red block.
  expect((await menu.getByTestId("rail-link").first().boundingBox())!.y).toBeGreaterThanOrEqual(block.y + block.height);
});

test("the full-screen button is as flat as the clock beside it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page);
  const corner = page.getByTestId("corner-tools");
  const button = corner.getByTestId("focus-button");
  const look = await button.evaluate((element) => {
    const style = getComputedStyle(element);
    return { fill: style.backgroundColor, lift: style.boxShadow };
  });
  expect(look.fill).toBe("rgba(0, 0, 0, 0)");
  expect(look.lift).toBe("none");
  const [box, pill] = await Promise.all([button.boundingBox(), corner.boundingBox()]);
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  // Inside the pill, not standing proud of it.
  expect(box!.y).toBeGreaterThanOrEqual(pill!.y);
  expect(box!.y + box!.height).toBeLessThanOrEqual(pill!.y + pill!.height);
  expect(box!.x + box!.width).toBeLessThanOrEqual(pill!.x + pill!.width);
});
