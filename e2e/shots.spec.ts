import { FEATURES } from "../src/lib/features";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  cloudGraphql,
  cloudShopOn,
  cloudShopSkip,
  counterOrder,
  customerOrder,
  goldenDragonMenu,
  makeCloudShop,
  moveTo,
  nameShop,
  openAsOwner,
  openAsVisitor,
  paidCardOrder,
  sample,
  tableOrder,
  tableService,
  type CloudShop,
} from "./cloud-shop";
import { addDish, backToOrders, openTill, placeOrder } from "./create-order";

/*
 * The README's pictures (docs/screenshots). The owner's screens are taken on
 * a shop of this spec's own in a local Dan cloud (e2e/cloud-shop.ts), named
 * Golden Dragon and given that demo's whole menu and a few orders; the demo
 * picker and a visitor's board on the cloud's demo shops (DAN-111).
 */
test.skip(!cloudShopOn, cloudShopSkip);

const out = "docs/screenshots";

/** Golden Dragon's tables: Inside, Outside and the bar. */
const FLOOR = {
  areas: [
    { id: "inside", name: "Inside" },
    { id: "outside", name: "Outside" },
    { id: "bar", name: "Bar" },
  ],
  tables: [
    ...["1", "2", "3", "4", "5", "6", "7", "8"].map((name) => ({ id: `t${name}`, name, areaId: "inside" })),
    ...["9", "10", "11", "12"].map((name) => ({ id: `t${name}`, name, areaId: "outside" })),
    ...["B1", "B2", "B3"].map((name) => ({ id: `t${name}`, name, areaId: "bar" })),
  ],
};

/** The board's pictures are wide enough for To pay and Paid side by side (DAN-121). */
const BOARD = { width: 1536, height: 960 };

/**
 * A picture once nothing on the page is still moving: the page's crossfade,
 * cards arriving and the counts rolling. Reduced motion (set below) makes
 * them near instant; this waits out whatever is left.
 */
async function shot(page: Page, name: string) {
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"));
  await page.screenshot({ path: `${out}/${name}.png` });
}

/** A shop that looks like a working one: Golden Dragon's menu, and orders in every column. */
async function showcase(request: APIRequestContext): Promise<CloudShop> {
  const shop = await makeCloudShop(request, "shots");
  await nameShop(request, shop, "Golden Dragon", "金龍");
  await goldenDragonMenu(request, shop);
  // Collected, ready and being prepared, taken at the counter.
  const collected = await counterOrder(request, shop, { name: "Ann Hill", lines: [{ number: 80, qty: 2 }] });
  await moveTo(request, shop, collected.id, "completed");
  const ready = await counterOrder(request, shop, { name: "Mr Lee", lines: [{ number: 1, qty: 1 }, { number: 81, qty: 1 }] });
  await moveTo(request, shop, ready.id, "ready");
  await counterOrder(request, shop, { name: "Sam", lines: [{ number: 42, qty: 1 }, { number: 80, qty: 1 }], pay: "later" });
  // New, from the ordering site: one paid by card, two to pay at the shop.
  await paidCardOrder(request, shop, "Tom Bradley", [
    { number: 42, qty: 1 },
    { number: 81, qty: 1 },
    { number: 2, qty: 1 },
  ]);
  await customerOrder(request, shop.address, { name: "Mrs Wong", lines: [{ number: 3, qty: 2 }] });
  await customerOrder(request, shop.address, { name: "Aisha Khan", lines: [{ number: 1, qty: 1 }, { number: 80, qty: 1 }] });
  return shop;
}

