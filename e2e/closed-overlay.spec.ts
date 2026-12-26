import { expect, test, type Page } from "@playwright/test";
import { answerShop } from "./ai-fixture";
import { pressesWait } from "./cloud-shop";

/**
 * The closed shop on Orders, without a Dan cloud: the line above the board
 * while something is left to finish, and the cover when nothing is
 * (DAN-264). The shop's answers are stood in for here, as the assistant screens are (e2e/ai-assistant.spec.ts).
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

/** An order on the board, as the cloud gives it. */
const order = (number: number, status: string) => ({
  id: `order-${number}`,
  number,
  createdAt: "2026-12-19T11:40:00.000Z",
  source: "online",
  fulfilment: "collection",
  status,
  column: status,
  columnAt: "2026-12-19T11:40:00.000Z",
  columnRemap: false,
  customerName: "Ann",
  phone: "",
  address: "",
  notes: "",
  table: null,
  lines: [{ itemId: "item-23", number: 23, nameEn: "Salt and pepper chicken wings", nameZh: "椒鹽雞翼", qty: 1, unitPricePence: 780, kind: "item", components: [], options: [], addons: [] }],
  totalPence: 780,
  addons: [],
  payment: { method: "card", status: "paid" },
});

/** A bank transfer the shop has not seen arrive. */
const transfer = {
  id: "held-1",
  reference: "GD4K7",
  customerName: "Mei",
  phone: "",
  fulfilment: "collection",
  table: null,
  address: "",
  totalPence: 780,
  createdAt: "2026-12-19T11:50:00.000Z",
  expiresAt: "2026-12-20T11:50:00.000Z",
  lines: [{ number: 23, nameEn: "Salt and pepper chicken wings", nameZh: "椒鹽雞翼", qty: 1, unitPricePence: 780 }],
};

type Shop = { orders?: ReturnType<typeof order>[]; transfers?: (typeof transfer)[]; reason?: "owner" | "no_dashboard"; role?: "owner" | "demo"; /** How often the page has asked which transfers wait. */ asked?: number; /** Before the cloud says which transfers wait: what is waited for, or a refusal. */ before?: () => Promise<"answer" | "refuse">; /** What the cloud says when a transfer is marked Paid and it will not. */ refusesPaid?: string; /** Until then the cloud has not said that the set-up is finished: the splash stands over the page. */ setUp?: Promise<void>; /** Tells the page over the live channel that something changed: there once the page listens. */ tell?: (kind: string) => void };

