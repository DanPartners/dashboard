import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { cloudGraphql, cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, tableOrder, tableService, type CloudShop } from "./cloud-shop";

/*
 * The floor plan layout (DAN-155): the owner lays out each room by dragging
 * tables and room pieces, pulling their edges, and tapping them for their
 * name or label, shape, copy and delete. Pieces snap to each other while
 * Snap is on. Saved in the Dan cloud, the live view draws the same room.
 * Tablets and computers lay out; a phone only shows the room. Several can be
 * picked at once (DAN-156): a box on the floor or Shift and a click, then
 * moved together, lined up, spaced evenly or deleted. Against the shop's
 * local Dan cloud.
 *
 * DAN_PICTURES=<folder> also saves pictures of each step there.
 */
test.skip(!cloudShopOn, cloudShopSkip);

const pictures = process.env.DAN_PICTURES ?? "";

async function picture(page: Page, name: string) {
  if (!pictures) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${pictures}/${name}.png` });
}

const PLAN = {
  areas: [
    { id: "inside", name: "Inside" },
    { id: "outside", name: "Outside" },
  ],
  tables: [...["1", "2", "3", "4"].map((name) => ({ id: `t${name}`, name, areaId: "inside" })), { id: "t5", name: "5", areaId: "outside" }],
};

async function shopWithTables(page: Page, label: string, plan: Record<string, unknown> = PLAN): Promise<CloudShop> {
  const shop = await makeCloudShop(page.request, label);
  await tableService(page.request, shop);
  await cloudGraphql(page.request, "mutation($p: FloorPlanInput!) { saveFloorPlan(plan: $p) { areas { id } } }", { p: plan }, shop.token);
  await openAsOwner(page, shop);
  await page.goto("/shop/floor");
  await expect(page.getByTestId("floor-canvas")).toBeVisible();
  return shop;
}

async function ownerPage(browser: Browser, options: Parameters<Browser["newContext"]>[0]): Promise<Page> {
  const context = await browser.newContext(options);
  return context.newPage();
}

const item = (page: Page, name: string) => page.locator(`[data-testid="floor-layout-item"][data-name="${name}"]`);
const pieces = (page: Page) => page.locator('[data-testid="floor-layout-item"][data-kind="piece"]');
const units = async (where: Locator) => ({
  x: Number(await where.getAttribute("data-x")),
  y: Number(await where.getAttribute("data-y")),
  width: Number(await where.getAttribute("data-width")),
  length: Number(await where.getAttribute("data-length")),
});
const box = async (where: Locator) => (await where.boundingBox())!;
const share = (value: number, whole: number) => `${Number(((value / whole) * 100).toFixed(4))}%`;

/** A mouse drag from one point to another, with `during` run before letting go. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, during?: () => Promise<void>) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y + 8, { steps: 2 });
  await page.mouse.move(to.x, to.y, { steps: 10 });
  if (during) await during();
  await page.mouse.up();
}

/** Where to grab a table so its left edge lands `offset` pixels right of `edge`, low in the room. */
async function besideLeftEdge(page: Page, moving: Locator, edge: number, offset: number) {
  const start = await box(moving);
  const room = await box(page.getByTestId("floor-layout-room"));
  const from = { x: start.x + start.width / 2, y: start.y + start.height / 2 };
  const to = { x: edge + offset + start.width / 2, y: room.y + room.height - start.height / 2 - 12 };
  return { from, to };
}

test("the owner lays out a room: drag with snapping, resize, round, a labelled piece, undo, save, cancel", async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await ownerPage(browser, { viewport: { width: 1280, height: 900 } });
  await shopWithTables(page, "layout");

  await page.getByTestId("floor-layout").click();
  const editor = page.getByTestId("floor-layout-editor");
  await expect(editor).toBeVisible();
  await expect(page.getByTestId("floor-layout-room")).toHaveAttribute("data-area", "inside");
  await expect(page.getByTestId("floor-layout-snap")).toHaveAttribute("aria-checked", "true");

  // Table 1 dragged so its left edge comes 2 pixels off table 2's: it snaps to it, with a guide.
  const two = await units(item(page, "2"));
  const twoBox = await box(item(page, "2"));
  const path = await besideLeftEdge(page, item(page, "1"), twoBox.x, 2);
  await drag(page, path.from, path.to, async () => {
    await expect(page.getByTestId("floor-layout-guide").first()).toBeAttached();
    await picture(page, "floor-layout-drag");
  });
  await expect(page.getByTestId("floor-layout-guide")).toHaveCount(0);
  expect((await units(item(page, "1"))).x).toBe(two.x);

  // Pulling its right edge makes it wider.
  const before = await units(item(page, "1"));
  const east = await box(page.locator('[data-testid="floor-layout-handle"][data-handle="e"]'));
  await drag(page, { x: east.x + east.width / 2, y: east.y + east.height / 2 }, { x: east.x + east.width / 2 + 40, y: east.y + east.height / 2 });
  expect((await units(item(page, "1"))).width).toBeGreaterThan(before.width);

  // A tap opens its menu: Round.
  await item(page, "1").click();
  await expect(page.getByTestId("floor-layout-menu")).toBeVisible();
  await page.getByTestId("floor-layout-round").click();
  await expect(item(page, "1")).toHaveAttribute("data-round", "true");

  // A piece, labelled Bar from the picks. Undo takes the label off, then the piece.
  await page.getByTestId("floor-layout-add-piece").click();
  await expect(pieces(page)).toHaveCount(1);
  await page.locator('[data-testid="floor-layout-label-pick"][data-label="Bar"]').click();
  await expect(pieces(page)).toHaveAttribute("data-label", "Bar");
  await page.getByTestId("floor-layout-undo").click();
  await expect(pieces(page)).toHaveAttribute("data-label", "");
  await page.getByTestId("floor-layout-undo").click();
  await expect(pieces(page)).toHaveCount(0);
  await page.getByTestId("floor-layout-add-piece").click();
  await page.locator('[data-testid="floor-layout-label-pick"][data-label="Bar"]').click();
  await expect(pieces(page)).toHaveAttribute("data-label", "Bar");

  // A table's name follows the cloud's rules.
  await item(page, "4").click();
  await page.getByTestId("floor-layout-name").fill("2");
  await page.getByTestId("floor-layout-name").press("Enter");
  await expect(page.getByTestId("floor-layout-name-error")).toHaveText("Another table has this name.");
  await page.getByTestId("floor-layout-name").fill("Window");
  await page.getByTestId("floor-layout-name").press("Enter");
  await expect(item(page, "Window")).toHaveCount(1);

  // Snap off: the same kind of drag lands just off the edge.
  await page.getByTestId("floor-layout-snap").click();
  await expect(page.getByTestId("floor-layout-snap")).toHaveAttribute("aria-checked", "false");
  const free = await besideLeftEdge(page, item(page, "3"), twoBox.x, 3);
  await drag(page, free.from, { x: free.to.x, y: free.to.y - 140 });
  expect((await units(item(page, "3"))).x).not.toBe(two.x);
  await picture(page, "floor-layout-editor");

  // Save: the live view draws the same room, after a reload too.
  const one = await units(item(page, "1"));
  await page.getByTestId("floor-layout-save").click();
  await expect(editor).toHaveCount(0);
  // Once saved, the page takes back the step that Back would have asked at (src/components/leave-guard.tsx): a reload in that same moment is dropped by the browser.
  await expect.poll(() => page.evaluate(() => Boolean((history.state as { danHeld?: boolean } | null)?.danHeld))).toBe(false);
  await page.reload();
  const tile = page.locator('[data-testid="floor-table"][data-table="1"]');
  await expect(tile).toHaveAttribute("data-shape", "round");
  const style = (await tile.getAttribute("style")) ?? "";
  expect(style).toContain(`left: ${share(one.x, 1600)}`);
  expect(style).toContain(`top: ${share(one.y, 1000)}`);
  expect(style).toContain(`width: ${share(one.width, 1600)}`);
  await expect(page.locator('[data-testid="floor-piece"][data-label="Bar"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="floor-table"][data-table="Window"]')).toHaveCount(1);
  await picture(page, "floor-layout-live");

  // Moved and cancelled: it asks first, and the room stays as saved.
  await page.getByTestId("floor-layout").click();
  const moving = await box(item(page, "2"));
  await drag(page, { x: moving.x + moving.width / 2, y: moving.y + moving.height / 2 }, { x: moving.x + moving.width / 2 + 60, y: moving.y + moving.height / 2 + 30 });
  await page.getByTestId("floor-layout-cancel").click();
  await expect(page.getByTestId("leave-question")).toContainText("Leave without saving?");
  await expect(editor).toHaveCount(1);
  await page.getByTestId("leave-go").click();
  await expect(editor).toHaveCount(0);
  expect((await tile.getAttribute("style")) ?? "").toBe(style);
});

test("on a tablet a finger drags a table without scrolling the page, and a tap opens its menu", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await ownerPage(browser, { viewport: { width: 834, height: 1112 }, hasTouch: true });
  await shopWithTables(page, "layout-touch");
  await page.getByTestId("floor-layout").click();
  await expect(page.getByTestId("floor-layout-editor")).toBeVisible();

  const start = await units(item(page, "3"));
  const where = await box(item(page, "3"));
  const scrolled = await page.evaluate(() => window.scrollY);
  const cdp = await page.context().newCDPSession(page);
  const from = { x: where.x + where.width / 2, y: where.y + where.height / 2 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  for (let step = 1; step <= 10; step++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x - step * 12, y: from.y + step * 8 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  const moved = await units(item(page, "3"));
  expect(moved.x).toBeLessThan(start.x);
  expect(moved.y).toBeGreaterThan(start.y);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);

  const two = await box(item(page, "2"));
  await page.touchscreen.tap(two.x + two.width / 2, two.y + two.height / 2);
  await expect(page.getByTestId("floor-layout-menu")).toBeVisible();
  await expect(page.getByTestId("floor-layout-name")).toHaveValue("2");
  // How many it seats: the word keeps clear of its box (DAN-190).
  const word = await box(page.locator('label[for="floor-layout-seats"]'));
  const seats = await box(page.getByTestId("floor-layout-seats"));
  expect(seats.x - (word.x + word.width)).toBeGreaterThanOrEqual(8);
  await picture(page, "floor-layout-tablet");
});

test("on a phone the saved room fits the screen, and laying out waits for a tablet or a computer", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await ownerPage(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const place = (x: number, y: number, round = false) => ({ x, y, width: 180, length: 180, round });
  await shopWithTables(page, "layout-phone", {
    ...PLAN,
    tables: [
      { id: "t1", name: "1", areaId: "inside", place: place(100, 100, true) },
      { id: "t2", name: "2", areaId: "inside", place: place(400, 100) },
      { id: "t3", name: "3", areaId: "inside", place: place(100, 500) },
      { id: "t4", name: "4", areaId: "inside", place: place(400, 500, true) },
      { id: "t5", name: "5", areaId: "outside" },
    ],
    pieces: [{ id: "pbar", areaId: "inside", label: "Bar", x: 1000, y: 80, width: 480, length: 140 }],
  });

  await expect(page.locator('[data-testid="floor-table"][data-table="1"]')).toHaveAttribute("data-shape", "round");
  await expect(page.locator('[data-testid="floor-piece"][data-label="Bar"]')).toHaveCount(1);
  await expect(page.getByTestId("floor-layout")).toBeHidden();
  await expect(page.getByTestId("floor-layout-wider")).toHaveText("Edit the layout on a tablet or a computer.");
  const room = await box(page.locator('[data-testid="floor-area"][data-area="inside"]'));
  expect(room.x).toBeGreaterThanOrEqual(0);
  expect(room.x + room.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await picture(page, "floor-layout-phone");
});

/** Four tables placed apart and a bar, so a box can take some and leave others. */
const PLACED = {
  ...PLAN,
  tables: [
    { id: "t1", name: "1", areaId: "inside", place: { x: 100, y: 100, width: 160, length: 160, round: false } },
    { id: "t2", name: "2", areaId: "inside", place: { x: 500, y: 200, width: 160, length: 160, round: false } },
    { id: "t3", name: "3", areaId: "inside", place: { x: 1000, y: 150, width: 160, length: 160, round: false } },
    { id: "t4", name: "4", areaId: "inside", place: { x: 300, y: 700, width: 160, length: 160, round: false } },
    { id: "t5", name: "5", areaId: "outside" },
  ],
  pieces: [{ id: "pbar", areaId: "inside", label: "Bar", x: 1200, y: 700, width: 300, length: 120 }],
};

/** A point in the room, in room units, on the screen. */
async function spot(page: Page, x: number, y: number) {
  const room = await box(page.getByTestId("floor-layout-room"));
  return { x: room.x + (x / 1600) * room.width, y: room.y + (y / 1000) * room.height };
}

const middle = async (where: Locator) => {
  const at = await box(where);
  return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
};

test("the owner picks several with a box and Shift, moves them together, lines them up, spaces them and deletes them", async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await ownerPage(browser, { viewport: { width: 1280, height: 900 } });
  const shop = await shopWithTables(page, "layout-group", PLACED);
  // Table 2 has an open order, so it cannot be taken off.
  await tableOrder(page.request, shop, "2", "later");
  await expect(page.locator('[data-testid="floor-table"][data-table="2"]')).toHaveAttribute("data-busy", "true");

  await page.getByTestId("floor-layout").click();
  await expect(page.getByTestId("floor-layout-editor")).toBeVisible();
  const group = page.getByTestId("floor-layout-group");
  await expect(group).toHaveCount(0);

  // A box from bare floor round tables 1, 2 and 3 picks those three, not table 4 or the bar.
  await drag(page, await spot(page, 40, 40), await spot(page, 1250, 420), async () => {
    await expect(page.getByTestId("floor-layout-box")).toBeVisible();
    await picture(page, "floor-layout-box");
  });
  await expect(page.getByTestId("floor-layout-box")).toHaveCount(0);
  await expect(group).toHaveAttribute("data-count", "3");
  await expect(page.getByTestId("floor-layout-picked")).toHaveText("3 chosen");
  for (const name of ["1", "2", "3"]) await expect(item(page, name)).toHaveAttribute("data-picked", "true");
  await expect(item(page, "4")).toHaveAttribute("data-picked", "false");
  await expect(page.getByTestId("floor-layout-handle")).toHaveCount(0);

  // Dragging one of them moves all three by the same step.
  const before = await Promise.all(["1", "2", "3"].map((name) => units(item(page, name))));
  const grab = await middle(item(page, "2"));
  await drag(page, grab, { x: grab.x + 60, y: grab.y + 90 });
  const after = await Promise.all(["1", "2", "3"].map((name) => units(item(page, name))));
  const step = { dx: after[0].x - before[0].x, dy: after[0].y - before[0].y };
  expect(step.dx).toBeGreaterThan(0);
  expect(step.dy).toBeGreaterThan(0);
  after.forEach((rect, index) => expect({ dx: rect.x - before[index].x, dy: rect.y - before[index].y }).toEqual(step));
  await expect(group).toHaveAttribute("data-count", "3");

  // Top lines them up with the highest; Space across makes the gaps equal.
  await page.locator('[data-testid="floor-layout-line-up"][data-side="top"]').click();
  const top = Math.min(...after.map((rect) => rect.y));
  for (const name of ["1", "2", "3"]) expect((await units(item(page, name))).y).toBe(top);
  await page.locator('[data-testid="floor-layout-space"][data-axis="across"]').click();
  const [one, two, three] = await Promise.all(["1", "2", "3"].map((name) => units(item(page, name))));
  expect(one.x).toBe(after[0].x);
  expect(three.x).toBe(after[2].x);
  expect(Math.abs(two.x - (one.x + one.width) - (three.x - (two.x + two.width)))).toBeLessThanOrEqual(1);
  await picture(page, "floor-layout-group");

  // Shift and a click adds table 4 and takes table 1 away.
  await item(page, "4").click({ modifiers: ["Shift"] });
  await expect(group).toHaveAttribute("data-count", "4");
  await item(page, "1").click({ modifiers: ["Shift"] });
  await expect(group).toHaveAttribute("data-count", "3");
  await expect(item(page, "1")).toHaveAttribute("data-picked", "false");

  // Delete: tables 3 and 4 go, table 2 stays because of its open order.
  await page.getByTestId("floor-layout-delete-group").click();
  await expect(item(page, "3")).toHaveCount(0);
  await expect(item(page, "4")).toHaveCount(0);
  await expect(item(page, "2")).toHaveAttribute("data-picked", "true");
  await expect(page.getByTestId("floor-layout-note")).toHaveText("Tables kept because they have open orders: 1.");
  await picture(page, "floor-layout-kept");

  // Undo brings them back.
  await page.getByTestId("floor-layout-undo").click();
  await expect(item(page, "3")).toHaveCount(1);
  await expect(item(page, "4")).toHaveCount(1);

  // Ctrl and A picks the whole room; an arrow key moves it all; Escape lets go, and so does a tap on bare floor.
  await page.keyboard.press("ControlOrMeta+a");
  await expect(group).toHaveAttribute("data-count", "5");
  const bar = await units(pieces(page));
  await page.keyboard.press("ArrowRight");
  await expect(pieces(page)).toHaveAttribute("data-x", String(bar.x + 5));
  await page.keyboard.press("Shift+ArrowDown");
  await expect(pieces(page)).toHaveAttribute("data-y", String(bar.y + 25));
  await page.keyboard.press("Escape");
  await expect(group).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+a");
  await expect(group).toHaveAttribute("data-count", "5");
  const bare = await spot(page, 800, 580);
  await page.mouse.click(bare.x, bare.y);
  await expect(group).toHaveCount(0);

  // Saved: the live view draws where they landed.
  const landed = await units(item(page, "3"));
  await page.getByTestId("floor-layout-save").click();
  await expect(page.getByTestId("floor-layout-editor")).toHaveCount(0);
  const tile = page.locator('[data-testid="floor-table"][data-table="3"]');
  await expect(tile).toHaveAttribute("style", new RegExp(`left: ${share(landed.x, 1600)}`));
  expect((await tile.getAttribute("style")) ?? "").toContain(`top: ${share(landed.y, 1000)}`);
});

test("on a tablet a finger drawn across the floor picks several without scrolling the page", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await ownerPage(browser, { viewport: { width: 834, height: 1112 }, hasTouch: true });
  await shopWithTables(page, "layout-group-touch", PLACED);
  await page.getByTestId("floor-layout").click();
  await expect(page.getByTestId("floor-layout-editor")).toBeVisible();

  const scrolled = await page.evaluate(() => window.scrollY);
  const from = await spot(page, 40, 40);
  const to = await spot(page, 1250, 420);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  for (let step = 1; step <= 10; step++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + ((to.x - from.x) * step) / 10, y: from.y + ((to.y - from.y) * step) / 10 }] });
  }
  await expect(page.getByTestId("floor-layout-box")).toBeVisible();
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.getByTestId("floor-layout-group")).toHaveAttribute("data-count", "3");
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  await picture(page, "floor-layout-group-tablet");
});