test("capture the sign-in page, the demo picker and the counter", async ({ page }) => {
  test.setTimeout(240_000);
  // The README shows each screen as it rests, never caught mid-fade.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
  await shot(page, "sign-in");

  // Try the demo: the cloud's demo shops, then one of them as its visitor (DAN-111).
  await page.getByTestId("demo-button").filter({ visible: true }).click();
  await expect(page.locator('[data-testid="demo-shop"]').first()).toBeVisible();
  await shot(page, "demos");
  await page.setViewportSize(BOARD);
  await openAsVisitor(page, "golden-dragon");
  for (const n of [1, 2, 3, 4] as const) await expect(sample(page, n)).toBeVisible();
  await shot(page, "visitor");

  // The owner's own shop.
  const shop = await showcase(page.request);
  await openAsOwner(page, shop);
  await expect(page.locator("section[data-column='new'] article").filter({ visible: true })).toHaveCount(3);
  for (const column of ["preparing", "ready", "completed"]) await expect(page.locator(`section[data-column='${column}'] article`).filter({ visible: true })).toHaveCount(1);
  await shot(page, "orders");
  await page.setViewportSize({ width: 1280, height: 900 });

  // The same orders as a list, then one order on its own page with a change waiting to be saved.
  await page.getByTestId("orders-layout-list").filter({ visible: true }).click();
  await expect(page.getByTestId("list-row").first()).toBeVisible();
  await shot(page, "orders-list");
  await page.getByTestId("orders-layout-board").filter({ visible: true }).click();
  await page.locator("section[data-column='new'] article", { hasText: "Tom Bradley" }).filter({ visible: true }).getByTestId("docket-edit").click();
  // What is on the order is a section of its own on the order's page (DAN-77).
  const screen = page.getByTestId("order-screen").filter({ visible: true });
  await screen.getByTestId("order-open-items").click();
  const editor = screen.getByTestId("order-editor");
  await editor.locator('[data-testid="edit-line"][data-number="42"]').getByRole("button", { name: "Remove" }).click();
  await editor.getByTestId("edit-add-search").fill("81");
  await editor.getByTestId("edit-add-dish").first().click();
  await expect(editor.getByTestId("paid-difference")).toBeVisible();
  await shot(page, "order");
  await editor.getByRole("button", { name: "Undo" }).click();

  // Create order: picked from the menu.
  await page.getByRole("link", { name: /^Orders/ }).first().click();
  await page.getByTestId("create-order").filter({ visible: true }).click();
  // New order is one till screen: the menu's tiles on the left, the order on the right (DAN-82).
  const picker = page.getByTestId("menu-picker").filter({ visible: true });
  await picker.locator('[data-number="1"]').click();
  await picker.locator('[data-number="3"]').click();
  await picker.locator('[data-number="3"]').click();
  const order = page.getByTestId("till-order").filter({ visible: true });
  await expect(order.locator('[data-testid="slip-line"][data-number="3"]').getByTestId("slip-qty")).toHaveText("2");
  await shot(page, "create-order");
  await page.reload();

  // The till screen has no side menu (DAN-82): back to the orders first.
  await backToOrders(page);
  await openTill(page);
  await addDish(page, 42);
  await addDish(page, 80);
  await expect(page.getByText("Crispy chilli beef").first()).toBeVisible();
  // Tapping 80 scrolled the menu down: back to the top, so the picture shows the whole screen.
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "till");
  // Saying whether it is paid sends it (DAN-75, DAN-91).
  await placeOrder(page);
  // View ticket opens the order's own page (DAN-93): there is no ticket to shoot.
  await page.getByRole("link", { name: "View ticket" }).filter({ visible: true }).click();
  await expect(page.getByTestId("order-screen").filter({ visible: true })).toBeVisible();

  await page.getByRole("link", { name: /^Menu/ }).first().click();
  await expect(page.getByRole("heading", { name: "Menu" }).filter({ visible: true })).toBeVisible();
  await page.getByRole("button", { name: /Chicken/ }).first().click();
  await expect(page.getByText("Chicken with mushrooms").filter({ visible: true }).first()).toBeVisible();
  await shot(page, "menu");

  if (FEATURES.stamps) {
    await page.getByRole("link", { name: /^Stamps/ }).click();
    await expect(page.getByRole("heading", { name: "Stamp cards" })).toBeVisible();
    await shot(page, "stamps");
  }

  await page.getByRole("link", { name: /^Sales/ }).first().click();
  await expect(page.getByText("Takings").filter({ visible: true }).first()).toBeVisible();
  await shot(page, "sales");

  // The floor plan (DAN-81): table service on, the tables in their areas, orders at a few, and one table's menu open.
  await tableService(page.request, shop);
  await cloudGraphql(page.request, "mutation($p: FloorPlanInput!) { saveFloorPlan(plan: $p) { areas { id } } }", { p: FLOOR }, shop.token);
  await tableOrder(page.request, shop, "2", "later", [{ number: 1, qty: 1 }, { number: 42, qty: 2 }, { number: 81, qty: 2 }]);
  await tableOrder(page.request, shop, "2", "later", [{ number: 3, qty: 1 }]);
  await tableOrder(page.request, shop, "4", "paid", [{ number: 2, qty: 2 }, { number: 80, qty: 2 }]);
  await tableOrder(page.request, shop, "10", "later", [{ number: 42, qty: 1 }, { number: 81, qty: 1 }]);
  await page.reload();
  await page.getByRole("link", { name: /^Floor plan/ }).first().click();
  await expect(page.locator('[data-testid="floor-table"][data-busy="true"]')).toHaveCount(3);
  await page.locator('[data-testid="floor-table"][data-table="2"]').click();
  await expect(page.getByTestId("floor-menu")).toBeVisible();
  await shot(page, "floor-plan");
  await page.keyboard.press("Escape");
  // The dashboard is always in Dan's look: there are no themes to capture (DAN-92).

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/shop/orders");
  await expect(page.getByRole("heading", { name: "Orders" }).filter({ visible: true })).toBeVisible();
  await shot(page, "orders-phone");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/");
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
  await shot(page, "sign-in-phone");
});