async function standIn(page: Page, locale: "en" | "zh-Hant" = "en", shop: Shop = {}) {
  open = false;
  await pressesWait(page);
  const reason = shop.reason ?? "owner";
  await page.route("**/graphql", async (route) => {
    const body = route.request().postDataJSON() as { query?: string; variables?: Record<string, unknown> };
    const query = body.query ?? "";
    if (query.includes("setOpen")) {
      open = body.variables?.open === true;
      await route.fulfill({ json: { data: { setOpen: { open, reason: "owner", since: "2026-12-19T12:00:00.000Z" } } } });
      return;
    }
    if (query.includes("setup {")) await shop.setUp;
    if (query.includes("awaitingPayments")) {
      shop.asked = (shop.asked ?? 0) + 1;
      // As they were when it was asked, however late the answer.
      const transfers = shop.transfers ?? [];
      if ((await shop.before?.()) === "refuse") {
        await route.fulfill({ json: { errors: [{ message: "The Dan cloud could not do that. Try again later.", extensions: { code: "internal" } }] } });
        return;
      }
      await route.fulfill({ json: { data: { awaitingPayments: transfers } } });
      return;
    }
    if (query.includes("markBankTransferPaid")) {
      if (shop.refusesPaid) {
        await route.fulfill({ json: { errors: [{ message: shop.refusesPaid, extensions: { code: "conflict" } }] } });
        return;
      }
      shop.transfers = [];
      await route.fulfill({ json: { data: { markBankTransferPaid: { id: transfer.id } } } });
      return;
    }
    if (query.includes("orderHistory")) {
      await route.fulfill({ json: { data: { orderHistory: { orders: shop.orders ?? [], next: null } } } });
      return;
    }
    const data = answerShop(query, body.variables, "PRO");
    if (data && query.includes("orderingSettings")) {
      const ordering = (data as { orderingSettings: { settings: { payments: Record<string, object> } } }).orderingSettings;
      const { settings } = ordering;
      const collection = { ...settings.payments.collection, bankTransfer: Boolean(shop.transfers) };
      await route.fulfill({
        json: {
          data: {
            ...data,
            orderingSettings: { ...ordering, settings: { ...settings, bankTransfer: Boolean(shop.transfers), payments: { ...settings.payments, collection } } },
            opening: { open, reason, since: open ? null : "2026-12-19T12:00:00.000Z" },
          },
        },
      });
      return;
    }
    if (data && "orders" in data) {
      await route.fulfill({ json: { data: { ...data, orders: shop.orders ?? [] } } });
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
        const parsed = JSON.parse(text) as { type?: string; id?: string; payload?: { query?: string } };
        if (parsed.type === "connection_init") socket.send(JSON.stringify({ type: "connection_ack" }));
        if (parsed.type === "subscribe" && parsed.payload?.query?.includes("shopEvents")) {
          shop.tell = (kind) => socket.send(JSON.stringify({ id: parsed.id, type: "next", payload: { data: { shopEvents: { kind, order: null } } } }));
        }
      } catch {
        // Not a protocol message.
      }
    });
  });
  await page.addInitScript((value) => {
    localStorage.setItem("dan.v1", JSON.stringify(value));
  }, { ...saved, locale, session: { ...saved.session, staff: { ...saved.session.staff, role: shop.role ?? "owner" } } });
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

  // The board underneath does not take a press.
  const covered = (testId: string) =>
    page.getByTestId(testId).evaluate((node) => {
      const box = node.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + 8);
      return Boolean(top?.closest("[data-testid='closed-shop-overlay']"));
    });
  expect(await covered("board-columns")).toBe(true);
  // Create order and the List do (DAN-264). The list has no cover: the line above it says that the shop is closed.
  expect(await covered("create-order")).toBe(false);
  await expect(page.getByTestId("closed-line")).toHaveCount(0);
  await page.getByTestId("orders-layout-list").click();
  await expect(overlay).toHaveCount(0);
  await expect(page.getByTestId("closed-line-says")).toHaveText("Closed to new orders.");
  await page.getByTestId("orders-layout-board").click();
  await expect(overlay).toBeVisible();
  await page.getByTestId("create-order").click();
  await expect(page).toHaveURL(/\/shop\/orders\/new$/);
  await page.getByTestId("till-back").click();
  await expect(overlay).toBeVisible();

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

