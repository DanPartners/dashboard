import { expect, test, type Page } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, counterOrder, customerOrder, makeCloudShop, openAsOwner, type CloudShop } from "./cloud-shop";

/*
 * Reading size (RK, 21 Dec 2026, DAN-184): two buttons next to the clock make
 * every word in the dashboard larger or smaller, in four steps, and the
 * device keeps the choice. A phone has them in its menu. On a shop of the
 * spec's own in a local Dan cloud (e2e/cloud-shop.ts), as its owner.
 */
test.skip(!cloudShopOn, cloudShopSkip);

// One shop for the spec: each test opens it in a browser of its own, so no test finds another's size kept.
let shop: CloudShop;
test.beforeAll(async ({ request }) => {
  shop = await makeCloudShop(request, "reading-size");
});

const rootSize = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
const keptSize = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("dan.v1") ?? "{}").readingSize as number | undefined);
/** The counts and figures in sight whose box is not as wide as their digits: a narrower box cuts them, a wider one leaves a gap. */
const misfits = (page: Page) =>
  page.locator(".ss-roll__mid").evaluateAll((all) =>
    all
      .filter((box) => box.checkVisibility())
      .map((box) => ({ text: box.textContent, box: box.getBoundingClientRect().width, digits: box.querySelector("[data-live]")!.getBoundingClientRect().width }))
      .filter(({ box, digits }) => Math.abs(box - digits) > 0.5),
  );
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test("a reading size next to the clock makes every word larger or smaller, and the device keeps it", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAsOwner(page, shop);
  const corner = page.getByTestId("corner-tools");
  const smaller = corner.getByTestId("reading-smaller");
  const larger = corner.getByTestId("reading-larger");
  await expect(smaller).toHaveAccessibleName("Smaller text");
  await expect(larger).toHaveAccessibleName("Larger text");
  // Next to the clock: right after it, before the connection light.
  const [clock, small, large, light] = await Promise.all([corner.getByTestId("corner-clock").boundingBox(), smaller.boundingBox(), larger.boundingBox(), corner.getByTestId("connection-status").boundingBox()]);
  expect(small!.x).toBeGreaterThanOrEqual(clock!.x + clock!.width - 1);
  expect(large!.x).toBeGreaterThanOrEqual(small!.x + small!.width - 1);
  expect(light!.x).toBeGreaterThanOrEqual(large!.x + large!.width - 1);
  for (const box of [small!, large!]) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }

  // The size the dashboard was drawn at, until changed.
  expect(await rootSize(page)).toBe("16px");
  const title = page.getByRole("heading", { name: "Orders" });
  const before = (await title.boundingBox())!.height;

  await larger.click();
  expect(await rootSize(page)).toBe("18px");
  expect(await keptSize(page)).toBe(2);
  await larger.click();
  expect(await rootSize(page)).toBe("20px");
  await expect(larger).toBeDisabled();
  expect((await title.boundingBox())!.height).toBeGreaterThan(before);
  // The corner grew with the words, and the page's title still keeps clear of it.
  const pill = (await corner.boundingBox())!;
  const heading = (await title.boundingBox())!;
  expect(heading.x + heading.width).toBeLessThanOrEqual(pill.x);
  expect(await fits(page)).toBe(true);

  // A reload finds it as it was left.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 30_000 });
  expect(await rootSize(page)).toBe("20px");
  await expect(page.getByTestId("corner-tools").getByTestId("reading-larger")).toBeDisabled();

  for (const size of ["18px", "16px", "15px"]) {
    await page.getByTestId("corner-tools").getByTestId("reading-smaller").click();
    expect(await rootSize(page)).toBe(size);
  }
  await expect(page.getByTestId("corner-tools").getByTestId("reading-smaller")).toBeDisabled();
  expect(await keptSize(page)).toBe(0);
  expect(await fits(page)).toBe(true);
});

test("a tablet's width still fits at the largest reading size", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openAsOwner(page, shop);
  const corner = page.getByTestId("corner-tools");
  await corner.getByTestId("reading-larger").click();
  await corner.getByTestId("reading-larger").click();
  expect(await rootSize(page)).toBe("20px");
  expect(await fits(page)).toBe(true);
  const pill = (await corner.boundingBox())!;
  expect(pill.x + pill.width).toBeLessThanOrEqual(768);
  const heading = (await page.getByRole("heading", { name: "Orders" }).boundingBox())!;
  expect(heading.x + heading.width).toBeLessThanOrEqual(pill.x);
});

