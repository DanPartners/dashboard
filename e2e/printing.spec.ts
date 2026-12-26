import { expect, test, type Page } from "@playwright/test";
import crypto from "node:crypto";
import { adultsOnly, boardOrders, cloudShopOn, cloudShopSkip, customerOrder, deliveryToo, makeCloudShop, noneOfThe14, openAsOwner, paidCardOrder, setItemAllergens, SHOP_PHONE, type CloudShop } from "./cloud-shop";
import { addDish, backToOrders, openTill, placeOrder } from "./create-order";
import { orderLabel } from "../src/lib/format";

/*
 * Printing an order through the browser (DAN-107), on a shop of each test's
 * own in a local Dan cloud (e2e/cloud-shop.ts), where customers' orders
 * arrive live. The browser's print dialog cannot be driven from a test, so
 * each page's window.print writes down what was on the paper instead: the
 * ticket alone, as it was when the dialog would have opened.
 */
test.skip(!cloudShopOn, cloudShopSkip);

type Printed = {
  order: string | null;
  /** Only the ticket on the paper: the rest of the page hidden for print. */
  alone: boolean;
  number: string | null;
  fulfilment: string | null;
  name: string | null;
  address: string | null;
  phone: string | null;
  lines: (string | null)[];
  note: string | null;
  total: string | null;
  paid: string | null;
  /** The mark at the top of a cancelled order's ticket; nothing on any other. */
  cancelled: string | null;
  /** Whose ID to check (DAN-296); nothing on an order that anyone may have. */
  age: string | null;
  /** The allergens the order kept (DAN-308): a row under each item in each language, and whom to ask, at the foot. */
  allergens: (string | null)[];
  ask: (string | null)[];
};

function recordPrints() {
  const printed: unknown[] = [];
  Object.defineProperty(window, "__printed", { value: printed });
  window.print = () => {
    const ticket = document.getElementById("print-ticket");
    const text = (id: string) => ticket?.querySelector(`[data-testid="${id}"]`)?.textContent ?? null;
    printed.push({
      order: ticket?.dataset.order ?? null,
      alone: document.documentElement.classList.contains("printing-ticket"),
      number: text("ticket-number"),
      fulfilment: text("ticket-fulfilment"),
      name: text("ticket-name"),
      address: text("ticket-address"),
      phone: text("ticket-phone"),
      lines: Array.from(ticket?.querySelectorAll('[data-testid="ticket-line"]') ?? [], (line) => line.textContent),
      note: text("ticket-note"),
      total: text("ticket-total"),
      paid: text("ticket-paid"),
      cancelled: text("ticket-cancelled"),
      age: text("ticket-age"),
      allergens: Array.from(ticket?.querySelectorAll('[data-testid="ticket-allergens"]') ?? [], (row) => row.textContent),
      ask: Array.from(ticket?.querySelectorAll('[data-testid="ticket-ask"]') ?? [], (row) => row.textContent),
    });
  };
}

test.beforeEach(async ({ context }) => {
  await context.addInitScript(recordPrints);
});

/** What this page has printed since it was loaded. */
const printed = (page: Page) => page.evaluate(() => ((window as unknown as { __printed: Printed[] }).__printed ?? []).slice());

/** A new shop, its owner on the Orders page; delivery too when asked. */
async function openOrders(page: Page, label: string, { delivery = false }: { delivery?: boolean } = {}): Promise<CloudShop> {
  const shop = await makeCloudShop(page.request, label);
  if (delivery) await deliveryToo(page.request, shop);
  await openAsOwner(page, shop);
  return shop;
}

/**
 * A customer's online order paid by card: it reaches every open board live, in
 * New under Paid, ready to accept (one to pay at the counter waits to be
 * marked Paid, DAN-118). A phone of its own: the cloud takes 3 orders in 10
 * minutes from one phone. Its id.
 */
async function arrive(page: Page, shop: CloudShop, name: string): Promise<string> {
  const phone = `07700 9${String(crypto.randomInt(0, 100_000)).padStart(5, "0")}`;
  await paidCardOrder(page.request, shop, name, [{ number: 81, qty: 1 }], { phone });
  return (await boardOrders(page.request, shop)).find((order) => order.customerName === name)!.id;
}

const docket = (page: Page, id: string) => page.locator(`article[data-order-id="${id}"]`).filter({ visible: true });
const inColumn = (page: Page, column: string, id: string) => page.locator(`section[data-column="${column}"] article[data-order-id="${id}"]`).filter({ visible: true });

