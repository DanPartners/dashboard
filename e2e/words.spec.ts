import { expect, test, type Browser, type Page } from "@playwright/test";
import { aPhoto } from "./a-photo";
import { cloudGraphql, cloudShopOn, cloudShopSkip, counterOrder, customerOrder, goldenDragonMenu, makeCloudShop, nameShop, openAsOwner, tableOrder, tableService, type CloudShop } from "./cloud-shop";
import { unreadable } from "./words";

/*
 * Every page can be read at every reading size (DAN-190). The reading size (DAN-184) makes the words larger and leaves the
 * screen as it is, so a page that picks its layout by the screen's width alone runs out of room: a price behind a button,
 * a title under the corner tools, a page wider than the phone. This opens each page of a full shop on a phone and on a
 * tablet, with the standard and with the largest words, and with the largest in Chinese, and looks for words that cannot
 * be read (e2e/words.ts). On a shop of the spec's own in a local Dan cloud (e2e/cloud-shop.ts), as its owner.
 */
test.skip(!cloudShopOn, cloudShopSkip);
test.describe.configure({ mode: "parallel" });

let shop: CloudShop;
/** An order still to pay, with a table's order beside it on the board. */
let toPay: string;

test.beforeAll(async ({ request, browser }) => {
  test.setTimeout(120_000);
  shop = await makeCloudShop(request, "words");
  await goldenDragonMenu(request, shop);
  await nameShop(request, shop, "Golden Dragon", "金龍");
  await tableService(request, shop);
  const owner = (query: string, variables: Record<string, unknown>) => cloudGraphql(request, query, variables, shop.token);
  await owner("mutation($plan: FloorPlanInput!) { saveFloorPlan(plan: $plan) { areas { id } } }", {
    plan: {
      areas: [{ id: "inside", name: "Inside" }, { id: "garden", name: "Garden" }],
      tables: [...[1, 2, 3, 4, 5, 6].map((n) => ({ id: `t${n}`, name: String(n), areaId: "inside" })), { id: "downstairs", name: "Downstairs", areaId: "garden" }],
    },
  });
  await owner("mutation($addons: [AddonInput!]!) { updateAddons(addons: $addons) { id } }", {
    addons: [{ id: "service-charge", nameEn: "Service charge", nameZh: "服務費", scope: "bill", level: "bill", targets: [], kind: "percent", value: 1000, auto: true, required: true, channels: "both" }],
  });
  await owner("mutation($input: PrinterInput!) { savePrinter(input: $input) { id } }", { input: { name: "Kitchen printer by the pass", paper: "mm80" } });
  const { catalog } = await cloudGraphql<{ catalog: { items: { id: string; number: number }[] } }>(request, "{ catalog { items { id number } } }", {}, shop.token);
  await owner("mutation($id: ID!, $p: ItemPatch!) { updateItem(id: $id, patch: $p) { id } }", {
    id: catalog.items.find((item) => item.number === 81)!.id,
    p: { options: [{ id: "size", nameEn: "Size", nameZh: "份量", kind: "one", choices: [{ id: "small", nameEn: "Small", nameZh: "小" }, { id: "large", nameEn: "Large", nameZh: "大", pricePence: 200 }] }] },
  });
  // The menu's longest names, a table's name as long as one may be, and a day's takings over £1,000.
  await customerOrder(request, shop.address, { name: "Alexandra Constantinou-Wright", lines: [{ number: 60, qty: 12 }, { number: 63, qty: 3 }, { number: 20, qty: 2 }] });
  await counterOrder(request, shop, { name: "A party", lines: [{ number: 60, qty: 99 }, { number: 63, qty: 30 }] });
  toPay = (await counterOrder(request, shop, { name: "Dan", lines: [{ number: 62, qty: 1 }, { number: 52, qty: 2 }], pay: "later" })).id;
  await tableOrder(request, shop, "3", "later", [{ number: 64, qty: 1 }]);
  const page = await (await browser.newContext()).newPage();
  await openAsOwner(page, shop);
  await page.goto("/shop/menu");
  await page.getByTestId("menu-row-open").first().click();
  await page.getByTestId("dish-section-photo").click();
  await page.getByTestId("photo-input").setInputFiles({ name: "item.jpg", mimeType: "image/jpeg", buffer: await aPhoto(page) });
  await expect(page.getByTestId("photo-status")).toHaveText(/Photo saved/, { timeout: 20_000 });
  await page.context().close();
});