test("a phone has the reading size in its menu, where the corner has no room", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openAsOwner(page, shop);
  await expect(page.getByTestId("corner-tools").getByTestId("reading-larger")).toBeHidden();
  await page.getByTestId("phone-menu-button").click();
  const phone = page.getByTestId("phone-menu");
  await expect(phone).toHaveAttribute("data-open", "true");
  await expect(phone.getByTestId("reading-size")).toContainText("Reading size");
  await expect(phone.getByTestId("reading-larger")).toHaveAccessibleName("Larger text");
  await expect(phone.getByTestId("reading-smaller")).toHaveAccessibleName("Smaller text");
  await phone.getByTestId("reading-larger").click();
  expect(await rootSize(page)).toBe("18px");
  // The menu stays open to press it again.
  await expect(phone).toHaveAttribute("data-open", "true");
  await phone.getByTestId("reading-larger").click();
  expect(await rootSize(page)).toBe("20px");
  expect(await fits(page)).toBe(true);
});

test("every count and figure keeps its digits whole as the words grow and shrink (DAN-190)", async ({ page }) => {
  test.setTimeout(120_000);
  await counterOrder(page.request, shop);
  await customerOrder(page.request, shop.address, { name: "Counter Customer" });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAsOwner(page, shop);
  const corner = page.getByTestId("corner-tools");
  await expect(page.getByTestId("column-count").filter({ visible: true })).toHaveCount(4);
  const steps = ["reading-larger", "reading-larger", "reading-smaller", "reading-smaller", "reading-smaller"];
  for (const step of steps) {
    await corner.getByTestId(step).click();
    await expect.poll(() => misfits(page), { message: `the board after ${step}` }).toEqual([]);
  }
  await page.goto("/shop/sales");
  await expect(page.getByTestId("sales-status")).toBeVisible();
  await expect.poll(() => page.locator(".ss-roll__mid").count()).toBeGreaterThan(8);
  for (const step of ["reading-larger", "reading-larger", "reading-larger", "reading-smaller"]) {
    await corner.getByTestId(step).click();
    await expect.poll(() => misfits(page), { message: `Sales after ${step}` }).toEqual([]);
  }
});

test("a phone's four tabs keep their names and counts whole at the largest reading size (DAN-190)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openAsOwner(page, shop);
  await page.getByTestId("phone-menu-button").click();
  const phone = page.getByTestId("phone-menu");
  await phone.getByTestId("reading-larger").click();
  await phone.getByTestId("reading-larger").click();
  await page.keyboard.press("Escape");
  await expect(phone).toHaveAttribute("data-open", "false");
  expect(await rootSize(page)).toBe("20px");
  const tabs = page.getByTestId("column-tab").filter({ visible: true });
  await expect(tabs).toHaveCount(4);
  for (const width of [430, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const cut = await tabs.evaluateAll((all) => all.flatMap((tab) => [...tab.querySelectorAll("span")]).filter((words) => words.scrollWidth > words.clientWidth + 1 && getComputedStyle(words).overflowX === "hidden").map((words) => words.textContent));
    expect(cut, `${width} wide`).toEqual([]);
    expect(await misfits(page), `${width} wide`).toEqual([]);
    expect(await fits(page)).toBe(true);
  }
});

test("a page's title has all the room the corner tools leave, and goes beneath them whole when that is too little (DAN-190)", async ({ page }) => {
  test.setTimeout(120_000);
  // The clock at its widest: a Wednesday evening.
  await page.clock.setFixedTime(new Date("2026-12-23T22:58:00Z"));
  await openAsOwner(page, shop);
  for (const size of [1, 3]) {
    await page.evaluate((readingSize) => localStorage.setItem("dan.v1", JSON.stringify({ ...JSON.parse(localStorage.getItem("dan.v1") ?? "{}"), readingSize })), size);
    await page.goto("/shop/settings/integrations");
    const title = page.locator("main h1");
    await expect(title).toHaveText("Integrations");
    for (const width of [390, 768, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      const at = `${width} wide, size ${size}`;
      // The room kept (--corner) is what the tools take, and a little more.
      const spare = () =>
        page.evaluate(() => {
          const row = document.querySelector("main h1")!.parentElement!;
          const kept = row.appendChild(document.createElement("div"));
          kept.style.cssText = "position: absolute; width: var(--corner)";
          const room = kept.offsetWidth;
          kept.remove();
          return row.getBoundingClientRect().right - room - document.querySelector('[data-testid="corner-tools"]')!.getBoundingClientRect().left;
        });
      await expect.poll(async () => -(await spare()), { message: at }).toBeGreaterThanOrEqual(4);
      expect(-(await spare()), at).toBeLessThanOrEqual(32);
      // On one line, beside the tools or beneath them.
      const heading = (await title.boundingBox())!;
      const tools = (await page.getByTestId("corner-tools").boundingBox())!;
      expect(heading.height, at).toBeLessThan(size === 1 ? 45 : 56);
      expect(heading.x + heading.width <= tools.x || heading.y >= tools.y + tools.height, at).toBe(true);
    }
  }
});