test("Print on an order prints its ticket alone, with prices, and a phone number and address only for a delivery", async ({ context }) => {
  test.setTimeout(120_000);
  const orders = await context.newPage();
  const shop = await openOrders(orders, "print", { delivery: true });
  // A collection paid by card, with a note; a delivery paid by card too (no cash on delivery, DAN-118).
  await paidCardOrder(orders.request, shop, "Test", [{ number: 81, qty: 1 }], { notes: "No spring onion" });
  const collection = (await boardOrders(orders.request, shop)).find((order) => order.customerName === "Test")!;
  await paidCardOrder(orders.request, shop, "Test", [{ number: 81, qty: 1 }], { phone: "07700 900123", street: "1 High Street, Leeds", postcode: "LS1 1AA" });
  const deliveryId = (await boardOrders(orders.request, shop)).find((order) => order.customerName === "Test" && order.id !== collection.id)!.id;
  await expect(docket(orders, deliveryId)).toBeVisible();

  // Print is on the order's own page, a tap on its ticket away (RK, 20 Dec 2026, DAN-172).
  await expect(docket(orders, collection.id).getByTestId("order-print")).toHaveCount(0);
  await docket(orders, collection.id).getByTestId("docket-number").click();
  const own = orders.getByTestId("order-screen").filter({ visible: true });
  await own.getByTestId("order-print").click();
  expect(await printed(orders)).toEqual([
    {
      order: collection.id,
      alone: true,
      number: orderLabel(collection.number),
      fulfilment: "Collection",
      name: "Test",
      address: null,
      phone: null,
      lines: [expect.stringContaining("Egg fried rice")],
      note: "Note: No spring onion",
      total: "£3.90",
      paid: "Paid by card",
      cancelled: null,
      age: null,
      allergens: ["Allergens: Cereals containing gluten, Eggs, Soya"],
      // Everything on it lists its allergens: there is nothing to ask.
      ask: [],
    },
  ]);
  // Never on screen; out of the page with the next tap.
  await expect(orders.locator("#print-ticket")).toHaveCount(1);
  await expect(orders.locator("#print-ticket")).toBeHidden();
  await orders.getByRole("heading", { name: `Order ${orderLabel(collection.number)}` }).filter({ visible: true }).click();
  await expect(orders.locator("#print-ticket")).toHaveCount(0);
  expect(await orders.evaluate(() => document.documentElement.classList.contains("printing-ticket"))).toBe(false);

  await own.getByTestId("order-to-orders").click();
  await docket(orders, deliveryId).getByTestId("docket-number").click();
  await orders.getByTestId("order-screen").filter({ visible: true }).getByTestId("order-print").click();
  expect((await printed(orders))[1]).toMatchObject({
    order: deliveryId,
    alone: true,
    // Delivered by the shop's own driver.
    fulfilment: "Delivery · Shop delivery",
    address: expect.stringContaining("1 High Street, Leeds"),
    phone: "07700 900123",
    total: "£6.40",
    paid: "Paid by card",
  });
});