test("late at night, whoever opens a shop that sells food reads that it may need a licence (DAN-288)", async ({ page }) => {
  test.setTimeout(90_000);
  const says = "Selling hot food or hot drink between 11pm and 5am may need a licence, for delivery too. In Scotland this covers any food. Ask your council.";
  const late = page.getByTestId("late-food");
  // A minute to ten in the UK, by this device's clock: not yet.
  await page.clock.install({ time: new Date("2026-12-25T21:59:00Z") });
  await standIn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/shop/orders");
  const overlay = page.getByTestId("closed-shop-overlay");
  await expect(overlay).toBeVisible({ timeout: 45_000 });
  await expect(late).toHaveCount(0);
  // Ten o'clock comes while the page is open.
  await page.clock.fastForward("02:00");
  await expect(overlay.getByTestId("late-food")).toHaveText(says);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  // Beside every other button that opens the shop: over the list, and on the other pages. In Settings under the switch too.
  await page.getByTestId("orders-layout-list").click();
  await expect(page.getByTestId("closed-line").getByTestId("late-food")).toHaveText(says);
  await page.goto("/shop/settings/ordering");
  await expect(page.getByTestId("closed-band").getByTestId("late-food")).toHaveText(says);
  await expect(page.getByTestId("open-switch-settings").getByTestId("late-food")).toHaveText(says);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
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
  // From under the top row, which stays clear (DAN-264), to the foot of the page.
  const row = (await page.getByTestId("create-order").boundingBox())!;
  expect(cover!.y).toBeGreaterThanOrEqual(row.y + row.height);
  expect(cover!.y).toBeLessThanOrEqual(row.y + row.height + 24);
  expect(cover!.x + cover!.width).toBeGreaterThanOrEqual(area!.x + area!.width - 1);
  expect(cover!.y + cover!.height).toBeGreaterThanOrEqual(area!.y + area!.height - 8);
  expect(cover!.width).toBeGreaterThan(area!.width - 2);

  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(overlay).toBeVisible();
  await expect(overlay.getByRole("heading", { name: "Shop is closed" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(overlay).toBeVisible();
  await expect(page.getByTestId("closed-shop-open")).toBeVisible();
  await expect(page.getByTestId("create-order-fab")).toBeVisible();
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

test("orders still to finish keep the board clear, under one line with Open the shop beside it", async ({ page }) => {
  test.setTimeout(90_000);
  await standIn(page, "en", { orders: [order(1, "new"), order(2, "preparing"), order(3, "completed")] });
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/shop/orders");
  const line = page.getByTestId("closed-line");
  await expect(line.getByTestId("closed-line-says")).toHaveText("Closed to new orders. 2 orders still to finish.", { timeout: 45_000 });
  // The owner closed it: nothing about Dan closing it.
  await expect(line.getByTestId("closed-why")).toHaveCount(0);
  await expect(page.getByTestId("closed-shop-overlay")).toHaveCount(0);
  await expect(page.getByTestId("closed-band")).toHaveCount(0);
  // Every press reaches what it is meant for: a trial click fails on something covered or inert.
  await page.locator('article[data-order-id="order-1"]').getByRole("button", { name: "Accept", exact: true }).click({ trial: true });
  await page.locator('article[data-order-id="order-2"]').getByRole("button", { name: "Ready", exact: true }).click({ trial: true });
  await page.getByTestId("create-order").click({ trial: true });

  // On the smallest phone nothing goes out over the side, and Create order is there.
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(line).toBeVisible();
  await expect(page.getByTestId("create-order-fab")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect((await line.getByTestId("closed-line-open").boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await line.getByTestId("closed-line-open").click();
  await expect(line).toHaveCount(0);
  await expect(page.getByTestId("closed-shop-overlay")).toHaveCount(0);
});

test("a bank transfer that waits keeps the cover away until it is answered", async ({ page }) => {
  test.setTimeout(90_000);
  await standIn(page, "en", { transfers: [transfer] });
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/shop/orders");
  await expect(page.getByTestId("closed-line-says")).toHaveText("Closed to new orders. 1 bank transfer still to check.", { timeout: 45_000 });
  await expect(page.getByTestId("closed-shop-overlay")).toHaveCount(0);
  await page.getByTestId("awaiting-transfer").getByRole("button", { name: "Paid", exact: true }).click();
  await expect(page.getByTestId("closed-shop-overlay")).toBeVisible();
  await expect(page.getByTestId("closed-line")).toHaveCount(0);
});

test("the cloud is asked which transfers wait once, then every 10 seconds, and after one is answered (DAN-211)", async ({ page }) => {
  test.setTimeout(90_000);
  const shop: Shop = { orders: [order(1, "new")], transfers: [transfer] };
  await standIn(page, "en", shop);
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/shop/orders");
  await expect(page.getByTestId("awaiting-transfer")).toBeVisible({ timeout: 45_000 });
  // Counted from the first look seen: a development server starts it twice at mount.
  const first = shop.asked!;
  await page.waitForTimeout(5_000);
  expect(shop.asked).toBe(first);
  await expect.poll(() => shop.asked, { timeout: 8_000 }).toBe(first + 1);
  // Answered: asked again at once, not at the next look.
  await page.getByTestId("awaiting-transfer").getByRole("button", { name: "Paid", exact: true }).click();
  await expect(page.getByTestId("awaiting-transfers")).toHaveCount(0);
  await expect.poll(() => shop.asked, { timeout: 3_000 }).toBe(first + 2);
  await page.waitForTimeout(3_000);
  expect(shop.asked).toBe(first + 2);
});

/** The list is on the page, and its next look is on its way with the answer held back. */
async function heldLook(page: Page, shop: Shop) {
  await standIn(page, "en", shop);
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/shop/orders");
  await expect(page.getByTestId("awaiting-transfer")).toBeVisible({ timeout: 45_000 });
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  const seen = shop.asked!;
  shop.before = () => held.then(() => "answer" as const);
  await expect.poll(() => shop.asked, { timeout: 15_000 }).toBe(seen + 1);
  // Only that look is slow.
  shop.before = undefined;
  return answer;
}

test("a look asked before a transfer was marked Paid does not put it back when its answer comes late (DAN-211)", async ({ page }) => {
  test.setTimeout(90_000);
  const late = await heldLook(page, { orders: [order(1, "new")], transfers: [transfer] });
  await page.getByTestId("awaiting-transfer").getByRole("button", { name: "Paid", exact: true }).click();
  await expect(page.getByTestId("closed-line-says")).toHaveText("Closed to new orders. 1 order still to finish.");
  await expect(page.getByTestId("awaiting-transfers")).toHaveCount(0);
  late();
  await page.waitForTimeout(1_500);
  await expect(page.getByTestId("awaiting-transfers")).toHaveCount(0);
  await expect(page.getByTestId("closed-line-says")).toHaveText("Closed to new orders. 1 order still to finish.");
});

test("on a line where every answer takes longer than the time between two looks, the transfers still come, and Paid still takes one away (DAN-272)", async ({ page }) => {
  test.setTimeout(120_000);
  const shop: Shop = { orders: [order(1, "new")], transfers: [transfer] };
  shop.before = async () => {
    await new Promise((resolve) => setTimeout(resolve, 12_000));
    return "answer";
  };
  await standIn(page, "en", shop);
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/shop/orders");
  // The second look has begun by the time the first one is answered.
  await expect(page.getByTestId("awaiting-transfer")).toBeVisible({ timeout: 45_000 });
  expect(shop.asked).toBeGreaterThanOrEqual(2);
  await page.getByTestId("awaiting-transfer").getByRole("button", { name: "Paid", exact: true }).click();
  await expect(page.getByTestId("awaiting-transfers")).toHaveCount(0);
  // The looks that were on their way as Paid was pressed answer now, with the transfer still on them.
  await page.waitForTimeout(14_000);
  await expect(page.getByTestId("awaiting-transfers")).toHaveCount(0);
});

test("nor does it wipe why Paid was refused (DAN-211)", async ({ page }) => {
  test.setTimeout(90_000);
  const why = "That transfer is being answered on another device.";
  const late = await heldLook(page, { transfers: [transfer], refusesPaid: why });
  await page.getByTestId("awaiting-transfer").getByRole("button", { name: "Paid", exact: true }).click();
  const said = page.getByTestId("awaiting-transfers").getByRole("alert");
  await expect(said).toHaveText(why);
  late();
  await page.waitForTimeout(1_500);
  await expect(said).toHaveText(why);
});

test("Dan closed the shop: the line says when and why, and so does the cover", async ({ page }) => {
  test.setTimeout(90_000);
  const shop: Shop = { orders: [order(1, "ready")], transfers: [transfer], reason: "no_dashboard" };
  // It was closed today: of another day the line would name the day too.
  await page.clock.setSystemTime("2026-12-19T12:30:00.000Z");
  await standIn(page, "zh-Hant", shop);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/shop/orders");
  const line = page.getByTestId("closed-line");
  await expect(line.getByTestId("closed-line-says")).toHaveText("已停止接單。還有 1 張單未完成。還有 1 筆銀行轉賬待核對。", { timeout: 45_000 });
  await expect(line.getByTestId("closed-why")).toHaveText("由於 5 分鐘內沒有打開任何管理介面，Dan 於 12:00 暫停了接單。");
  await expect(line.getByTestId("closed-line-open")).toHaveText("開始接單");

  // Nothing left: the same sentence on the card.
  shop.orders = [];
  shop.transfers = [];
  await page.reload();
  const cover = page.getByTestId("closed-shop-overlay");
  await expect(cover.getByTestId("closed-why")).toHaveText("由於 5 分鐘內沒有打開任何管理介面，Dan 於 12:00 暫停了接單。");
});

test("a demo's visitor reads the line, without the button", async ({ page }) => {
  test.setTimeout(90_000);
  await standIn(page, "en", { orders: [order(1, "preparing")], role: "demo" });
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/shop/orders");
  // The visitor's own samples are on the board beside it.
  await expect(page.getByTestId("closed-line-says")).toHaveText(/^Closed to new orders\. \d+ orders? still to finish\.$/, { timeout: 45_000 });
  await expect(page.getByTestId("closed-line-open")).toHaveCount(0);
  await expect(page.getByTestId("closed-shop-overlay")).toHaveCount(0);
});

/** Every state of the line and the cover the page has drawn, from its first frame on: under the splash nothing is drawn. */
const watch = (page: Page) =>
  page.addInitScript(() => {
    const seen: string[] = [];
    const look = () => {
      const now = ["closed-line", "closed-shop-overlay"].filter((id) => document.querySelector(`[data-testid="${id}"]`)?.checkVisibility()).join("+") || "neither";
      if (seen.at(-1) !== now) seen.push(now);
      return seen;
    };
    // Looked at once more when it is asked: the frame the test has just seen may not have been written down yet.
    Object.defineProperty(window, "__seen", { get: look });
    const frame = () => {
      look();
      requestAnimationFrame(frame);
    };
    frame();
  });
const seen = (page: Page) => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);

test("transfers the cloud could not tell about are not none: the line, not the cover, until it answers (DAN-211)", async ({ page }) => {
  test.setTimeout(90_000);
  let refuse = true;
  await standIn(page, "en", { transfers: [], before: async () => (refuse ? "refuse" : "answer") });
  await watch(page);
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/shop/orders");
  await expect(page.getByTestId("closed-line-says")).toHaveText("Closed to new orders.", { timeout: 45_000 });
  await expect(page.getByTestId("closed-line-open")).toBeEnabled();
  // Nor does the card say that 0 wait: one line, without a number (text 65).
  await expect(page.getByTestId("awaiting-transfers")).toHaveText("Dan cannot check for bank transfers right now. It tries again every 10 seconds.");
  await page.waitForTimeout(1_500);
  expect(await seen(page)).toEqual(["neither", "closed-line"]);
  // At its next look the cloud answers, and nothing waits.
  refuse = false;
  await expect(page.getByTestId("closed-shop-overlay")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("closed-line")).toHaveCount(0);
});

test("a check that fails shows no card when the last one found no transfer, and leaves one that waits where it is (DAN-211, text 65)", async ({ page }) => {
  test.setTimeout(120_000);
  let refuse = false;
  const shop: Shop = { orders: [order(1, "new")], transfers: [], before: async () => (refuse ? "refuse" : "answer") };
  await standIn(page, "zh-Hant", shop);
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/shop/orders");
  await expect.poll(() => shop.asked ?? 0, { timeout: 45_000 }).toBeGreaterThanOrEqual(1);
  await expect(page.locator("article").filter({ visible: true }).first()).toBeVisible();
  refuse = true;
  const before = shop.asked!;
  await expect.poll(() => shop.asked, { timeout: 30_000 }).toBeGreaterThanOrEqual(before + 2);
  await page.waitForTimeout(1_000);
  await expect(page.getByTestId("awaiting-transfers")).toHaveCount(0);

  // One waits, and then the check fails: it stays, with what was last known.
  refuse = false;
  shop.transfers = [transfer];
  await expect(page.getByTestId("awaiting-transfer")).toBeVisible({ timeout: 15_000 });
  refuse = true;
  await expect(page.getByTestId("awaiting-transfers").getByRole("alert")).toHaveText("Dan 暫時未能查看銀行轉賬，每 10 秒會再試一次。", { timeout: 15_000 });
  await expect(page.getByTestId("awaiting-transfer")).toBeVisible();
});

test("a slow answer about transfers leaves the line with its button, not nothing; the usual quick one shows no line before the cover (DAN-211)", async ({ page }) => {
  test.setTimeout(90_000);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  const shop: Shop = { transfers: [], before: () => held.then(() => "answer" as const) };
  await standIn(page, "en", shop);
  await watch(page);
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/shop/orders");
  await expect(page.getByTestId("board-columns").filter({ visible: true })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("closed-line-says")).toHaveText("Closed to new orders.", { timeout: 2_500 });
  await expect(page.getByTestId("closed-line-open")).toBeEnabled();
  await expect(page.getByTestId("closed-shop-overlay")).toHaveCount(0);
  answer();
  await expect(page.getByTestId("closed-shop-overlay")).toBeVisible();
  await expect(page.getByTestId("closed-line")).toHaveCount(0);

  shop.before = async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return "answer";
  };
  await page.reload();
  await expect(page.getByTestId("closed-shop-overlay")).toBeVisible();
  expect(await seen(page)).toEqual(["neither", "closed-shop-overlay"]);
});

test("the cover stays while bank transfers are switched on at another device: it does not go and come back (DAN-264)", async ({ page }) => {
  test.setTimeout(90_000);
  const shop: Shop = {
    before: async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      return "answer";
    },
  };
  await standIn(page, "en", shop);
  await watch(page);
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/shop/orders");
  await expect(page.getByTestId("closed-shop-open")).toBeEnabled({ timeout: 45_000 });
  // From here the shop takes transfers, and none waits.
  shop.transfers = [];
  await expect.poll(() => Boolean(shop.tell)).toBe(true);
  shop.tell!("settings");
  await page.waitForTimeout(2_500);
  expect(await seen(page)).toEqual(["neither", "closed-shop-overlay"]);
});

test("nothing is drawn, under the splash either, from a shop whose transfers are not known yet (DAN-264)", async ({ page }) => {
  test.setTimeout(90_000);
  let setUp = () => {};
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await standIn(page, "en", { transfers: [], setUp: new Promise<void>((resolve) => (setUp = resolve)), before: () => held.then(() => "answer" as const) });
  // In the page at all, seen or not.
  await page.addInitScript(() => {
    const found = { cover: false };
    Object.defineProperty(window, "__cover", { value: found });
    const frame = () => {
      if (document.querySelector('[data-testid="closed-shop-overlay"]')) found.cover = true;
      requestAnimationFrame(frame);
    };
    frame();
  });
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/shop/orders");
  await expect(page.getByTestId("board-columns")).toBeAttached({ timeout: 45_000 });
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => (window as unknown as { __cover: { cover: boolean } }).__cover.cover)).toBe(false);
  setUp();
  answer();
  await expect(page.getByTestId("closed-shop-overlay")).toBeVisible();
});

test("the cover that comes in the middle of work takes the focus on its card: Enter pressed again does not open the shop (DAN-211)", async ({ page }) => {
  test.setTimeout(90_000);
  await standIn(page, "en", { transfers: [transfer] });
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/shop/orders");
  await page.getByTestId("awaiting-transfer").getByRole("button", { name: "Paid", exact: true }).focus({ timeout: 45_000 });
  await page.keyboard.press("Enter");
  const cover = page.getByTestId("closed-shop-overlay");
  // A screen reader reads the card, named by its title, as the focus comes to it.
  await expect(cover.getByRole("alertdialog", { name: "Shop is closed" })).toBeFocused();
  await expect(page.getByTestId("closed-shop-open")).toBeEnabled();
  await page.waitForTimeout(500);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  await expect(cover).toBeVisible();
  expect(open).toBe(false);
  // On purpose, it is one Tab away.
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("closed-shop-open")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(cover).toHaveCount(0);
  expect(open).toBe(true);
});