type View = { name: string; path: string; ready: string; then?: (page: Page) => Promise<void> };
const shown = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true }).first();
const choose = async (page: Page, numbers: number[]) => {
  for (const number of numbers) await page.locator(`[data-testid="menu-picker-dish"][data-number="${number}"]`).filter({ visible: true }).click();
};
const views = (): View[] => [
  { name: "the board", path: "/shop/orders", ready: "docket-number" },
  { name: "an order", path: `/shop/orders/${toPay}`, ready: "order-screen" },
  { name: "an order's items", path: `/shop/orders/${toPay}`, ready: "order-screen", then: (page) => shown(page, "order-open-items").click() },
  {
    name: "Create order",
    path: "/shop/orders/new",
    ready: "menu-picker-dish",
    then: async (page) => {
      await choose(page, [1, 6, 6, 20]);
      await page.evaluate(() => window.scrollTo(0, 0));
    },
  },
  {
    // An item with sizes asks which: Cancel, and a button that says what it adds and for how much, side by side.
    name: "an item's sizes on Create order",
    path: "/shop/orders/new",
    ready: "menu-picker-dish",
    then: async (page) => {
      await choose(page, [81]);
      await shown(page, "dish-chooser").waitFor();
    },
  },
  {
    // Over £100, with a charge on it. On a phone the bill is a page of its own.
    name: "the bill of a new order",
    path: "/shop/orders/new",
    ready: "menu-picker-dish",
    then: async (page) => {
      await choose(page, [1, 6, 20, ...Array<number>(9).fill(60)]);
      const next = page.getByTestId("step-next").filter({ visible: true });
      if ((await next.count()) > 0) await next.click();
      await shown(page, "slip-total").waitFor();
      await page.evaluate(() => window.scrollTo(0, 0));
    },
  },
  { name: "the Menu page", path: "/shop/menu", ready: "menu-row-open" },
  {
    name: "the menu's languages",
    path: "/shop/menu",
    ready: "menu-row-open",
    then: async (page) => {
      await shown(page, "menu-languages-open").click();
      await shown(page, "menu-languages-list").waitFor();
    },
  },
  { name: "Sales", path: "/shop/sales", ready: "sales-figures" },
  { name: "the floor plan", path: "/shop/floor", ready: "floor-table" },
  { name: "the floor plan's tables", path: "/shop/floor", ready: "floor-table", then: (page) => shown(page, "floor-edit").click() },
  { name: "Settings", path: "/shop/settings", ready: "settings-section" },
  { name: "Settings, Ordering", path: "/shop/settings/ordering", ready: "shop-type" },
  { name: "Settings, Printers", path: "/shop/settings/printers", ready: "printer-row" },
  { name: "Settings, Activity", path: "/shop/settings/activity", ready: "activity-entry" },
  { name: "Settings, Integrations", path: "/shop/settings/integrations", ready: "settings-page" },
  { name: "Settings, Account", path: "/shop/settings/account", ready: "settings-page" },
  ...["shop", "domain", "tables", "bookings", "kitchen", "ai"].map((section) => ({ name: `Settings, ${section}`, path: `/shop/settings/${section}`, ready: "settings-page" })),
];

/** Opens every page in one language at one reading size, first at `widths[0]`, then narrowed or widened to the others, and collects what cannot be read. */
async function look(browser: Browser, locale: "en" | "zh-Hant", readingSize: number, widths: number[]): Promise<string[]> {
  const context = await browser.newContext({ viewport: { width: widths[0], height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await openAsOwner(page, shop);
  await page.evaluate((chosen) => localStorage.setItem("dan.v1", JSON.stringify({ ...JSON.parse(localStorage.getItem("dan.v1") ?? "{}"), ...chosen })), { locale, readingSize });
  const found: string[] = [];
  for (const view of views()) {
    await page.setViewportSize({ width: widths[0], height: 900 });
    await page.goto(view.path);
    await shown(page, view.ready).waitFor({ timeout: 20_000 });
    await view.then?.(page);
    for (const width of widths) {
      // The whole page in sight at once, so every word on it is looked at.
      const height = await page.evaluate(() => Math.min(6000, Math.max(900, document.documentElement.scrollHeight)));
      await page.setViewportSize({ width, height });
      // Figures count up and the board settles: what is still wrong a moment later is wrong.
      let problems: string[] = [];
      for (let tries = 0; tries < 8; tries += 1) {
        await page.waitForTimeout(150);
        problems = await unreadable(page);
        if (problems.length === 0) break;
      }
      found.push(...problems.map((problem) => `${view.name}, ${width} wide: ${problem}`));
    }
  }
  await context.close();
  return found;
}

for (const [words, locale, readingSize] of [["standard words", "en", 1], ["largest words", "en", 3], ["largest words in Chinese", "zh-Hant", 3]] as const) {
  for (const [screen, widths] of [["phone", [390, 320]], ["tablet", [768, 1024, 1280]]] as const) {
    test(`every page can be read on a ${screen} with the ${words}`, async ({ browser }) => {
      test.setTimeout(180_000);
      expect(await look(browser, locale, readingSize, [...widths])).toEqual([]);
    });
  }
}