test("an order says the allergens it kept for each item: on its own page and on paper, whatever the menu says since", async ({ context }) => {
  test.setTimeout(120_000);
  const orders = await context.newPage();
  const shop = await openOrders(orders, "allergens");
  // The three things an item can say: its allergens, that nobody filled them in, and that there are none of the 14.
  await noneOfThe14(orders.request, shop, 2);
  await customerOrder(orders.request, shop.address, { name: "Kim", lines: [{ number: 81, qty: 1 }, { number: 80, qty: 1 }, { number: 2, qty: 1 }] });
  const id = (await boardOrders(orders.request, shop)).find((order) => order.customerName === "Kim")!.id;
  // On the board the ticket stays small; the order's own page says them.
  await expect(docket(orders, id)).toBeVisible();
  await expect(docket(orders, id).getByTestId("line-allergens")).toHaveCount(0);
  await orders.goto(`/shop/orders/${id}`);
  const own = orders.getByTestId("order-screen").filter({ visible: true });
  const said = ["Allergens: Cereals containing gluten, Eggs, Soya", "Allergens not filled in", "Allergens: none of the 14"];
  await expect(own.getByTestId("line-allergens")).toHaveText(said);

  // The menu changes afterwards; the order that is placed does not.
  await setItemAllergens(orders.request, shop, 81, ["milk"]);
  await orders.reload();
  await expect(own.getByTestId("line-allergens")).toHaveText(said, { timeout: 20_000 });

  await own.getByTestId("order-print").click();
  const paper = {
    allergens: ["Allergens: Cereals containing gluten, Eggs, Soya", "Allergens: NOT GIVEN BY THE SHOP", "Allergens: checked by the shop, none of the 14 to declare"],
    ask: [`Some allergens are not given. Ask the shop before eating: ${SHOP_PHONE}. If you have an allergy, ask about traces too.`],
  };
  expect((await printed(orders))[0]).toMatchObject({ order: id, ...paper });

  // In Chinese: the page's words, and on paper the English still, with the Chinese under it. On the narrowest phone too.
  await orders.setViewportSize({ width: 320, height: 720 });
  await orders.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("dan.v1") ?? "{}") as object;
    localStorage.setItem("dan.v1", JSON.stringify({ ...saved, locale: "zh-Hant" }));
  });
  await orders.reload();
  await expect(own.getByTestId("line-allergens")).toHaveText(["致敏原：含麩質穀物、蛋、大豆", "未填寫致敏原", "致敏原：十四種都沒有"], { timeout: 20_000 });
  expect(await orders.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await own.getByTestId("order-print").click();
  expect((await printed(orders))[0]).toMatchObject({
    allergens: [paper.allergens[0], "致敏原：含麩質穀物、蛋、大豆", paper.allergens[1], "致敏原：店舖未有提供", paper.allergens[2], "致敏原：店舖已核對，並無 14 種法定致敏原中任何須申報的成分"],
    ask: [...paper.ask, `部分致敏原資料未有提供，食用前請先向店舖查詢：${SHOP_PHONE}。如有過敏，亦請先查詢。`],
  });
});

test("an order with an item for people aged 18 or over says to check their ID: on the board, on its own page and on paper, and only that order", async ({ context }) => {
  test.setTimeout(120_000);
  const orders = await context.newPage();
  const shop = await openOrders(orders, "agecheck");
  await adultsOnly(orders.request, shop, 2);
  await customerOrder(orders.request, shop.address, { name: "Ivy", lines: [{ number: 81, qty: 1 }, { number: 2, qty: 1 }], confirmed: ["allergens", "age"] });
  await customerOrder(orders.request, shop.address, { name: "Joe" });
  const placed = await boardOrders(orders.request, shop);
  const [ivy, joe] = ["Ivy", "Joe"].map((name) => placed.find((order) => order.customerName === name)!.id);
  await expect(docket(orders, ivy).getByTestId("docket-age")).toHaveText("18+ CHECK ID");
  await expect(docket(orders, joe)).toBeVisible();
  await expect(docket(orders, joe).getByTestId("docket-age")).toHaveCount(0);

  await docket(orders, ivy).getByTestId("docket-number").click();
  const own = orders.getByTestId("order-screen").filter({ visible: true });
  await expect(own.getByTestId("docket-age")).toHaveText("18+ CHECK ID");
  await own.getByTestId("order-print").click();
  // Both languages on paper: whoever hands it over may read either.
  expect((await printed(orders))[0]).toMatchObject({ order: ivy, age: "18+ CHECK ID · 18+ 必須查核身份證明文件", cancelled: null });

  // The words fit the narrowest phone, in Chinese too.
  await orders.setViewportSize({ width: 320, height: 720 });
  await orders.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("dan.v1") ?? "{}") as object;
    localStorage.setItem("dan.v1", JSON.stringify({ ...saved, locale: "zh-Hant" }));
  });
  await orders.reload();
  const mark = own.getByTestId("docket-age");
  await expect(mark).toHaveText("18+ 必須查核身份證明文件", { timeout: 20_000 });
  expect(await orders.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a cancelled order still prints, for the shop's records: its ticket says Cancelled before anything else, in both languages", async ({ context }) => {
  test.setTimeout(120_000);
  const orders = await context.newPage();
  const shop = await openOrders(orders, "printcancel");
  const id = await arrive(orders, shop, "Eve");
  // Turned down while it is new: it leaves the board.
  await docket(orders, id).getByTestId("docket-reject").click();
  await docket(orders, id).getByTestId("reject-confirm").getByTestId("reject-yes").click();
  await expect(docket(orders, id)).toHaveCount(0);

  // Its own page still has Print, and the ticket leads with the mark.
  await orders.goto(`/shop/orders/${id}`);
  const screen = orders.getByTestId("order-screen").filter({ visible: true });
  await expect(screen.getByTestId("docket-cancelled")).toBeVisible();
  await screen.getByTestId("order-print").click();
  const tickets = await printed(orders);
  expect(tickets).toHaveLength(1);
  expect(tickets[0]).toMatchObject({
    order: id,
    alone: true,
    cancelled: "Cancelled · 已取消",
    lines: [expect.stringContaining("Egg fried rice")],
    total: "£3.90",
  });
  // The mark is the first thing on the paper after the shop's name.
  const first = await orders.evaluate(() => {
    const ticket = document.querySelector("#print-ticket .ticket");
    const parts = Array.from(ticket?.children ?? []).filter((part) => !part.classList.contains("ticket-head"));
    return parts[0]?.getAttribute("data-testid") ?? null;
  });
  expect(first).toBe("ticket-cancelled");
});

