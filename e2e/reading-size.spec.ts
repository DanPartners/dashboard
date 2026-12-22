import { expect, test, type Page } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, counterOrder, makeCloudShop, openAsOwner, type CloudShop } from "./cloud-shop";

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

test("a figure that rolls is whole at every size, not cut at the width it had before", async ({ page, request }) => {
  await counterOrder(request, shop, { lines: [{ number: 1, qty: 12 }] });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAsOwner(page, shop);
  await page.goto("/shop/sales");
  // Every rolling figure in sight, and the most that is cut from the end of one, in pixels.
  const rolling = () =>
    page.evaluate(() => {
      const figures = [...document.querySelectorAll<HTMLElement>(".ss-roll__mid")].filter((box) => box.checkVisibility() && box.querySelector("[data-live]"));
      return { count: figures.length, cut: Math.max(0, ...figures.map((box) => box.querySelector("[data-live]")!.getBoundingClientRect().width - box.getBoundingClientRect().width)) };
    });
  await expect.poll(async () => (await rolling()).count).toBeGreaterThan(0);
  for (const press of ["reading-larger", "reading-larger", "reading-smaller", "reading-smaller"]) {
    await page.getByTestId("corner-tools").getByTestId(press).click();
    await expect.poll(async () => (await rolling()).cut).toBeLessThan(1);
  }
});
