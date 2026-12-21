import { expect, test, type Page } from "@playwright/test";
import { answerShop } from "./ai-fixture";

/**
 * The closed shop overlay on Orders, without a Dan cloud. The shop's answers
 * are stood in for here, as the assistant screens are (e2e/ai-assistant.spec.ts).
 */

const saved = {
  version: 1,
  session: {
    mode: "remote",
    home: "cloud",
    serverUrl: "http://localhost:3000",
    token: "visual-token",
    cloudUrl: "http://localhost:3000",
    cloudToken: "visual-token",
    addressName: "golden-dragon",
    shopAddress: "http://localhost:3001/golden-dragon",
    shop: {
      id: "golden-dragon",
      name: "Golden Dragon",
      nameZh: "金龍",
      address: "48 High Street, Watford WD17 2BS",
      city: "Watford",
      phone: "01923 220418",
    },
    staff: { id: "mei", name: "Mei", role: "owner" },
  },
  locale: "en",
  focus: null,
  orderingAddress: null,
  soundMuted: true,
  ordersLayout: "board",
  printOnAccept: false,
};

let open = false;

async function standIn(page: Page, locale: "en" | "zh-Hant" = "en") {
  open = false;
  await page.route("**/graphql", async (route) => {
    const body = route.request().postDataJSON() as { query?: string; variables?: Record<string, unknown> };
    const query = body.query ?? "";
    if (query.includes("setOpen")) {
      open = body.variables?.open === true;
      await route.fulfill({ json: { data: { setOpen: { open, reason: "owner", since: "2026-12-19T12:00:00.000Z" } } } });
      return;
    }
    const data = answerShop(query, body.variables, "PRO");
    if (data && query.includes("orderingSettings")) {
      await route.fulfill({
        json: { data: { ...data, opening: { open, reason: "owner", since: open ? null : "2026-12-19T12:00:00.000Z" } } },
      });
      return;
    }
    if (data) {
      await route.fulfill({ json: { data } });
      return;
    }
    await route.fulfill({ status: 400, json: { errors: [{ message: "Cannot query field" }] } });
  });
  await page.routeWebSocket(/graphql\/ws/, (socket) => {
    socket.onMessage((message) => {
      const text = typeof message === "string" ? message : Buffer.from(message).toString("utf8");
      try {
        const parsed = JSON.parse(text) as { type?: string };
        if (parsed.type === "connection_init") socket.send(JSON.stringify({ type: "connection_ack" }));
      } catch {
        // Not a protocol message.
      }
    });
  });
  await page.addInitScript((value) => {
    localStorage.setItem("dan.v1", JSON.stringify(value));
  }, { ...saved, locale });
}

test("a closed shop covers the Orders board, and Open the shop clears it", async ({ page }) => {
  test.setTimeout(90_000);
  await standIn(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/shop/orders");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 45_000 });

  const overlay = page.getByTestId("closed-shop-overlay");
  await expect(overlay).toBeVisible();
  await expect(overlay.getByRole("heading", { name: "Shop is closed" })).toBeVisible();
  await expect(overlay).toContainText("Not currently operating. Open your shop to start taking orders.");
  await expect(page.getByTestId("closed-band")).toHaveCount(0);
  await expect(page.getByTestId("board-columns")).toBeVisible();

  // The board underneath does not take a press: Create order, at the left of
  // the top row (DAN-175), stays under the overlay.
  await expect(page.getByTestId("create-order")).toBeVisible();
  await page.getByTestId("create-order").scrollIntoViewIfNeeded();
  const blocked = await page.getByTestId("create-order").evaluate((node) => {
    const box = node.getBoundingClientRect();
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return Boolean(top?.closest("[data-testid='closed-shop-overlay']"));
  });
  expect(blocked).toBe(true);

  // The side menu stays reachable while the board is covered.
  await page.getByTestId("side-menu").getByRole("link", { name: /^Settings/ }).click();
  await expect(page).toHaveURL(/\/shop\/settings$/);
  await expect(page.getByTestId("closed-shop-overlay")).toHaveCount(0);
  await expect(page.getByTestId("closed-band")).toBeVisible();

  await page.getByTestId("side-menu").getByRole("link", { name: /^Orders/ }).click();
  await expect(page.getByTestId("closed-shop-overlay")).toBeVisible();
  await page.getByTestId("closed-shop-open").click();
  await expect(page.getByTestId("closed-shop-overlay")).toHaveCount(0);
  await expect(page.getByTestId("closed-band")).toHaveCount(0);
  await expect(page.getByTestId("open-switch-menu")).toHaveAttribute("data-open", "true");
});

test("the overlay covers the board with the menu collapsed, on a tablet, and on a phone", async ({ page }) => {
  test.setTimeout(90_000);
  await standIn(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/shop/orders");
  await expect(page.getByTestId("closed-shop-overlay")).toBeVisible({ timeout: 45_000 });

  await page.getByTestId("menu-toggle").click();
  await expect(page.getByTestId("side-menu")).toHaveAttribute("data-collapsed", "true");
  // The menu eases closed: it is measured once it has stopped, or the two boxes below are read a frame apart.
  let before = -1;
  await expect
    .poll(async () => {
      const width = (await page.getByTestId("side-menu").boundingBox())!.width;
      const stopped = width < 80 && width === before;
      before = width;
      return stopped;
    })
    .toBe(true);
  const overlay = page.getByTestId("closed-shop-overlay");
  const main = page.locator("#main");
  const [cover, area] = await Promise.all([overlay.boundingBox(), main.boundingBox()]);
  expect(cover!.x).toBeLessThanOrEqual(area!.x + 1);
  expect(cover!.y).toBeLessThanOrEqual(area!.y + 8);
  expect(cover!.x + cover!.width).toBeGreaterThanOrEqual(area!.x + area!.width - 1);
  expect(cover!.y + cover!.height).toBeGreaterThanOrEqual(area!.y + area!.height - 8);
  expect(cover!.width).toBeGreaterThan(area!.width - 2);

  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(overlay).toBeVisible();
  await expect(overlay.getByRole("heading", { name: "Shop is closed" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(overlay).toBeVisible();
  await expect(page.getByTestId("closed-shop-open")).toBeVisible();
  await expect(page.getByTestId("phone-menu-button")).toBeVisible();
  await page.getByTestId("phone-menu-button").click();
  await expect(page.getByTestId("open-switch-phone")).toHaveAttribute("data-open", "false");
});

test("the overlay reads in Traditional Chinese", async ({ page }) => {
  test.setTimeout(90_000);
  await standIn(page, "zh-Hant");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/shop/orders");
  const overlay = page.getByTestId("closed-shop-overlay");
  await expect(overlay).toBeVisible({ timeout: 45_000 });
  await expect(overlay.getByRole("heading", { name: "店舖未開門" })).toBeVisible();
  await expect(overlay).toContainText("暫時未運作，開啟店舖即可開始接單。");
  await expect(page.getByTestId("closed-shop-open")).toHaveText("開始接單");
});