test("a device set to print what it accepts prints an order accepted on the board or moved on from its page, and a manual order as it is placed", async ({ context }) => {
  test.setTimeout(150_000);
  const orders = await context.newPage();
  const shop = await openOrders(orders, "printaccept");
  const writer = await context.newPage();
  await writer.goto("/shop/menu");

  // Off until this device is switched on: accepting prints nothing.
  const toggle = orders.getByTestId("print-on-accept").filter({ visible: true });
  await expect(toggle).toHaveAttribute("data-on", "false");
  await expect(toggle).toHaveAccessibleName("Print the orders you accept on this device");
  const quiet = await arrive(writer, shop, "Ann");
  await docket(orders, quiet).getByRole("button", { name: "Accept", exact: true }).click();
  await expect(inColumn(orders, "preparing", quiet)).toBeVisible();
  expect(await printed(orders)).toEqual([]);

  // Switched on, and still on after a reload: it is kept on the device.
  await toggle.click();
  await expect(toggle).toHaveAttribute("data-on", "true");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toHaveAccessibleName("Stop printing the orders you accept on this device");
  await orders.reload();
  await expect(toggle).toHaveAttribute("data-on", "true");

  // Accept on the board: once the order has moved, its ticket prints.
  const accepted = await arrive(writer, shop, "Bob");
  await docket(orders, accepted).getByRole("button", { name: "Accept", exact: true }).click();
  await expect(inColumn(orders, "preparing", accepted)).toBeVisible();
  await expect(async () => expect((await printed(orders)).map((ticket) => [ticket.order, ticket.alone])).toEqual([[accepted, true]])).toPass();
  // Moving it on again is not accepting it.
  // Past the moment in which the board drops the second tap of a double tap (src/lib/tap-guard.ts).
  await orders.waitForTimeout(800);
  await docket(orders, accepted).getByRole("button", { name: "Ready", exact: true }).click();
  await expect(inColumn(orders, "ready", accepted)).toBeVisible();
  expect(await printed(orders)).toHaveLength(1);

  // Moving a New order on from its own page accepts it too. Print is on that page as well.
  const fromPage = await arrive(writer, shop, "Cat");
  await docket(orders, fromPage).getByTestId("docket-number").click();
  const screen = orders.getByTestId("order-screen").filter({ visible: true });
  await expect(screen.getByTestId("order-print")).toBeVisible();
  await screen.getByTestId("order-open-move").click();
  const move = screen.getByTestId("order-move");
  await move.getByTestId("move-column").selectOption("preparing");
  await move.getByRole("button", { name: "Move", exact: true }).click();
  await expect(move.getByTestId("move-status")).toHaveText("Moved. It is in the record of changes.");
  expect((await printed(orders)).map((ticket) => ticket.order)).toEqual([accepted, fromPage]);

  // A manual order prints as it is placed.
  await openTill(orders);
  await addDish(orders, 81);
  await placeOrder(orders);
  const tickets = await printed(orders);
  expect(tickets).toHaveLength(3);
  expect([accepted, fromPage]).not.toContain(tickets[2].order);
  expect(tickets[2].lines).toEqual([expect.stringContaining("Egg fried rice")]);
  expect(tickets[2].paid).toBe("Paid");

  // Switched off again: nothing more prints.
  await backToOrders(orders);
  await toggle.click();
  await expect(toggle).toHaveAttribute("data-on", "false");
  await openTill(orders);
  await addDish(orders, 81);
  await placeOrder(orders);
  const last = await arrive(writer, shop, "Dan");
  await backToOrders(orders);
  await docket(orders, last).getByRole("button", { name: "Accept", exact: true }).click();
  await expect(inColumn(orders, "preparing", last)).toBeVisible();
  expect(await printed(orders)).toHaveLength(3);
});
